#include <archive.h>
#include <archive_entry.h>
#include <curl/curl.h>
#include <errno.h>
#include <fcntl.h>
#include <limits.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <time.h>
#include <unistd.h>

#include "filemgr_internal.h"
#include "json_util.h"
#include "path_util.h"
#include "vfs.h"
#include "websrv.h"
#include "transfer.h"

#define DOWNLOAD_ARCHIVE_NAME_LIMIT 20

typedef struct tar_frame {
  char path[PATH_MAX];
  char name[PATH_MAX];
  DIR *dir;
  struct tar_frame *next;
} tar_frame_t;

typedef struct tar_stream {
  file_task_t *task;
  char **paths;
  size_t path_count;
  size_t path_index;
  tar_frame_t *stack;
  int fd;
  transfer_reader_t *reader;
  uint64_t file_position;
  char current_file[PATH_MAX];
  unsigned long long file_remaining;
  struct archive *writer;
  struct archive_entry *entry;
  strbuf_t pending;
  size_t pending_offset;
  const char *payload;
  size_t payload_left;
  int finished;
  int done;
  int error;
} tar_stream_t;

static enum MHD_Result
download_task_request_error(struct MHD_Connection *conn, file_task_t *task,
                            char **paths, size_t count, unsigned int status,
                            const char *msg) {
  free_paths(paths, count);
  free_task(task);
  return send_json_error(conn, status, msg);
}

/* MHD pulls bytes, libarchive pushes them. Queue only headers and padding.
 * Unfiltered file data already occupies MHD's output buffer. */
static la_ssize_t
tar_output(struct archive *writer, void *cls, const void *data, size_t size) {
  tar_stream_t *s = cls;
  if(s->payload) {
    if(data != s->payload || size > s->payload_left) {
      archive_set_error(writer, EIO, "unexpected TAR output");
      return -1;
    }
    s->payload += size;
    s->payload_left -= size;
  } else {
    if(strbuf_reserve(&s->pending, size)) {
      archive_set_error(writer, ENOMEM, "TAR buffer allocation failed");
      return -1;
    }
    memcpy(s->pending.data + s->pending.len, data, size);
    s->pending.len += size;
  }
  return (la_ssize_t)size;
}

static int
tar_error(tar_stream_t *s) {
  int error = archive_errno(s->writer);
  errno = error > 0 ? error : EIO;
  return -1;
}

static int
tar_init(tar_stream_t *s) {
  s->writer = archive_write_new();
  s->entry = archive_entry_new();
  if(!s->writer || !s->entry) { errno = ENOMEM; return -1; }
  /* Preserve the filesystem's filename bytes regardless of the C locale. */
  if(archive_write_set_format_pax_restricted(s->writer) != ARCHIVE_OK ||
     archive_write_set_format_option(s->writer, "pax", "hdrcharset", "BINARY") != ARCHIVE_OK ||
     archive_write_set_bytes_per_block(s->writer, 0) != ARCHIVE_OK ||
     archive_write_open(s->writer, s, NULL, tar_output, NULL) != ARCHIVE_OK)
    return tar_error(s);
  return 0;
}

static int
tar_push_dir(tar_stream_t *s, const char *path, const char *name) {
  tar_frame_t *frame = calloc(1, sizeof(*frame));

  if(!frame) {
    errno = ENOMEM;
    return -1;
  }
  snprintf(frame->path, sizeof(frame->path), "%s", path);
  snprintf(frame->name, sizeof(frame->name), "%s", name);
  frame->dir = opendir(path);
  if(!frame->dir) {
    int error = errno;
    free(frame);
    errno = error;
    return -1;
  }
  frame->next = s->stack;
  s->stack = frame;
  return 0;
}

static void
tar_pop_dir(tar_stream_t *s) {
  tar_frame_t *frame = s->stack;

  if(!frame) {
    return;
  }
  s->stack = frame->next;
  if(frame->dir) {
    closedir(frame->dir);
  }
  free(frame);
}

static int
tar_start_path(tar_stream_t *s, const char *path, const char *name) {
  struct stat st;

  if(lstat(path, &st)) {
    return -1;
  }
  int directory = S_ISDIR(st.st_mode);
  if(!directory && !S_ISREG(st.st_mode)) {
    errno = ENOTSUP;
    return -1;
  }
  archive_entry_clear(s->entry);
  archive_entry_set_pathname(s->entry, name);
  archive_entry_set_filetype(s->entry, directory ? AE_IFDIR : AE_IFREG);
  archive_entry_set_perm(s->entry, st.st_mode & 07777);
  archive_entry_set_mtime(s->entry, st.st_mtime, 0);
  archive_entry_set_size(s->entry, directory ? 0 : st.st_size);
  if(archive_write_header(s->writer, s->entry) != ARCHIVE_OK) return tar_error(s);
  if(directory) return tar_push_dir(s, path, name);
  if(!st.st_size) return 0;
  s->fd = open(path, O_RDONLY);
  if(s->fd < 0) {
    return -1;
  }
  snprintf(s->current_file, sizeof(s->current_file), "%s", path);
  s->file_remaining = (unsigned long long)st.st_size;
  s->file_position = 0;
  s->reader = transfer_http_reader_start(s->fd, 0, s->file_remaining, s->file_remaining, s->task);
  return 0;
}

static int
tar_prepare_next(tar_stream_t *s) {
  while(!s->pending.len && s->fd < 0 && !s->finished) {
    if(s->task && task_cancel_requested(s->task)) {
      errno = ECANCELED;
      return -1;
    }
    if(s->stack) {
      tar_frame_t *frame = s->stack;
      const char *name;
      while((name = wfm_readdir_name(frame->dir))) {
        char child[PATH_MAX];
        char child_name[PATH_MAX];

        if(!strcmp(name, ".") || !strcmp(name, "..")) {
          continue;
        }
        if(path_join(child, sizeof(child), frame->path, name) ||
           path_join(child_name, sizeof(child_name), frame->name, name) ||
           tar_start_path(s, child, child_name)) {
          return -1;
        }
        return 0;
      }
      if(wfm_dir_error(frame->dir)) return -1;
      tar_pop_dir(s);
      continue;
    }
    if(s->path_index < s->path_count) {
      const char *path = s->paths[s->path_index++];
      char name[PATH_MAX]; path_basename_copy(path,name,sizeof(name));
      if(tar_start_path(s, path, name)) {
        return -1;
      }
      continue;
    }
    if(archive_write_close(s->writer) != ARCHIVE_OK) return tar_error(s);
    s->finished = 1;
  }
  return 0;
}

static ssize_t
tar_read(void *cls, uint64_t pos, char *buf, size_t max) {
  tar_stream_t *s = cls;
  size_t out = 0;
  unsigned long long progress = 0;
  char progress_current[PATH_MAX] = {0};
  (void)pos;

  if(s->error) return MHD_CONTENT_READER_END_WITH_ERROR;
  while(out < max && !s->done) {
    if(s->task && task_cancel_requested(s->task)) {
      s->error = ECANCELED;
      return MHD_CONTENT_READER_END_WITH_ERROR;
    }
    if(tar_prepare_next(s)) {
      s->error = errno ? errno : EIO;
      return MHD_CONTENT_READER_END_WITH_ERROR;
    }
    if(s->pending.len) {
      size_t left = s->pending.len - s->pending_offset;
      size_t take = left < max - out ? left : max - out;
      memcpy(buf + out, s->pending.data + s->pending_offset, take);
      s->pending_offset += take;
      out += take;
      if(s->pending_offset == s->pending.len) {
        s->pending.len = s->pending_offset = 0;
        s->done = s->finished;
      }
      continue;
    }
    if(s->finished) {
      s->done = 1;
      break;
    }
    if(s->fd >= 0) {
      size_t want = max - out;
      ssize_t n;
      if((unsigned long long)want > s->file_remaining) {
        want = (size_t)s->file_remaining;
      }
      n = transfer_read_at(s->reader, s->fd, buf + out, want, s->file_position);
      if(n <= 0) {
        s->error = n < 0 && errno ? errno : EIO;
        return MHD_CONTENT_READER_END_WITH_ERROR;
      }
      s->payload = buf + out;
      s->payload_left = (size_t)n;
      la_ssize_t written = archive_write_data(s->writer, s->payload, (size_t)n);
      s->payload = NULL;
      if(written != n || s->payload_left) {
        s->error = EIO;
        return MHD_CONTENT_READER_END_WITH_ERROR;
      }
      out += (size_t)n;
      s->file_remaining -= (unsigned long long)n;
      s->file_position += (unsigned long long)n;
      progress += (unsigned long long)n;
      if(s->current_file[0]) {
        snprintf(progress_current, sizeof(progress_current), "%s",
                 s->current_file);
      }
      if(!s->file_remaining) {
        transfer_reader_close(s->reader);
        s->reader = NULL;
        close(s->fd);
        s->fd = -1;
        s->current_file[0] = 0;
        if(archive_write_finish_entry(s->writer) != ARCHIVE_OK) {
          s->error = EIO;
          return MHD_CONTENT_READER_END_WITH_ERROR;
        }
      }
    }
  }
  if(s->task && progress) {
    task_update(s->task, TASK_RUNNING,
                progress_current[0] ? progress_current : NULL,
                progress, NULL);
  }
  return out ? (ssize_t)out : MHD_CONTENT_READER_END_OF_STREAM;
}

static void
tar_close(void *cls) {
  tar_stream_t *s = cls;
  int canceled;

  if(!s) {
    return;
  }
  transfer_reader_close(s->reader);
  if(s->fd >= 0) {
    close(s->fd);
  }
  while(s->stack) {
    tar_pop_dir(s);
  }
  canceled = s->task && task_cancel_requested(s->task);
  if(s->task) {
    char current[PATH_MAX];
    snprintf(current, sizeof(current), "%s",
             s->task->current[0] ? s->task->current : s->task->src);
    if(canceled) {
      task_update(s->task, TASK_CANCELED, current, 0, "canceled");
    } else if(s->error) {
      errno = s->error;
      task_update(s->task, TASK_FAILED, current, 0, strerror(errno));
    } else if(s->done) {
      task_update(s->task, TASK_DONE, current, 0, NULL);
    } else {
      task_update(s->task, TASK_FAILED, current, 0, "client disconnected");
    }
  }
  /* Closing an incomplete entry would zero-fill the rest of the file. */
  if(s->writer && !s->finished) archive_write_fail(s->writer);
  archive_write_free(s->writer);
  archive_entry_free(s->entry);
  free(s->pending.data);
  free_paths(s->paths, s->path_count);
  free(s);
}

static int
prepare_download_task(file_task_t *task) {
  unsigned long long total = 0;
  size_t file_count = 0;
  size_t dir_count = 0;
  size_t i;

  task_update(task, TASK_RUNNING, "preparing", 0, NULL);
  for(i = 0; i < task->src_count; i++) {
    if(count_task_path_bytes(task, task->srcs[i], NULL,
                             &total, &file_count, &dir_count)) {
      return -1;
    }
  }
  pthread_mutex_lock(&g_tasks_lock);
  task->total = total;
  task->file_count = file_count;
  task->dir_count = dir_count;
  task->updated_at = time(NULL);
  pthread_mutex_unlock(&g_tasks_lock);
  return 0;
}

static size_t
append_truncated_name(char *out, size_t size, size_t len, const char *name,
                      size_t limit) {
  if(len >= size || len >= limit) return len;
  if(limit >= size) limit = size - 1;
  size_t n = strnlen(name, limit - len);
  /* Back up to the start of a UTF-8 character split by the byte limit. */
  while(n && (name[n] & 0xc0) == 0x80) n--;
  memcpy(out + len, name, n);
  len += n;
  out[len] = 0;
  return len;
}

static void
download_archive_name(char *out, size_t size, char **paths, size_t count) {
  char name[PATH_MAX];
  size_t len = 0;
  size_t i;

  out[0] = 0;
  for(i = 0; i < count && len < DOWNLOAD_ARCHIVE_NAME_LIMIT; i++) {
    path_basename_copy(paths[i], name, sizeof(name));
    size_t start = len + (len != 0);
    size_t end = append_truncated_name(out, size, start, name,
                                       DOWNLOAD_ARCHIVE_NAME_LIMIT);
    if(end == start) break;
    if(len) out[len] = ' ';
    len = end;
  }
  if(!out[0]) {
    snprintf(out, size, "download");
  }
  snprintf(out + strlen(out), size - strlen(out), ".tar");
}

static size_t
header_quoted_filename(char *out, size_t size, const char *name) {
  size_t len = 0;

  while(*name && len + 1 < size) {
    unsigned char c = (unsigned char)*name++;
    if(c < 0x20 || c == 0x7f || c == '"' || c == '\\') {
      c = '_';
    }
    out[len++] = (char)c;
  }
  out[len] = 0;
  return len;
}

void
add_download_filename_header(struct MHD_Response *resp, const char *name) {
  char quoted[PATH_MAX];
  char header[PATH_MAX * 4 + 64];
  char *encoded = curl_easy_escape(NULL, name, 0);
  header_quoted_filename(quoted, sizeof(quoted), name);
  snprintf(header, sizeof(header), "attachment; filename=\"%s\"%s%s",
           quoted, encoded ? "; filename*=UTF-8''" : "", encoded ? encoded : "");
  curl_free(encoded);
  MHD_add_response_header(resp, "Content-Disposition", header);
}

void
download_version(char *out, size_t size, const struct stat *st) {
  snprintf(out, size, "%llx-%llx-%llx-%llx-%lx", (unsigned long long)st->st_dev,
           (unsigned long long)st->st_ino, (unsigned long long)st->st_size,
           (unsigned long long)st->st_mtime, (unsigned long)st->st_mtim.tv_nsec);
}

static int
register_download(file_task_t *task, const char *path, size_t count, task_state_t state) {
  task->op = TASK_DOWNLOAD;
  task->state = state;
  task->src_count = count;
  snprintf(task->src, sizeof(task->src), "%s%s", path, count > 1 ? " ..." : "");
  snprintf(task->current, sizeof(task->current), "%s", task->src);
  task->updated_at = task->created_at = time(NULL);
  pthread_mutex_lock(&g_tasks_lock);
  remove_finished_tasks_locked();
  if(has_active_task_locked()) {
    pthread_mutex_unlock(&g_tasks_lock);
    return -1;
  }
  task->id = g_next_task_id++;
  task->next = g_tasks;
  g_tasks = task;
  pthread_mutex_unlock(&g_tasks_lock);
  return 0;
}

static enum MHD_Result
create_download_task_response(struct MHD_Connection *conn, char **paths,
                              size_t count) {
  file_task_t *task = calloc(1, sizeof(file_task_t));
  strbuf_t b = {0};
  struct stat st;
  size_t i;

  if(!task) {
    free_paths(paths, count);
    return send_json_error(conn, MHD_HTTP_INTERNAL_SERVER_ERROR, "out of memory");
  }
  if(!count) {
    return download_task_request_error(conn, task, paths, count,
                                       MHD_HTTP_BAD_REQUEST, "no source paths");
  }
  for(i = 0; i < count; i++) {
    if(lstat(paths[i], &st)) {
      return download_task_request_error(conn, task, paths, count,
                                         MHD_HTTP_NOT_FOUND, "file not found");
    }
    if(!S_ISREG(st.st_mode) && !S_ISDIR(st.st_mode)) {
      return download_task_request_error(conn, task, paths, count,
                                         MHD_HTTP_BAD_REQUEST, "invalid path");
    }
  }
  char version[120] = "";
  if(count == 1 && S_ISREG(st.st_mode)) {
    if(strlen(paths[0]) >= sizeof(task->src))
      return download_task_request_error(conn, task, paths, count, MHD_HTTP_BAD_REQUEST, "invalid path");
    task->file_count = 1;
    if(st.st_mtime) download_version(version, sizeof(version), &st);
  }
  task->srcs = paths;
  if(register_download(task, paths[0], count, TASK_QUEUED)) {
    free_task(task);
    return send_json_error(conn, MHD_HTTP_CONFLICT, "another task is running");
  }
  strbuf_printf(&b, "{\"ok\":true,\"task_id\":%lu,\"version\":\"%s\"}", task->id, version);
  return send_buffer(conn, MHD_HTTP_OK, b.data, "application/json");
}

enum MHD_Result
api_download_prepare(struct MHD_Connection *conn, const char *body,
                     size_t body_size) {
  char *paths_raw = body_form_value(body, body_size, "paths");
  char **paths = NULL;
  size_t count = 0;

  if(!paths_raw || parse_paths(paths_raw, &paths, &count)) {
    free(paths_raw);
    return send_json_error(conn, MHD_HTTP_BAD_REQUEST, "invalid path");
  }
  free(paths_raw);
  return create_download_task_response(conn, paths, count);
}

enum MHD_Result
api_download(struct MHD_Connection *conn) {
  char *idstr = query_value(conn, "id");
  unsigned long id = idstr ? strtoul(idstr, NULL, 10) : 0;
  char **paths = NULL;
  size_t count = 0;
  tar_stream_t *stream;
  struct MHD_Response *resp;
  enum MHD_Result ret;
  file_task_t *task;
  char download_name[PATH_MAX];

  free(idstr);
  char *path = fs_path_value(query_value(conn, "path"));
  const char *version = MHD_lookup_connection_value(conn, MHD_GET_ARGUMENT_KIND, "v");
  int retry = id && path && *path && strlen(path) < PATH_MAX && version && *version &&
              MHD_lookup_connection_value(conn, MHD_HEADER_KIND, MHD_HTTP_HEADER_RANGE);
  pthread_mutex_lock(&g_tasks_lock);
  task = find_task_locked(id);
  int matches = task && task->op == TASK_DOWNLOAD &&
                (!path || (task->file_count && !strcmp(task->src, path)));
  if(matches && task->cancel_requested) retry = 0;
  if(matches && (task->state == TASK_QUEUED ||
     (retry && !task_is_active(task) && !has_active_task_locked()))) {
    /* Keep the initiating page's progress and multi-file queue on an immediate retry. */
    task->error[0] = 0;
    task->done = task->speed_sample_done = 0;
    task_reset_speed_locked(task);
    task->state = TASK_RUNNING;
    task->updated_at = time(NULL);
  } else {
    task = NULL;
  }
  pthread_mutex_unlock(&g_tasks_lock);

  /* Browsers retry the original URL after the initiating task has been acknowledged. */
  if(!task && retry) {
    struct stat st;
    if(lstat(path, &st) || !S_ISREG(st.st_mode)) {
      free(path);
      return send_json_error(conn, MHD_HTTP_NOT_FOUND, "file not found");
    }
    task = calloc(1, sizeof(*task));
    if(!task) {
      free(path);
      return send_json_error(conn, MHD_HTTP_INTERNAL_SERVER_ERROR, "out of memory");
    }
    task->file_count = 1;
    if(register_download(task, path, 1, TASK_RUNNING)) {
      free(path);
      free(task);
      return send_json_error(conn, MHD_HTTP_CONFLICT, "another task is running");
    }
  }
  free(path);
  if(!task) return send_json_error(conn, MHD_HTTP_NOT_FOUND, "active task not found");
  if(task->file_count) return download_file_response(conn, task, version);

  if(prepare_download_task(task)) {
    char current[PATH_MAX];
    snprintf(current, sizeof(current), "%s",
             task->current[0] ? task->current : task->src);
    if(errno == ECANCELED || task_cancel_requested(task)) {
      task_update(task, TASK_CANCELED, current, 0, "canceled");
    } else {
      task_update(task, TASK_FAILED, current, 0, strerror(errno));
    }
    return send_json_error(conn, MHD_HTTP_INTERNAL_SERVER_ERROR, NULL);
  }

  paths = task->srcs;
  count = task->src_count;
  if(!(stream = calloc(1, sizeof(*stream)))) {
    task_update(task, TASK_FAILED, task->src, 0, "out of memory");
    return send_json_error(conn, MHD_HTTP_INTERNAL_SERVER_ERROR, "out of memory");
  }
  stream->fd = -1;
  stream->task = task;
  if(tar_init(stream) || !(stream->paths = calloc(count, sizeof(char *)))) {
    stream->error = errno ? errno : ENOMEM;
    tar_close(stream);
    return send_json_error(conn, MHD_HTTP_INTERNAL_SERVER_ERROR, "TAR initialization failed");
  }
  for(size_t i = 0; i < count; i++) {
    if(!(stream->paths[i] = strdup(paths[i]))) {
      stream->error = ENOMEM;
      tar_close(stream);
      return send_json_error(conn, MHD_HTTP_INTERNAL_SERVER_ERROR, "out of memory");
    }
    stream->path_count++;
  }
  resp = MHD_create_response_from_callback(MHD_SIZE_UNKNOWN,
                                           TRANSFER_HTTP_BUFFER_SIZE,
                                           tar_read, stream, tar_close);
  if(!resp) {
    tar_close(stream);
    return MHD_NO;
  }
  MHD_add_response_header(resp, MHD_HTTP_HEADER_CONTENT_TYPE,
                          "application/x-tar");
  download_archive_name(download_name, sizeof(download_name), paths, count);
  add_download_filename_header(resp, download_name);
  ret = websrv_queue_response(conn, MHD_HTTP_OK, resp);
  MHD_destroy_response(resp);
  return ret;
}
