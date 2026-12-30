#include "smb.h"
#include "remote.h"
#include "ntfs.h"
#include "filemgr_internal.h"
#include "path_util.h"
#include "transfer.h"
#define WFM_VFS_IMPLEMENTATION
#include "vfs.h"
#undef WFM_VFS_IMPLEMENTATION

#include <ctype.h>
#include <dirent.h>
#include <errno.h>
#include <fcntl.h>
#include <pthread.h>
#include <poll.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <strings.h>
#include <sys/stat.h>
#include <sys/statvfs.h>
#include <time.h>
#include <unistd.h>
#include <sys/socket.h>
#include <smb2/libsmb2-raw.h>
#include <smb2/smb2-errors.h>

#define SMB_CONNECTION_MAX 64
#define PATHS_FILE "paths.conf"
#define SMB_TIMEOUT_SECONDS 30 /* Allow sleeping disks to spin up. */
#if WFM_DEBUG
#define SMB_DEBUG(...) do { fprintf(stderr, "SMB "); fprintf(stderr, __VA_ARGS__); fputc('\n', stderr); } while(0)
#else
#define SMB_DEBUG(...) do {} while(0)
#endif
typedef struct saved_smb {
  smb_address_t address;
  time_t checked_at;
  int available;
  int authenticated;
  unsigned long long free_bytes;
  unsigned long long total_bytes;
} saved_smb_t;

static saved_smb_t connections[SMB_CONNECTION_MAX];
static size_t connection_count;
static pthread_once_t config_once = PTHREAD_ONCE_INIT;
static pthread_mutex_t config_mutex = PTHREAD_MUTEX_INITIALIZER;
static pthread_mutex_t client_mutex = PTHREAD_MUTEX_INITIALIZER;
static int config_error;
static char client_error[512];
static uint32_t client_status;
static int refreshing_spaces;

int smb_path(const char *path) { return path && !strncmp(path, "smb://", 6); }
void smb_lock(void) { pthread_mutex_lock(&client_mutex); }
void smb_unlock(void) { pthread_mutex_unlock(&client_mutex); }
int smb_result(int result) {
  if(result < 0) { errno = -result; return -1; }
  return result;
}
int smb_path_current(const char *current, const char *root) {
  size_t len = strlen(root);
  return current && !strncmp(current, root, len) &&
    (!current[len] || current[len] == '/');
}

static size_t connection_index(const char *path) {
  size_t index;
  for(index = 0; index < connection_count; index++)
    if(!strcmp(connections[index].address.path, path)) break;
  return index;
}

/* Caller holds config_mutex. A nested saved path takes precedence over its parent. */
static size_t current_space_index(const char *path) {
  size_t best = connection_count, longest = 0;
  for(size_t i = 0; i < connection_count; i++) {
    const char *root = connections[i].address.path;
    size_t len = strlen(root);
    if(len > longest && smb_path_current(path, root)) {
      best = i;
      longest = len;
    }
  }
  return best;
}

static int can_probe_remote(const saved_smb_t *saved) {
  const char *user = saved->address.user;
  return saved->authenticated || !user[0] || !strcasecmp(user, "Guest") || !strcasecmp(user, "anonymous");
}

static int copy_field(char *out, size_t size, const char *in, size_t len) {
  if(len >= size) { errno = ENAMETOOLONG; return -1; }
  memcpy(out, in, len);
  out[len] = 0;
  return 0;
}

static int decode_credential(char *value) {
  /* SMB rejects incomplete escapes. curl otherwise preserves them literally. */
  for(char *p = value; (p = strchr(p, '%')); p += 3) {
    if(!isxdigit((unsigned char)p[1]) || !isxdigit((unsigned char)p[2])) {
      errno = EINVAL;
      return -1;
    }
  }
  if(url_decode_inplace(value)) return -1;
  for(const unsigned char *p = (unsigned char *)value; *p; p++)
    if(*p < 32 || *p == 127) { errno = EINVAL; return -1; }
  return 0;
}

int smb_parse_address(const char *input, smb_address_t *a) {
  const char *authority, *slash, *server, *at, *share, *end;
  memset(a, 0, sizeof(*a));
  if(!smb_path(input) || strlen(input) >= PATH_MAX) goto invalid;
  for(const unsigned char *p = (const unsigned char *)input; *p; p++)
    if(*p < 32 || *p == 127 || *p == '\\') goto invalid;
  authority = input + 6;
  slash = strchr(authority, '/');
  if(!slash || slash == authority || !slash[1]) goto invalid;
  at = memchr(authority, '@', (size_t)(slash - authority));
  server = authority;
  if(at) {
    const char *colon = memchr(authority, ':', (size_t)(at - authority));
    const char *user_end = colon ? colon : at;
    const char *semicolon = memchr(authority, ';', (size_t)(user_end - authority));
    const char *user = authority;
    if(semicolon) {
      if(copy_field(a->domain, sizeof(a->domain), authority, (size_t)(semicolon - authority))) return -1;
      user = semicolon + 1;
    }
    if(user == user_end || copy_field(a->user, sizeof(a->user), user, (size_t)(user_end - user))) goto invalid;
    if(colon && copy_field(a->password, sizeof(a->password), colon + 1, (size_t)(at - colon - 1))) return -1;
    if(decode_credential(a->user) || decode_credential(a->password) || decode_credential(a->domain)) return -1;
    server = at + 1;
  } else strcpy(a->user, "Guest");
  if(server == slash || copy_field(a->server, sizeof(a->server), server, (size_t)(slash - server))) goto invalid;
  for(char *p = a->server; *p; p++) {
    if(isspace((unsigned char)*p) || *p == '@' || *p == '?' || *p == '#') goto invalid;
    *p = (char)tolower((unsigned char)*p);
  }
  char *port = strrchr(a->server, ':');
  if(port && port[1] && strspn(port + 1, "0123456789") == strlen(port + 1) &&
     strtoul(port + 1, NULL, 10) == 445) *port = 0;
  if(!a->server[0]) goto invalid;
  share = slash + 1;
  end = strchr(share, '/');
  if(!end) end = share + strlen(share);
  if(end == share || copy_field(a->share, sizeof(a->share), share, (size_t)(end - share))) goto invalid;
  if(strchr(a->share, '?') || !strcmp(a->share, ".") || !strcmp(a->share, "..")) goto invalid;
  if(*end && copy_field(a->relative, sizeof(a->relative), end + 1, strlen(end + 1))) return -1;
  size_t len = strlen(a->relative);
  while(len && a->relative[len - 1] == '/') a->relative[--len] = 0;
  if(a->relative[0] && !relative_path_safe(a->relative)) goto invalid;
  int n = snprintf(a->path, sizeof(a->path), "smb://%s/%s%s%s", a->server,
                   a->share, a->relative[0] ? "/" : "", a->relative);
  if(n < 0 || (size_t)n >= sizeof(a->path)) { errno = ENAMETOOLONG; return -1; }
  return 0;
invalid:
  errno = EINVAL;
  return -1;
}

static void trim_local_path(char *path) {
  size_t len = strlen(path);
  while(len > 1 && path[len - 1] == '/') path[--len] = 0;
}

static int builtin_local_path(const char *path) {
  return !strcmp(path, "/") || !strcmp(path, "/data") ||
    (!strncmp(path, "/mnt/", 5) && path[5] && !strchr(path + 5, '/'));
}

static int parse_saved_address(const char *path, smb_address_t *a) {
  if(net_path(path)) return net_parse_address(path,a);
  if(path[0] != '/') return smb_parse_address(path, a);
  memset(a, 0, sizeof(*a));
  if(copy_field(a->path, sizeof(a->path), path, strlen(path))) return -1;
  trim_local_path(a->path);
  return 0;
}

static const char *config_dir(void) {
  const char *override = getenv("WFM_CONFIG_DIR");
  return override && override[0] ? override : "/data/wfm/config";
}

/* Line order is display order. Only remote entries need a username and domain. */
static int write_connections(FILE *file, size_t start) {
  for(size_t i = start; i < connection_count; i++) {
    const smb_address_t *a = &connections[i].address;
    if((a->path[0] == '/' ? fprintf(file, "%s\n", a->path) :
        fprintf(file, "%s\t%s\t%s\n", a->path, a->user, a->domain)) < 0) return -1;
  }
  return 0;
}

static int save_config(const char *name, size_t start) {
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
  int result = fchmod(fd, 0600) || write_connections(file, start) || fflush(file) || fsync(fd);
  int error = errno;
  if(fclose(file) && !result) { result = -1; error = errno; }
  if(!result && rename(temp, path)) { result = -1; error = errno; }
  if(result) unlink(temp);
  errno = error;
  return result ? -1 : 0;
}

static int load_config_file(const char *name) {
  char path[PATH_MAX], line[PATH_MAX + 1100];
  if(path_join(path, sizeof(path), config_dir(), name)) return ENAMETOOLONG;
  FILE *file = fopen(path, "rb");
  if(!file) return errno;
  size_t start = connection_count;
  int strip_passwords = 0, error = 0;
  while(fgets(line, sizeof(line), file)) {
    char *p = line, *fields[3];
    line[strcspn(line, "\r\n")] = 0;
    if(!line[0] || line[0] == '#') continue;
    for(size_t i = 0; i < 3; i++) fields[i] = strsep(&p, "\t");
    /* Ignore saved TLS connections without downgrading them or blocking other paths. */
    if(!strncmp(fields[0],"ftps://",7) ||
       !strncmp(fields[0],"webdavs://",10) || !strncmp(fields[0],"davs://",7) ||
       !strncmp(fields[0],"https://",8)) continue;
    int local = fields[0][0] == '/';
    if(p) strip_passwords = 1;
    smb_address_t a;
    if((!local && !fields[2]) || (p && strchr(p, '\t')) ||
       (local && ((fields[1] && fields[1][0]) || (fields[2] && fields[2][0]))) ||
       parse_saved_address(fields[0], &a) ||
       (!local && (copy_field(a.user, sizeof(a.user), fields[1], strlen(fields[1])) ||
                   copy_field(a.domain, sizeof(a.domain), fields[2], strlen(fields[2]))))) {
      error = EINVAL; break;
    }
    if((local && builtin_local_path(a.path)) || connection_index(a.path) < connection_count) continue;
    memset(a.password, 0, sizeof(a.password));
    if(connection_count == SMB_CONNECTION_MAX) { error = EINVAL; break; }
    connections[connection_count++] = (saved_smb_t){.address = a, .available = -1};
  }
  if(ferror(file)) error = EIO;
  fclose(file);
  memset(line, 0, sizeof(line));
  /* Keep the existing cleanup for early four-column files. */
  if(!error && strip_passwords && save_config(name, start)) return EIO;
  return error;
}

static void move_connection(size_t from, size_t to) {
  if(from == to) return;
  saved_smb_t saved = connections[from];
  if(from < to) memmove(connections + from, connections + from + 1, (to - from) * sizeof(saved));
  else memmove(connections + to + 1, connections + to, (from - to) * sizeof(saved));
  connections[to] = saved;
}

static void load_config(void) {
  /* Even an empty paths.conf supersedes the old files after the last removal. */
  config_error = load_config_file(PATHS_FILE);
  if(config_error != ENOENT) return;
  config_error = 0;
  static const char *const legacy[] = {"smb.conf", "ftp.conf", "webdav.conf", "custom.conf"};
  for(size_t i = 0; i < sizeof(legacy) / sizeof(*legacy); i++) {
    int error = load_config_file(legacy[i]);
    if(error && error != ENOENT) config_error = error;
  }
  /* Some early smb.conf files also contained local paths. */
  size_t next = 0;
  for(size_t i = 0; i < connection_count; i++)
    if(connections[i].address.path[0] != '/') move_connection(i, next++);
}

static int smb_login_failed(uint32_t status) {
  return status == SMB2_STATUS_LOGON_FAILURE || status == SMB2_STATUS_WRONG_PASSWORD ||
    status == SMB2_STATUS_WRONG_PASSWORD_CORE || status == SMB2_STATUS_NO_SUCH_USER;
}

static struct smb2_context *connect_address(const smb_address_t *a) {
  client_error[0] = 0;
  client_status = 0;
  char first_error[240] = {0};
  /* Match websrv: empty-password NTLM first, then an anonymous session.
     NULL and "" select different NTLM messages in libsmb2. */
  for(int attempt = 0; attempt < (a->password[0] ? 1 : 2); attempt++) {
    struct smb2_context *ctx = smb2_init_context();
    if(!ctx) { errno = ENOMEM; return NULL; }
    smb2_set_timeout(ctx, SMB_TIMEOUT_SECONDS);
    smb2_set_user(ctx, a->user);
    smb2_set_password(ctx, attempt ? NULL : a->password);
    smb2_set_security_mode(ctx, SMB2_NEGOTIATE_SIGNING_ENABLED);
    if(a->domain[0]) smb2_set_domain(ctx, a->domain);
    SMB_DEBUG("connect server=%s share=%s user=%s domain=%s auth=%s password=%s signing=enabled timeout=%ds",
              a->server, a->share, a->user, a->domain[0] ? a->domain : "(default)",
              attempt ? "anonymous" : "NTLM", a->password[0] ? "present" : "empty", SMB_TIMEOUT_SECONDS);
    int result = smb2_connect_share(ctx, a->server, a->share, a->user);
    if(result >= 0) {
      int fd = smb2_get_fd(ctx);
      TRANSFER_SOCKET_OPTION(fd, SOL_SOCKET, SO_RCVBUF, TRANSFER_SOCKET_BUFFER_SIZE, "SMB connection");
      TRANSFER_SOCKET_OPTION(fd, SOL_SOCKET, SO_SNDBUF, TRANSFER_SOCKET_BUFFER_SIZE, "SMB connection");
      SMB_DEBUG("connected server=%s share=%s auth=%s dialect=0x%04x",
                a->server, a->share, attempt ? "anonymous" : "NTLM", smb2_get_dialect(ctx));
      SMB_DEBUG("limits read=%u write=%u bytes", smb2_get_max_read_size(ctx), smb2_get_max_write_size(ctx));
      return ctx;
    }
    SMB_DEBUG("connect failed server=%s share=%s auth=%s rc=%d errno=%d ntstatus=0x%08x dialect=0x%04x detail=%s",
              a->server, a->share, attempt ? "anonymous" : "NTLM", result, -result,
              (unsigned int)smb2_get_nterror(ctx), smb2_get_dialect(ctx), smb2_get_error(ctx));
    if(!a->password[0] && !attempt) {
      snprintf(first_error, sizeof(first_error), "%.239s", smb2_get_error(ctx));
      SMB_DEBUG("retrying empty-password connection as anonymous server=%s share=%s", a->server, a->share);
    } else if(attempt) {
      snprintf(client_error, sizeof(client_error), "empty-password: %.220s; anonymous: %.220s",
               first_error, smb2_get_error(ctx));
    } else {
      snprintf(client_error, sizeof(client_error), "%s", smb2_get_error(ctx));
    }
    uint32_t status = smb2_get_nterror(ctx);
    client_status = status;
    smb2_destroy_context(ctx);
    errno = smb_login_failed(status) ? EACCES : -result;
  }
  return NULL;
}

struct smb2_context *smb_connect_path(const char *path, smb_address_t *a) {
  if(smb_parse_address(path, a)) return NULL;
  pthread_once(&config_once, load_config);
  pthread_mutex_lock(&config_mutex);
  size_t index = current_space_index(a->path);
  int found = index < connection_count;
  if(found) {
    const smb_address_t *saved = &connections[index].address;
    strcpy(a->user, saved->user);
    strcpy(a->domain, saved->domain);
    strcpy(a->password, saved->password);
  }
  pthread_mutex_unlock(&config_mutex);
  if(!found) { errno = ENOENT; return NULL; }
  return connect_address(a);
}

int storage_remote_address(const char *path, smb_address_t *address) {
  pthread_once(&config_once, load_config);
  pthread_mutex_lock(&config_mutex);
  size_t index = current_space_index(path);
  int error = 0;
  if(index == connection_count) error = config_error ? config_error : ENOENT;
  else {
    *address = connections[index].address;
    if(!can_probe_remote(&connections[index])) error = EACCES;
  }
  pthread_mutex_unlock(&config_mutex);
  if(error) { errno = error; return -1; }
  return 0;
}

typedef struct share_enum_result {
  int done;
  int status;
  struct smb2_share_enum_reply *reply;
} share_enum_result_t;

static void share_enum_cb(struct smb2_context *ctx, int status, void *data, void *opaque) {
  share_enum_result_t *result = opaque;
  result->status = status;
  result->reply = data;
  result->done = 1;
}

static const char *path_error_code(int error) {
  switch(error) {
    case ENOENT: return "storage_path_not_found";
    case ENOTDIR: return "storage_path_not_directory";
    case EACCES: case EPERM: return "storage_path_denied";
    case ENAMETOOLONG: return "storage_path_too_long";
    case ELOOP: return "storage_path_loop";
    case EINVAL: return "storage_path_invalid";
    default: return "storage_path_unavailable";
  }
}

static const char *smb_error_code(int error, uint32_t status, const char *detail, const char *fallback) {
  if(smb_login_failed(status)) return "smb_password_required";
  switch(status) {
    case SMB2_STATUS_BAD_NETWORK_NAME: return "smb_share_not_found";
    case SMB2_STATUS_NO_SUCH_FILE:
    case SMB2_STATUS_OBJECT_NAME_NOT_FOUND:
    case SMB2_STATUS_OBJECT_PATH_NOT_FOUND: return "storage_path_not_found";
    case SMB2_STATUS_NOT_A_DIRECTORY: return "storage_path_not_directory";
    case SMB2_STATUS_ACCESS_DENIED:
    case SMB2_STATUS_NETWORK_ACCESS_DENIED: return "storage_path_denied";
    case SMB2_STATUS_NOT_SUPPORTED:
    case SMB2_STATUS_INVALID_PARAMETER: return "smb_protocol_error";
    case SMB2_STATUS_IO_TIMEOUT: return "smb_timeout";
  }
  if(strstr(detail, "Can not resolve into IPv4/v6")) return "smb_host_not_found";
  if(strstr(detail, "POLLHUP")) return "smb_connection_closed";
  if(strstr(detail, "Timeout expired") || strstr(detail, "timed out")) return "smb_timeout";
  /* The pinned libsmb2 sync wrapper returns -1 for socket failures; its detail retains the OS errno. */
  const char *socket_error = strstr(detail, "Socket connect failed with ");
  if(socket_error) sscanf(socket_error, "Socket connect failed with %d", &error);
  switch(error) {
    case ETIMEDOUT: return "smb_timeout";
    case ECONNREFUSED: return "smb_connection_refused";
    case ECONNRESET: case ECONNABORTED: case ENETRESET: return "smb_connection_closed";
    case EHOSTUNREACH: case ENETUNREACH: case EHOSTDOWN: return "smb_unreachable";
    case ENOENT: case ENOTDIR: case EACCES: return path_error_code(error);
    default: return fallback;
  }
}

enum MHD_Result api_smb_shares(struct MHD_Connection *conn, const char *body, size_t size) {
  char *input = body_form_value(body, size, "address");
  trim_whitespace(input);
  char *password = body_form_value(body, size, "password");
  char ipc[PATH_MAX];
  smb_address_t a;
  size_t len = input ? strlen(input) : 0;
  if(len && input[len - 1] == '/') input[--len] = 0;
  int valid = input && smb_path(input) && !strchr(input + 6, '/') &&
    snprintf(ipc, sizeof(ipc), "%s/IPC$", input) < (int)sizeof(ipc) &&
    !smb_parse_address(ipc, &a);
  free(input);
  if(!valid || (password && copy_field(a.password, sizeof(a.password), password, strlen(password)))) {
    free(password);
    return send_json_error_detail(conn, MHD_HTTP_BAD_REQUEST, "invalid SMB server address or credentials", "storage_path_invalid", NULL);
  }
  free(password);
  if(has_active_task()) return send_json_error(conn, MHD_HTTP_CONFLICT, "another task is running");
  smb_lock();
  struct smb2_context *ctx = connect_address(&a);
  share_enum_result_t result = {0};
  int status = ctx ? smb2_share_enum_async(ctx, SMB2_SHARE_INFO_1, share_enum_cb, &result) : -errno;
  struct timespec start, now;
  clock_gettime(CLOCK_MONOTONIC, &start);
  while(ctx && !status && !result.done) {
    struct pollfd pfd = {.fd = smb2_get_fd(ctx), .events = smb2_which_events(ctx)};
    int ready = poll(&pfd, 1, 1000);
    if(ready < 0 && errno == EINTR) continue;
    if(ready < 0) { status = -errno; break; }
    status = smb2_service(ctx, pfd.revents);
    clock_gettime(CLOCK_MONOTONIC, &now);
    if(!result.done && now.tv_sec - start.tv_sec >= SMB_TIMEOUT_SECONDS) status = -ETIMEDOUT;
  }
  if(!status) status = result.status;
  if(!status && !result.reply) status = -EIO;
  strbuf_t json = {0};
  if(!status) {
    strbuf_append(&json, "{\"ok\":true,\"shares\":[");
    const struct smb2_share_info_1 *shares = result.reply->share_info.info_1;
    int first = 1;
    for(uint32_t i = 0; shares && i < result.reply->entries_read; i++) {
      if((shares[i].type & 3) != SMB2_SHARE_TYPE_DISKTREE || !shares[i].netname) continue;
      if(!first) strbuf_append(&json, ",");
      first = 0;
      json_escape(&json, shares[i].netname);
    }
    strbuf_append(&json, "]}");
  }
  char detail[512];
  snprintf(detail, sizeof(detail), "%s", ctx ? smb2_get_error(ctx) : client_error);
  if(status && !detail[0]) snprintf(detail, sizeof(detail), "share enumeration failed (%d)", status);
  SMB_DEBUG("share enumeration server=%s status=%d detail=%s", a.server, status, detail);
  int password_required = !a.password[0] && (status == -EACCES || status == 5);
  const char *code = password_required ? "smb_password_required" :
    smb_error_code(-status, ctx ? smb2_get_nterror(ctx) : client_status, detail, "smb_share_enum_failed");
  if(result.reply) smb2_free_data(ctx, result.reply);
  /* Keep callback state alive until outstanding requests have been canceled. */
  if(ctx) smb2_destroy_context(ctx);
  smb_unlock();
  if(status) return send_json_error_detail(conn, MHD_HTTP_BAD_GATEWAY, "SMB share enumeration failed",
    code, detail);
  return send_buffer(conn, MHD_HTTP_OK, json.data, "application/json");
}

static void set_space(saved_smb_t *saved, unsigned long long block,
                      unsigned long long available, unsigned long long total) {
  saved->available = 1;
  saved->free_bytes = available * block;
  saved->total_bytes = total * block;
}

static void local_space(saved_smb_t *saved) {
  struct stat st;
  struct statvfs vfs;
  const char *path = saved->address.path;
  if(wfm_stat(path, &st) || !S_ISDIR(st.st_mode)) saved->available = 0;
  else if(wfm_statvfs(path, &vfs)) saved->available = -1;
  else set_space(saved, vfs.f_frsize ? vfs.f_frsize : vfs.f_bsize, vfs.f_bavail, vfs.f_blocks);
}

/* Before workers start. NTFS bookmarks share the volume's read-only probe. */
void storage_preload_local_paths(void) {
  pthread_once(&config_once, load_config);
  for(size_t i = 0; i < connection_count; i++) {
    saved_smb_t *saved = &connections[i];
    if(saved->address.path[0] != '/' || usbntfs_path(saved->address.path)) continue;
    local_space(saved);
    saved->checked_at = time(NULL);
  }
}

/* A reachable directory can have unknown capacity (-1). Only 0 means unavailable. */
static void net_space(saved_smb_t *saved) {
  struct statvfs vfs;
  if(net_probe(&saved->address, &vfs)) saved->available = 0;
  else if(!vfs.f_frsize) saved->available = -1;
  else set_space(saved, vfs.f_frsize, vfs.f_bavail, vfs.f_blocks);
}

static void smb_space(saved_smb_t *saved, struct smb2_context *ctx) {
  const smb_address_t *a = &saved->address;
  struct smb2_statvfs vfs;
  if(!ctx) saved->available = 0;
  else if(smb2_statvfs(ctx, a->relative, &vfs)) {
    saved->available = -1;
    SMB_DEBUG("capacity query failed server=%s share=%s path=%s ntstatus=0x%08x detail=%s",
              a->server, a->share, a->relative, (unsigned int)smb2_get_nterror(ctx), smb2_get_error(ctx));
  } else set_space(saved, vfs.f_frsize ? vfs.f_frsize : vfs.f_bsize, vfs.f_bavail, vfs.f_blocks);
}

/* Caller holds config_mutex. A NULL entry removes the row. */
static int save_connection(size_t index, const saved_smb_t *saved, size_t before) {
  size_t old_count = connection_count;
  saved_smb_t old = connections[index];
  if(!saved) {
    move_connection(index, --connection_count);
  } else {
    connections[index] = *saved;
    if(index == old_count) {
      connection_count++;
      move_connection(index, before);
    }
  }

  if(!save_config(PATHS_FILE, 0)) {
    if(!saved) memset(connections + connection_count, 0, sizeof(*connections));
    return 0;
  }

  if(!saved) move_connection(connection_count, index);
  else if(index == old_count) move_connection(before, index);
  connections[index] = old;
  connection_count = old_count;
  return -1;
}

/* Never replace a configuration we could only partially read. */
static enum MHD_Result config_read_error(struct MHD_Connection *conn) {
  return send_json_error_detail(conn, MHD_HTTP_INTERNAL_SERVER_ERROR, "could not read storage configuration",
                                "storage_config_read_failed", strerror(config_error));
}

static enum MHD_Result storage_result(struct MHD_Connection *conn, int result) {
  if(result) return send_json_error_detail(conn, MHD_HTTP_INTERNAL_SERVER_ERROR,
    "could not save storage configuration", "storage_config_save_failed", strerror(errno));
  return send_buffer(conn, MHD_HTTP_OK, strdup("{\"ok\":true}"), "application/json");
}

enum MHD_Result api_smb_add(struct MHD_Connection *conn, const char *body, size_t size, int connecting) {
  char *input = body_form_value(body, size, "address");
  trim_whitespace(input);
  if(connecting) input = fs_path_value(input);
  char *password = body_form_value(body, size, "password");
  smb_address_t a = {0};
  int local = !connecting && input && input[0] == '/';
  int invalid, duplicate = 0;
  if(!input) { errno = EINVAL; invalid = 1; }
  else if(local) {
    if(usbntfs_path(input)) {
      struct stat st;
      invalid = strlen(input)>=sizeof(a.path) || usbntfs_stat(input,&st);
      if(!invalid)snprintf(a.path,sizeof(a.path),"%s",input);
    } else invalid = !realpath(input, a.path);
    if(!invalid && strpbrk(a.path, "\r\n\t")) { errno = EINVAL; invalid = 1; }
  } else invalid = net_path(input)?net_parse_address(input,&a):smb_parse_address(input, &a);
  if(invalid) {
    int error = errno;
    free(input); free(password);
    return send_json_error_detail(conn, MHD_HTTP_BAD_REQUEST, strerror(error), path_error_code(error), strerror(error));
  }
  free(input);
  if(local) trim_local_path(a.path);
  pthread_once(&config_once, load_config);
  if(connecting) {
    pthread_mutex_lock(&config_mutex);
    size_t index = connection_index(a.path);
    int found = index < connection_count;
    if(found) {
      strcpy(a.user, connections[index].address.user);
      strcpy(a.domain, connections[index].address.domain);
    }
    pthread_mutex_unlock(&config_mutex);
    if(!found) { free(password); return send_json_error_detail(conn, MHD_HTTP_NOT_FOUND, "Remote connection not found", "smb_connection_not_found", NULL); }
  }
  if(!local && password && copy_field(a.password, sizeof(a.password), password, strlen(password))) {
    free(password); return send_json_error_detail(conn, MHD_HTTP_BAD_REQUEST, "invalid remote password", "smb_password_invalid", NULL);
  }
  free(password);
  if(has_active_task()) return send_json_error(conn, MHD_HTTP_CONFLICT, "another task is running");
  if(config_error && !connecting) return config_read_error(conn);
  saved_smb_t added = {.address = a, .authenticated = 1, .checked_at = time(NULL)};
  if(local) {
    wfm_dir_t *dir = wfm_opendir(a.path);
    if(!dir) {
      int error = errno;
      return send_json_error_detail(conn, MHD_HTTP_BAD_REQUEST, strerror(error), path_error_code(error), strerror(error));
    }
    wfm_closedir(dir);
    duplicate = builtin_local_path(a.path);
    if(!duplicate) local_space(&added);
  } else if(net_path(a.path)) {
    net_space(&added);
    if(!added.available) {
      int error = errno;
      return send_json_error_detail(conn, MHD_HTTP_BAD_GATEWAY, "Remote connection failed",
                                    net_error_code(error), net_error_detail());
    }
  } else {
    smb_lock();
    struct smb2_context *ctx = connect_address(&a);
    struct smb2dir *dir = ctx ? smb2_opendir(ctx, a.relative) : NULL;
    if(!dir) {
      /* Tree Connect can deny a share after a successful login. Keep the saved password. */
      int password_required = !ctx && !a.password[0] && errno == EACCES;
      int error = ctx ? nterror_to_errno(smb2_get_nterror(ctx)) : errno;
      char detail[512];
      snprintf(detail, sizeof(detail), "%s", ctx ? smb2_get_error(ctx) : client_error);
      const char *code = password_required ? "smb_password_required" :
        smb_error_code(error, ctx ? smb2_get_nterror(ctx) : client_status, detail, "smb_connect_failed");
      if(ctx) SMB_DEBUG("opendir failed server=%s share=%s path=%s ntstatus=0x%08x detail=%s",
                        a.server, a.share, a.relative, (unsigned int)smb2_get_nterror(ctx), detail);
      if(ctx) smb2_destroy_context(ctx);
      smb_unlock();
      return send_json_error_detail(conn, MHD_HTTP_BAD_GATEWAY, "SMB connection failed",
                                    code, detail);
    }
    smb2_closedir(ctx, dir);
    smb_space(&added, ctx);
    smb2_destroy_context(ctx);
    smb_unlock();
  }
  char *replace = connecting ? NULL : fs_path_value(body_form_value(body, size, "replace"));
  pthread_mutex_lock(&config_mutex);
  size_t target = connection_index(a.path);
  /* The row editor sends an empty original path for a new row (insert only). */
  int editing = replace && *replace;
  size_t index = editing ? connection_index(replace) : target;
  if(replace) {
    free(replace);
    if(editing && index == connection_count) {
      pthread_mutex_unlock(&config_mutex);
      return send_json_error_detail(conn, MHD_HTTP_CONFLICT, "Path changed", "smb_connection_changed", NULL);
    }
    if(duplicate || (target < connection_count && (!editing || target != index))) {
      pthread_mutex_unlock(&config_mutex);
      return send_json_error_detail(conn, MHD_HTTP_CONFLICT, "Path already saved", "storage_path_exists", NULL);
    }
  } else if(duplicate) {
    pthread_mutex_unlock(&config_mutex);
    goto respond;
  } else duplicate = !connecting && index < connection_count;
  if(connecting && (index == connection_count ||
      strcmp(connections[index].address.user, a.user) || strcmp(connections[index].address.domain, a.domain))) {
    pthread_mutex_unlock(&config_mutex);
    return send_json_error_detail(conn, MHD_HTTP_CONFLICT, "Remote connection changed; try again", "smb_connection_changed", NULL);
  }
  if(index == connection_count && connection_count == SMB_CONNECTION_MAX) {
    pthread_mutex_unlock(&config_mutex);
    return send_json_error_detail(conn, MHD_HTTP_BAD_REQUEST, "too many saved paths", "storage_limit_reached", NULL);
  }
  int result = 0;
  if(connecting) connections[index] = added;
  else {
    char *before = index == connection_count ? fs_path_value(body_form_value(body, size, "before")) : NULL;
    size_t position = before ? connection_index(before) : connection_count;
    if(before && position == connection_count) {
      free(before);
      pthread_mutex_unlock(&config_mutex);
      return send_json_error_detail(conn, MHD_HTTP_CONFLICT, "Path list changed", "storage_order_changed", NULL);
    }
    free(before);
    result = save_connection(index, &added, position);
  }
  pthread_mutex_unlock(&config_mutex);
  if(result) return storage_result(conn, result);
respond: {
  strbuf_t json = {0};
  strbuf_append(&json, "{\"ok\":true,\"path\":");
  json_escape(&json, a.path);
  strbuf_append(&json, ",\"user\":"); json_escape(&json, a.user);
  strbuf_append(&json, ",\"domain\":"); json_escape(&json, a.domain);
  strbuf_append(&json, duplicate ? ",\"duplicate\":true}" : "}");
  return send_buffer(conn, MHD_HTTP_OK, json.data, "application/json");
}
}

enum MHD_Result api_storage_order(struct MHD_Connection *conn, const char *body, size_t size) {
  pthread_once(&config_once, load_config);
  if(config_error) return config_read_error(conn);
  char *first = fs_path_value(body_form_value(body, size, "first"));
  char *second = fs_path_value(body_form_value(body, size, "second"));
  pthread_mutex_lock(&config_mutex);
  size_t i = first ? connection_index(first) : connection_count;
  size_t j = second ? connection_index(second) : connection_count;
  free(first);
  free(second);
  /* Check the pair by path, since another client may have reordered it. */
  if(j >= connection_count || j != i + 1) {
    pthread_mutex_unlock(&config_mutex);
    return send_json_error_detail(conn, MHD_HTTP_CONFLICT, "Path list changed", "storage_order_changed", NULL);
  }
  move_connection(j, i);
  int result = save_config(PATHS_FILE, 0);
  if(result) move_connection(i, j);
  pthread_mutex_unlock(&config_mutex);
  return storage_result(conn, result);
}

enum MHD_Result api_smb_remove(struct MHD_Connection *conn, const char *body, size_t size) {
  char *path = fs_path_value(body_form_value(body, size, "path"));
  trim_whitespace(path);
  smb_address_t address;
  int invalid = !path || strlen(path) >= PATH_MAX || parse_saved_address(path, &address);
  free(path);
  if(invalid) return send_json_error(conn, MHD_HTTP_BAD_REQUEST, "invalid saved path");
  if(has_active_task()) return send_json_error(conn, MHD_HTTP_CONFLICT, "another task is running");
  pthread_once(&config_once, load_config);
  if(config_error) return config_read_error(conn);
  pthread_mutex_lock(&config_mutex);
  size_t index = connection_index(address.path);
  int result = index < connection_count ? save_connection(index, NULL, index) : 0;
  pthread_mutex_unlock(&config_mutex);
  return storage_result(conn, result);
}

static void refresh_saved_space(saved_smb_t *saved) {
  if(saved->address.path[0] == '/') {
    local_space(saved);
  } else if(net_path(saved->address.path)) {
    net_space(saved);
  } else {
    smb_lock();
    struct smb2_context *ctx = connect_address(&saved->address);
    smb_space(saved, ctx);
    if(ctx) smb2_destroy_context(ctx);
    smb_unlock();
  }
  pthread_mutex_lock(&config_mutex);
  size_t i = connection_index(saved->address.path);
  if(i < connection_count &&
     !strcmp(saved->address.user, connections[i].address.user) &&
     !strcmp(saved->address.domain, connections[i].address.domain) &&
     !strcmp(saved->address.password, connections[i].address.password)) {
    connections[i].available = saved->available;
    connections[i].checked_at = time(NULL);
    connections[i].free_bytes = saved->free_bytes;
    connections[i].total_bytes = saved->total_bytes;
  }
  pthread_mutex_unlock(&config_mutex);
}

static void *refresh_spaces(void *current) {
  pthread_mutex_lock(&config_mutex);
  size_t count = connection_count;
  saved_smb_t *snapshot = malloc(count * sizeof(*snapshot));
  if(snapshot) memcpy(snapshot, connections, count * sizeof(*snapshot));
  pthread_mutex_unlock(&config_mutex);
  for(size_t i = 0; snapshot && i < count; i++) {
    saved_smb_t *saved = &snapshot[i];
    if(usbntfs_path(saved->address.path)) continue;
    if(remote_path(saved->address.path) &&
       (strcmp(saved->address.path, current) || !can_probe_remote(saved))) continue;
    if(time(NULL) - saved->checked_at >= 30 && !has_active_task()) refresh_saved_space(saved);
  }
  free(snapshot);
  free(current);
  pthread_mutex_lock(&config_mutex);
  refreshing_spaces = 0;
  pthread_mutex_unlock(&config_mutex);
  return NULL;
}

void smb_append_spaces(strbuf_t *json, const char *current, int *first, int refresh) {
  pthread_once(&config_once, load_config);
  pthread_mutex_lock(&config_mutex);
  size_t current_index = current_space_index(current);
  if(refresh && current_index < connection_count && remote_path(connections[current_index].address.path) &&
     can_probe_remote(&connections[current_index])) {
    saved_smb_t saved = connections[current_index];
    pthread_mutex_unlock(&config_mutex);
    if(!has_active_task()) refresh_saved_space(&saved);
    pthread_mutex_lock(&config_mutex);
    current_index = current_space_index(current);
  }
  int stale = 0;
  if(!refresh) {
    for(size_t i = 0; i < connection_count; i++) {
      if(connections[i].address.path[0] == '/' && !usbntfs_path(connections[i].address.path) &&
         time(NULL) - connections[i].checked_at >= 30) stale = 1;
    }
    if(current_index < connection_count && !usbntfs_path(connections[current_index].address.path) &&
       time(NULL) - connections[current_index].checked_at >= 30) stale = 1;
  }
  /* Offline servers must not delay returning the shared disk list. */
  if(stale && !refreshing_spaces) {
    pthread_t thread;
    char *path = strdup(current_index < connection_count ? connections[current_index].address.path : "");
    if(path) {
      refreshing_spaces = 1;
      if(pthread_create(&thread, NULL, refresh_spaces, path)) { refreshing_spaces = 0; free(path); }
      else pthread_detach(thread);
    }
  }
  for(size_t i = 0; i < connection_count; i++) {
    saved_smb_t *saved = &connections[i];
    int available = usbntfs_path(saved->address.path) ? usbntfs_present(saved->address.path) : saved->available;
    if(!*first) strbuf_append(json, ",");
    *first = 0;
    strbuf_append(json, "{\"custom\":true,\"label\":");
    json_escape(json, saved->address.path);
    strbuf_append(json, ",\"path\":");
    json_escape(json, saved->address.path);
    strbuf_append(json, ",\"user\":"); json_escape(json, saved->address.user);
    strbuf_append(json, ",\"domain\":"); json_escape(json, saved->address.domain);
    strbuf_printf(json, ",\"free\":%llu,\"total\":%llu,\"available\":%s,\"current\":%s}",
      saved->free_bytes, saved->total_bytes, available < 0 ? "null" : available ? "true" : "false",
      i == current_index ? "true" : "false");
  }
  pthread_mutex_unlock(&config_mutex);
}
