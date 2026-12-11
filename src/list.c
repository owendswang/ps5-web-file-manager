#include "filemgr_internal.h"

#include <errno.h>
#include <limits.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <strings.h>
#include <sys/stat.h>
#ifdef __SCE__
#include <sys/mount.h>
#endif
#include <unistd.h>

#include "json_util.h"
#include "ntfs.h"
#include "path_util.h"
#include "vfs.h"

static int
hide_windows_dirs(const char *path) {
  if(strncmp(path, "/mnt/", 5)) return 0;
  const char *end = strchr(path + 5, '/');
  if(end && end[strspn(end, "/")]) return 0;
  if(usbntfs_path(path)) return 1;
#ifdef __SCE__
  struct statfs fs;
  size_t len = end ? (size_t)(end - path) : strlen(path);
  return !statfs(path, &fs) && is_fat_filesystem(fs.f_fstypename) &&
    is_ps5_usb_mount(fs.f_mntonname) &&
    strlen(fs.f_mntonname) == len && !strncmp(fs.f_mntonname, path, len);
#else
  return 0;
#endif
}

static char
mode_type(const struct stat *st) {
  if(S_ISDIR(st->st_mode)) return 'd';
  if(S_ISLNK(st->st_mode)) return 'l';
  if(S_ISCHR(st->st_mode)) return 'c';
  if(S_ISBLK(st->st_mode)) return 'b';
  if(S_ISFIFO(st->st_mode)) return 'p';
  if(S_ISSOCK(st->st_mode)) return 's';
  return '-';
}

enum MHD_Result
api_list(struct MHD_Connection *conn) {
  char *path = fs_path_value(query_value(conn, "path"));
  DIR *dir;
  const char *name;
  struct stat st;
  strbuf_t b = {0};
  int first = 1;

  if(has_active_task()) {
    return send_json_error(conn, MHD_HTTP_CONFLICT, "another task is running");
  }

  if(!path) {
    path = strdup("/");
  }
  if(!(dir = opendir(path))) {
    free(path);
    return send_json_error(conn, MHD_HTTP_NOT_FOUND, NULL);
  }

  strbuf_append(&b, "{\"ok\":true,\"path\":");
  json_escape(&b, path);
  strbuf_append(&b, ",\"parent\":");
  char parent[PATH_MAX];
  if(path_dirname(path, parent, sizeof(parent))) {
    strcpy(parent, "/");
  }
  json_escape(&b, parent);
  strbuf_append(&b, ",\"entries\":[");

  int hide_system_dirs = hide_windows_dirs(path);
  while((name = wfm_readdir_name(dir))) {
    char child[PATH_MAX];

    if(!strcmp(name, ".") || !strcmp(name, "..")) {
      continue;
    }
    if(path_join(child, sizeof(child), path, name) ||
       lstat(child, &st)) {
      continue;
    }
    if(hide_system_dirs && S_ISDIR(st.st_mode) &&
       (!strcasecmp(name, "System Volume Information") || !strcasecmp(name, "$RECYCLE.BIN"))) {
      continue;
    }

    if(!first) {
      strbuf_append(&b, ",");
    }
    first = 0;
    strbuf_append(&b, "{\"name\":");
    json_escape(&b, name);
    strbuf_append(&b, ",\"path\":");
    json_escape(&b, child);
    strbuf_printf(&b, ",\"type\":\"%c\",\"mode\":%u,\"size\":%lld,\"mtime\":%lld}",
                  mode_type(&st), (unsigned int)(st.st_mode & 07777),
                  (long long)st.st_size, (long long)st.st_mtime);
  }

  if(wfm_dir_error(dir)) {
    closedir(dir);
    free(path);
    free(b.data);
    return send_json_error(conn, MHD_HTTP_INTERNAL_SERVER_ERROR, NULL);
  }
  closedir(dir);
  if(usbntfs_path(path)) {
    struct statvfs space;
    statvfs(path, &space);
  }
  free(path);
  strbuf_append(&b, "]}");
  return send_buffer(conn, MHD_HTTP_OK, b.data, "application/json");
}
