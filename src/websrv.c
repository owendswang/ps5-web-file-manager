#include <signal.h>
#include <errno.h>
#include <poll.h>
#include <pthread.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>

#include <arpa/inet.h>
#include <microhttpd.h>
#include <netinet/in.h>
#include <netinet/tcp.h>
#include <sys/select.h>
#include <sys/socket.h>
#include <unistd.h>

#include "asset.h"
#include "filemgr.h"
#include "websrv.h"
#include "transfer.h"
#include "ntfs.h"
#ifdef __SCE__
#include "app_installer.h"
#endif

#define REQUEST_BODY_MAX (4 * 1024 * 1024)
#define HTTP_CONNECTION_MEMORY_LIMIT (512 * 1024)
#define HTTP_CONNECTION_MEMORY_INCREMENT (HTTP_CONNECTION_MEMORY_LIMIT / 4)
#define HTTP_IDLE_SECONDS 30u

static volatile sig_atomic_t g_stop_requested;
static int g_listen_fd = -1;

/* MHD 1.0.x ignores per-request timeouts in thread-per-connection mode.
 * Track only sockets waiting for a request. MHD notifies us before closing
 * the fd, so the lock also prevents it being reused during shutdown. */
static pthread_mutex_t idle_lock = PTHREAD_MUTEX_INITIALIZER;
static time_t idle_until[FD_SETSIZE];

static time_t
websrv_now(void) {
  struct timespec now;
  clock_gettime(CLOCK_MONOTONIC, &now);
  return now.tv_sec;
}

static void
websrv_set_idle(struct MHD_Connection *conn, int idle) {
  const union MHD_ConnectionInfo *info = MHD_get_connection_info(conn, MHD_CONNECTION_INFO_CONNECTION_FD);
  if(!info || (unsigned)info->connect_fd >= FD_SETSIZE) return;
  pthread_mutex_lock(&idle_lock);
  idle_until[info->connect_fd] = idle ? websrv_now() + HTTP_IDLE_SECONDS : 0;
  pthread_mutex_unlock(&idle_lock);
}

static void
websrv_connection_changed(void *cls, struct MHD_Connection *conn, void **context,
                          enum MHD_ConnectionNotificationCode event) {
  (void)cls;
  (void)context;
  websrv_set_idle(conn, event == MHD_CONNECTION_NOTIFY_STARTED);
}

static void
websrv_reap_idle(time_t now) {
  pthread_mutex_lock(&idle_lock);
  for(int fd = 0; fd < FD_SETSIZE; fd++) {
    if(idle_until[fd] && now >= idle_until[fd]) {
      idle_until[fd] = 0;
      shutdown(fd, SHUT_RDWR);
    }
  }
  pthread_mutex_unlock(&idle_lock);
}

static void
websrv_tune_connection_socket(int fd) {
  /* OrbisOS HTTP sockets need an explicit send buffer to fill a GbE link. */
  TRANSFER_SOCKET_OPTION(fd, SOL_SOCKET, SO_SNDBUF, TRANSFER_SOCKET_BUFFER_SIZE, "HTTP");
  TRANSFER_SOCKET_OPTION(fd, IPPROTO_TCP, TCP_NODELAY, 1, "HTTP");
}

typedef struct request_context {
  char *body;
  size_t size;
  int too_large;
  int upload_stream;
  void *upload_ctx;
} request_context_t;

static enum MHD_Result
websrv_body_too_large(struct MHD_Connection *conn) {
  static const char json[] =
    "{\"ok\":false,\"error\":\"request body is too large\","
    "\"error_code\":\"request_body_too_large\",\"error_arg\":\"\"}";
  struct MHD_Response *resp =
    MHD_create_response_from_buffer(sizeof(json) - 1, (void *)json,
                                    MHD_RESPMEM_PERSISTENT);
  enum MHD_Result ret;

  if(!resp) {
    return MHD_NO;
  }
  MHD_add_response_header(resp, MHD_HTTP_HEADER_CONTENT_TYPE,
                          "application/json");
  ret = websrv_queue_response(conn, MHD_HTTP_CONTENT_TOO_LARGE, resp);
  MHD_destroy_response(resp);
  return ret;
}

enum MHD_Result
websrv_queue_response(struct MHD_Connection *conn, unsigned int status,
                      struct MHD_Response *resp) {
  MHD_add_response_header(resp, MHD_HTTP_HEADER_ACCESS_CONTROL_ALLOW_ORIGIN, "*");
  MHD_add_response_header(resp, MHD_HTTP_HEADER_CACHE_CONTROL, "no-store");
  return MHD_queue_response(conn, status, resp);
}

void
websrv_stop(void) {
  g_stop_requested = 1;
  if(g_listen_fd >= 0) {
    shutdown(g_listen_fd, SHUT_RDWR);
  }
}

int
websrv_stop_requested(void) {
  return g_stop_requested;
}

static enum MHD_Result
websrv_on_request(void *cls, struct MHD_Connection *conn, const char *url,
                  const char *method, const char *version,
                  const char *upload_data, size_t *upload_data_size,
                  void **con_cls) {
  request_context_t *ctx = *con_cls;
  (void)cls;
  (void)version;
  usbntfs_clear_error();

  if(strcmp(method, MHD_HTTP_METHOD_GET) &&
     strcmp(method, MHD_HTTP_METHOD_POST) &&
     strcmp(method, MHD_HTTP_METHOD_HEAD)) {
    return MHD_NO;
  }

  if(!ctx) {
    websrv_set_idle(conn, 0);
    if(!(ctx = calloc(1, sizeof(*ctx)))) {
      return MHD_NO;
    }
    ctx->upload_stream = !strcmp(url, "/api/upload-file") &&
                         !strcmp(method, MHD_HTTP_METHOD_POST);
    *con_cls = ctx;
    /* Reject stale retries before consuming a potentially very large body. */
    if(ctx->upload_stream && filemgr_upload_begin(conn, &ctx->upload_ctx))
      return filemgr_upload_finish(conn, ctx->upload_ctx);
    return MHD_YES;
  }

  if(*upload_data_size) {
    size_t chunk_size = *upload_data_size;

    if(ctx->upload_stream) {
      filemgr_upload_data(ctx->upload_ctx, upload_data, chunk_size);
      *upload_data_size = 0;
      return MHD_YES;
    }

    if(chunk_size > REQUEST_BODY_MAX - ctx->size) {
      ctx->too_large = 1;
    } else if(!ctx->too_large) {
      char *body = realloc(ctx->body, ctx->size + chunk_size + 1);
      if(!body) {
        return MHD_NO;
      }
      ctx->body = body;
      memcpy(ctx->body + ctx->size, upload_data, chunk_size);
      ctx->size += chunk_size;
      ctx->body[ctx->size] = 0;
    }
    *upload_data_size = 0;
    return MHD_YES;
  }

  if(ctx->too_large) return websrv_body_too_large(conn);
  if(ctx->upload_stream) return filemgr_upload_finish(conn, ctx->upload_ctx);

  if(!strncmp(url, "/api/", 5)) {
    return filemgr_api_request(conn, url, method, ctx->body, ctx->size);
  }
  if(!strncmp(url, "/pkg-source/", strlen("/pkg-source/"))) {
    return filemgr_pkg_source_request(conn, url, method);
  }
  if(!strcmp(url, "/fs")) {
    return filemgr_fs_request(conn);
  }
  if(!strcmp(url, "/") || !url[0]) {
    return asset_request(conn, "/index.html");
  }
  if(!strcmp(url, "/favicon.ico")) {
    return asset_request(conn, "/icon0.png");
  }
  return asset_request(conn, url);
}

static void
websrv_on_completed(void *cls, struct MHD_Connection *connection,
                    void **con_cls, enum MHD_RequestTerminationCode reason) {
  request_context_t *ctx = *con_cls;
  (void)cls;

  if(ctx) {
    if(ctx->upload_ctx) {
      filemgr_upload_free(ctx->upload_ctx);
      MHD_set_connection_option(connection, MHD_CONNECTION_OPTION_TIMEOUT, 0u);
    }
    free(ctx->body);
    free(ctx);
  }
  *con_cls = NULL;
  if(reason == MHD_REQUEST_TERMINATED_COMPLETED_OK) websrv_set_idle(connection, 1);
}

int
websrv_listen(unsigned short port) {
  struct sockaddr_in server_addr;
  struct sockaddr_in client_addr;
  struct MHD_Daemon *httpd;
  socklen_t addr_len;
  int connfd;
  int srvfd;

  signal(SIGPIPE, SIG_IGN);

  if((srvfd = socket(AF_INET, SOCK_STREAM, 0)) < 0) {
    perror("socket");
    return -1;
  }

  if(setsockopt(srvfd, SOL_SOCKET, SO_REUSEADDR, &(int){1}, sizeof(int)) < 0) {
    perror("setsockopt");
    close(srvfd);
    return -1;
  }
  /* Set before listen so accepted PS5 sockets inherit the larger window. */
  TRANSFER_SOCKET_OPTION(srvfd, SOL_SOCKET, SO_RCVBUF, TRANSFER_SOCKET_BUFFER_SIZE, "HTTP");

  memset(&server_addr, 0, sizeof(server_addr));
  server_addr.sin_family = AF_INET;
  server_addr.sin_addr.s_addr = htonl(INADDR_ANY);
  server_addr.sin_port = htons(port);

  if(bind(srvfd, (struct sockaddr *)&server_addr, sizeof(server_addr))) {
    perror("bind");
    close(srvfd);
    return -1;
  }
  if(listen(srvfd, 16)) {
    perror("listen");
    close(srvfd);
    return -1;
  }
#ifdef __SCE__
  app_install_if_needed(port);
#endif
  g_stop_requested = 0;
  g_listen_fd = srvfd;

  if(!(httpd = MHD_start_daemon(MHD_USE_THREAD_PER_CONNECTION | MHD_USE_ITC |
#if WFM_DEBUG
                                MHD_USE_DEBUG |
#endif
                                MHD_USE_NO_LISTEN_SOCKET |
                                MHD_USE_INTERNAL_POLLING_THREAD | MHD_USE_TURBO,
                                0, NULL, NULL, &websrv_on_request, NULL,
                                MHD_OPTION_NOTIFY_CONNECTION, &websrv_connection_changed, NULL,
                                MHD_OPTION_CONNECTION_MEMORY_LIMIT,
                                (size_t)HTTP_CONNECTION_MEMORY_LIMIT,
                                MHD_OPTION_CONNECTION_MEMORY_INCREMENT,
                                (size_t)HTTP_CONNECTION_MEMORY_INCREMENT,
                                MHD_OPTION_NOTIFY_COMPLETED,
                                &websrv_on_completed, NULL, MHD_OPTION_END))) {
    perror("MHD_start_daemon");
    close(srvfd);
    return -1;
  }

  struct pollfd listener = {.fd = srvfd, .events = POLLIN};
  time_t last_cleanup = websrv_now();
  while(!g_stop_requested) {
    int ready = poll(&listener, 1, 5000);
    if(ready < 0 && errno != EINTR) break;
    if(g_stop_requested) break;
    time_t now = websrv_now();
    if(now - last_cleanup >= 5) {
      websrv_reap_idle(now);
      usbntfs_reap_idle();
      last_cleanup = now;
    }
    if(ready <= 0) continue;
    addr_len = sizeof(client_addr);
    if((connfd = accept(srvfd, (struct sockaddr *)&client_addr, &addr_len)) < 0) {
#if WFM_DEBUG
      if(!g_stop_requested) perror("accept");
#endif
      break;
    }
    websrv_tune_connection_socket(connfd);
    if(MHD_add_connection(httpd, connfd, (struct sockaddr *)&client_addr,
                          addr_len) != MHD_YES) {
#if WFM_DEBUG
      perror("MHD_add_connection");
#endif
      close(connfd);
      break;
    }
  }

  MHD_stop_daemon(httpd);
  g_listen_fd = -1;
  return close(srvfd);
}

unsigned short websrv_port(void) {
  struct sockaddr_in address;
  socklen_t size = sizeof(address);
  return g_listen_fd >= 0 && !getsockname(g_listen_fd, (struct sockaddr *)&address, &size) ?
    ntohs(address.sin_port) : 0;
}
