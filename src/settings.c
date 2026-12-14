#include "settings.h"
#include "filemgr_internal.h"
#include "ntfs.h"
#include "path_util.h"

#include <errno.h>
#include <fcntl.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

const char *config_dir(void) {
  const char *override = getenv("WFM_CONFIG_DIR");
  return override && override[0] ? override : "/data/wfm/config";
}

int write_config_file(const char *name, int (*write_contents)(FILE *, int), int value) {
  char path[PATH_MAX], temp[PATH_MAX];
  if(path_join(path, sizeof(path), config_dir(), name) ||
     snprintf(temp, sizeof(temp), "%s.tmp", path) >= (int)sizeof(temp)) {
    errno = ENAMETOOLONG;
    return -1;
  }
  for(char *p = path + 1; *p; p++) {
    if(*p != '/') continue;
    *p = 0;
    if(mkdir(path, 0700) && errno != EEXIST) return -1;
    *p = '/';
  }
  int fd = open(temp, O_WRONLY | O_CREAT | O_TRUNC | O_NOFOLLOW, 0600);
  if(fd < 0) return -1;
  FILE *file = fdopen(fd, "wb");
  if(!file) { close(fd); unlink(temp); return -1; }
  int result = fchmod(fd, 0600) || write_contents(file, value) || fflush(file) || fsync(fd);
  int error = errno;
  if(fclose(file) && !result) { result = -1; error = errno; }
  if(!result && rename(temp, path)) { result = -1; error = errno; }
  if(result) unlink(temp);
  errno = error;
  return result ? -1 : 0;
}

#if WFM_SETTINGS
static _Atomic int resume = 1;

int resume_enabled(void) { return resume; }

void settings_load(void) {
  char path[PATH_MAX], line[64];
  if(path_join(path, sizeof(path), config_dir(), "settings.conf")) return;
  FILE *file = fopen(path, "r");
  if(!file) return;
  while(fgets(line, sizeof(line), file)) {
    line[strcspn(line, "\r\n")] = 0;
    if(!strcmp(line, "ntfs=0")) usbntfs_set_enabled(0);
    if(!strcmp(line, "resume=0")) resume = 0;
  }
  fclose(file);
}

static int write_settings(FILE *file, int flags) {
  return fprintf(file, "ntfs=%d\nresume=%d\n", flags & 1, flags >> 1) < 0;
}

void settings_json(strbuf_t *b) {
  strbuf_printf(b, "\"settings\":{\"ntfs\":%s,\"resume\":%s}",
                usbntfs_enabled() ? "true" : "false", resume ? "true" : "false");
}

static int read_flag(const char *body, size_t size, const char *name) {
  char *text = body_form_value(body, size, name);
  int value = text && !strcmp(text, "1") ? 1 : text && !strcmp(text, "0") ? 0 : -1;
  free(text);
  return value;
}

enum MHD_Result api_settings(struct MHD_Connection *conn, const char *method,
                             const char *body, size_t size) {
  int save = !strcmp(method, MHD_HTTP_METHOD_POST);
  if(!save && strcmp(method, MHD_HTTP_METHOD_GET))
    return send_json_error(conn, MHD_HTTP_METHOD_NOT_ALLOWED, "invalid method");
  int ntfs = save ? read_flag(body, size, "ntfs") : 0;
  int next = save ? read_flag(body, size, "resume") : 0;
  if(ntfs < 0 || next < 0)
    return send_json_error(conn, MHD_HTTP_BAD_REQUEST, "invalid settings");

  strbuf_t b = {0};
  pthread_mutex_lock(&g_tasks_lock);
  if(save && (ntfs != usbntfs_enabled() || next != resume)) {
    int busy = 0;
    for(file_task_t *t = g_tasks; t; t = t->next)
      if(task_is_active(t)) { busy = 1; break; }
    int disabling = !ntfs && usbntfs_enabled();
    if(busy || (disabling && usbntfs_set_enabled(0))) {
      pthread_mutex_unlock(&g_tasks_lock);
      return send_json_error_detail(conn, MHD_HTTP_CONFLICT, "busy", "settings_busy", NULL);
    }
    if(write_config_file("settings.conf", write_settings, ntfs | (next << 1))) {
      if(disabling) usbntfs_set_enabled(1);
      pthread_mutex_unlock(&g_tasks_lock);
      return send_json_error_detail(conn, MHD_HTTP_INTERNAL_SERVER_ERROR,
                                    "settings save failed", "storage_config_save_failed", NULL);
    }
    if(ntfs) usbntfs_set_enabled(1);
    resume = next;
  }
  strbuf_append(&b, "{\"ok\":true,");
  settings_json(&b);
  strbuf_append(&b, "}");
  pthread_mutex_unlock(&g_tasks_lock);
  return send_buffer(conn, MHD_HTTP_OK, b.data, "application/json");
}
#endif
