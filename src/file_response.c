#include "filemgr.h"

#include <stdint.h>
#include <errno.h>
#include <string.h>
#include <netinet/in.h>
#include <stdio.h>
#include <stdlib.h>
#include <sys/stat.h>
#include <sys/types.h>

#include "filemgr_internal.h"
#include "mime.h"
#include "path_util.h"
#include "websrv.h"
#include "vfs.h"
#include "pkg_installer.h"
#include "pkg_info.h"
#include "transfer.h"

typedef struct file_stream {
  int fd;
  uint64_t start, size, file_size;
  file_task_t *task;
  uint64_t sent;
  int error;
  transfer_reader_t *reader;
  int reader_initialized;
#if WFM_DEBUG
  int trace_pkg;
  struct timespec started, sampled;
  uint64_t sample_sent;
#endif
} file_stream_t;

#if WFM_DEBUG
/* Each HTTP range has its own progress. The installer may reread or skip ranges. */
static void
log_pkg_progress(file_stream_t *stream, int closing) {
  struct timespec now;
  if(clock_gettime(CLOCK_MONOTONIC, &now)) return;
  long long ns = timespec_delta_ns(&now, closing ? &stream->started : &stream->sampled);
  if(!closing && ns < 3000000000LL) return;
  uint64_t bytes = stream->sent - (closing ? 0 : stream->sample_sent);
  fprintf(stderr, "PKG HTTP fd=%d %soffset=%llu range=%llu/%llu bytes (%.1f%%) %s=%.1f MB/s\n",
          stream->fd, closing ? "closed " : "", (unsigned long long)stream->start,
          (unsigned long long)stream->sent, (unsigned long long)stream->size,
          stream->size ? 100.0 * stream->sent / stream->size : 0.0,
          closing ? "avg" : "speed", ns > 0 ? bytes * 1000.0 / ns : 0.0);
  stream->sampled = now;
  stream->sample_sent = stream->sent;
}
#endif

static ssize_t
file_read(void *cls, uint64_t pos, char *buf, size_t max) {
  file_stream_t *stream = cls;
  if(stream->task && task_cancel_requested(stream->task))
    return MHD_CONTENT_READER_END_WITH_ERROR;
  if(pos >= stream->size) return MHD_CONTENT_READER_END_OF_STREAM;
  if(max > stream->size - pos) max = (size_t)(stream->size - pos);
  if(!stream->reader_initialized) {
    stream->reader = transfer_http_reader_start(stream->fd, stream->start + pos, stream->size - pos, stream->file_size, stream->task);
    stream->reader_initialized = 1;
  }
  ssize_t len = transfer_read_at(stream->reader, stream->fd, buf, max, stream->start + pos);
  if(len <= 0) {
    int error = len < 0 && errno ? errno : EIO;
    if(stream->task) stream->error = error;
#if WFM_DEBUG
    if(stream->trace_pkg) {
      fprintf(stderr, "PKG HTTP fd=%d read failed at %llu: errno=%d (%s)\n",
              stream->fd, (unsigned long long)(stream->start + pos), error, strerror(error));
      errno = error;
    }
#endif
    return MHD_CONTENT_READER_END_WITH_ERROR;
  }
  int track = stream->task != NULL;
#if WFM_DEBUG
  track |= stream->trace_pkg;
#endif
  uint64_t end = pos + (uint64_t)len;
  if(track && end > stream->sent) {
    if(stream->task)
      task_update(stream->task, TASK_RUNNING, stream->task->src, end - stream->sent, NULL);
    stream->sent = end;
#if WFM_DEBUG
    if(stream->trace_pkg) log_pkg_progress(stream, 0);
#endif
  }
  return len;
}

static void
file_close(void *cls) {
  file_stream_t *stream = cls;
#if WFM_DEBUG
  if(stream->trace_pkg && stream->sent) log_pkg_progress(stream, 1);
#endif
  transfer_reader_close(stream->reader);
  close(stream->fd);
  file_task_t *task = stream->task;
  if(task) {
    if(task_cancel_requested(task))
      task_update(task, TASK_CANCELED, task->src, 0, "canceled");
    else if(stream->error || stream->sent < stream->size)
      task_update(task, TASK_FAILED, task->src, 0,
                  stream->error ? strerror(stream->error) : "client disconnected");
    else
      task_update(task, TASK_DONE, task->src, 0, NULL);
  }
  free(stream);
}

/* One byte range, including open-ended and suffix forms; no signed/overflow values. */
static int
file_range(const char *range, uint64_t size, uint64_t *start, uint64_t *length) {
  char *end;
  uint64_t first, last;
  if(strncmp(range, "bytes=", 6) || !size) return -1;
  range += 6;
  int suffix = *range == '-';
  if(suffix) range++;
  if(*range < '0' || *range > '9') return -1;
  errno = 0;
  first = strtoull(range, &end, 10);
  if(errno) return -1;
  if(suffix) {
    if(*end || !first) return -1;
    *length = first < size ? first : size;
    *start = size - *length;
    return 0;
  }
  if(*end++ != '-' || first >= size) return -1;
  last = size - 1;
  if(*end) {
    if(*end < '0' || *end > '9') return -1;
    errno = 0;
    last = strtoull(end, &end, 10);
    if(errno || *end || last < first) return -1;
    if(last >= size) last = size - 1;
  }
  *start = first;
  *length = last - first + 1;
  return 0;
}

static enum MHD_Result
file_response_open(struct MHD_Connection *conn, const char *path, int fd,
                   const struct stat *known, file_task_t *task, const char *version) {
  struct stat st;
  struct MHD_Response *resp;
  if(known) st = *known;
  if(fd < 0 || (!known && fstat(fd, &st)) || !S_ISREG(st.st_mode) || st.st_size < 0) {
    if(fd >= 0) close(fd);
    if(task) task_update(task, TASK_FAILED, path, 0, "file not found");
    return send_json_error(conn, MHD_HTTP_NOT_FOUND, "file not found");
  }
  uint64_t start = 0, length = (uint64_t)st.st_size;
  const char *range = MHD_lookup_connection_value(conn, MHD_HEADER_KIND, MHD_HTTP_HEADER_RANGE);
  unsigned int status = MHD_HTTP_OK;
  char content_range[100];
  char etag[128];
  if(task) {
    char current[120];
    download_version(current, sizeof(current), &st);
    if(version && strcmp(version, current)) {
      close(fd);
      task_update(task, TASK_FAILED, path, 0, "file changed");
      return send_json_error(conn, MHD_HTTP_PRECONDITION_FAILED, "file changed");
    }
    snprintf(etag, sizeof(etag), "\"%s\"", current);
    const char *validator = MHD_lookup_connection_value(conn, MHD_HEADER_KIND, "If-Range");
    if(validator && strcmp(validator, etag)) range = NULL;
  }
  if(range && file_range(range, (uint64_t)st.st_size, &start, &length)) {
    close(fd);
    if(task) task_update(task, TASK_FAILED, path, 0, "invalid range");
    resp = MHD_create_response_from_buffer(0, NULL, MHD_RESPMEM_PERSISTENT);
    if(!resp) return MHD_NO;
    snprintf(content_range, sizeof(content_range), "bytes */%llu", (unsigned long long)st.st_size);
    MHD_add_response_header(resp, MHD_HTTP_HEADER_CONTENT_RANGE, content_range);
    MHD_add_response_header(resp, MHD_HTTP_HEADER_ACCEPT_RANGES, "bytes");
    enum MHD_Result ret = websrv_queue_response(conn, MHD_HTTP_RANGE_NOT_SATISFIABLE, resp);
    MHD_destroy_response(resp);
    return ret;
  }
  file_stream_t *stream = malloc(sizeof(*stream));
  if(!stream) {
    close(fd);
    if(task) task_update(task, TASK_FAILED, path, 0, "out of memory");
    return MHD_NO;
  }
  *stream = (file_stream_t){.fd = fd, .start = start, .size = length, .task = task,
    .file_size = (uint64_t)st.st_size};
  if(task) {
    pthread_mutex_lock(&g_tasks_lock);
    task->total = start + length;
    task->done = start;
    pthread_mutex_unlock(&g_tasks_lock);
  }
#if WFM_DEBUG
  if(known && !clock_gettime(CLOCK_MONOTONIC, &stream->started)) {
    stream->trace_pkg = 1;
    stream->sampled = stream->started;
    fprintf(stderr, "PKG HTTP fd=%d opened start=%llu length=%llu file=%llu\n", fd,
            (unsigned long long)start, (unsigned long long)length,
            (unsigned long long)stream->file_size);
  }
#endif
  size_t buffer_size = task || transfer_use_pipeline(stream->file_size) ? TRANSFER_HTTP_BUFFER_SIZE : 512 * 1024;
  if(length < buffer_size) buffer_size = length ? (size_t)length : 1;
  resp = MHD_create_response_from_callback(length, buffer_size, file_read, stream, file_close);
  if(!resp) { file_close(stream); return MHD_NO; }
  if(task) {
    char name[PATH_MAX];
    path_basename_copy(path, name, sizeof(name));
    add_download_filename_header(resp, name[0] ? name : "download");
    MHD_add_response_header(resp, "ETag", etag);
  }
  const char *mime = task ? "application/octet-stream" : mime_get_type(path);
  if(mime) MHD_add_response_header(resp, MHD_HTTP_HEADER_CONTENT_TYPE, mime);
  MHD_add_response_header(resp, MHD_HTTP_HEADER_ACCEPT_RANGES, "bytes");
  if(range) {
    status = MHD_HTTP_PARTIAL_CONTENT;
    snprintf(content_range, sizeof(content_range), "bytes %llu-%llu/%llu",
             (unsigned long long)start, (unsigned long long)(start + length - 1),
             (unsigned long long)st.st_size);
    MHD_add_response_header(resp, MHD_HTTP_HEADER_CONTENT_RANGE, content_range);
  }
  enum MHD_Result ret = websrv_queue_response(conn, status, resp);
  MHD_destroy_response(resp);
  return ret;
}

enum MHD_Result
download_file_response(struct MHD_Connection *conn, file_task_t *task, const char *version) {
  return file_response_open(conn, task->src, open(task->src, O_RDONLY), NULL, task, version);
}

enum MHD_Result
filemgr_fs_request(struct MHD_Connection *conn) {
  if(has_active_task()) return send_json_error(conn, MHD_HTTP_CONFLICT, "another task is running");
  char *path = fs_path_value(query_value(conn, "path"));
  enum MHD_Result ret = path ? file_response_open(conn, path, open(path, O_RDONLY), NULL, NULL, NULL) :
    send_json_error(conn, MHD_HTTP_NOT_FOUND, "file not found");
  free(path);
  return ret;
}

enum MHD_Result
filemgr_pkg_source_request(struct MHD_Connection *conn, const char *url, const char *method) {
  const union MHD_ConnectionInfo *info = MHD_get_connection_info(conn, MHD_CONNECTION_INFO_CLIENT_ADDRESS);
  const struct sockaddr_in *peer = info ? (const struct sockaddr_in *)info->client_addr : NULL;
  if(!peer || peer->sin_family != AF_INET || ntohl(peer->sin_addr.s_addr) != INADDR_LOOPBACK)
    return send_json_error(conn, MHD_HTTP_FORBIDDEN, "package source is only available locally");
  if(strcmp(method, MHD_HTTP_METHOD_GET) && strcmp(method, MHD_HTTP_METHOD_HEAD))
    return send_json_error(conn, MHD_HTTP_METHOD_NOT_ALLOWED, "invalid method");
  const char *name = url + strlen("/pkg-source/");
  struct stat st;
  int fd = pkg_installer_source_open(name, &st);
#if WFM_DEBUG
  if(fd < 0) {
    int error = errno;
    fprintf(stderr, "PKG HTTP source open failed: errno=%d (%s)\n", error, strerror(error));
    errno = error;
  }
#endif
  if(fd >= 0 && !strcmp(strrchr(name, '.'), ".png")) {
    enum MHD_Result ret = pkg_icon_response_fd(conn, fd);
    close(fd);
    return ret;
  }
  return file_response_open(conn, name, fd, &st, NULL, NULL);
}
