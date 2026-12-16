#include "transfer.h"
#include "filemgr_internal.h"
#include "ntfs.h"
#include "path_util.h"
#include "remote.h"
#include "settings.h"
#include "vfs.h"

#include <errno.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/socket.h>
#ifdef __SCE__
#include <sys/mount.h>
#endif

#define TRANSFER_READ_SLOTS 3
#define MIN_PART_SIZE 4096
#define SAMPLE_BLOCK (64 * 1024)
#define SAMPLE_TAIL (8 * 1024 * 1024)

struct transfer_reader {
  int fd, stop, done, error, started;
  struct file_task *task;
  uint64_t start, size, position;
  struct { char *data; size_t size; int ready; } slots[TRANSFER_READ_SLOTS];
  size_t used;
  int head, tail, slot_count;
  pthread_t thread;
  pthread_mutex_t lock;
  pthread_cond_t changed;
};

static ssize_t
read_at(int fd, void *data, size_t size, uint64_t offset) {
  ssize_t n;
  do { n = pread(fd, data, size, (off_t)offset); } while(n < 0 && errno == EINTR);
  return n;
}

int transfer_partial_path(char *part, const char *target, const char *source,
                          unsigned long long size, unsigned long long modified) {
  *part = 0;
  if(!modified || !transfer_use_pipeline(size) || !resume_enabled() || remote_path(target))
    return 0;
  char parent[PATH_MAX], name[96], origin[20] = "";
  const char *base = path_basename(target);
  if(source) snprintf(origin, sizeof(origin), "c%016llx-", hash_bytes(source, strlen(source)));
  snprintf(name, sizeof(name), ".wfm-%s%016llx-%llx-%llx.part", origin,
           hash_bytes(base, strlen(base)), size, modified);
  if(path_dirname(target, parent, sizeof(parent)) || path_join(part, PATH_MAX, parent, name)) {
    *part = 0;
    return 0;
  }
  return 1;
}

static int valid_partial(const struct stat *st, uint64_t size) {
  return S_ISREG(st->st_mode) && st->st_nlink <= 1 &&
         st->st_size >= MIN_PART_SIZE && (uint64_t)st->st_size < size;
}

uint64_t transfer_partial_size(const char *part, uint64_t size) {
  struct stat st;
  return *part && !lstat(part, &st) && valid_partial(&st, size) ? (uint64_t)st.st_size : 0;
}

int transfer_restart_partial(const char *part, uint64_t size) {
  if(transfer_partial_size(part, size) && unlink(part)) return -1;
  return open(part, O_WRONLY | O_CREAT | O_EXCL, 0600);
}

static int read_sample(int fd, char *data, size_t size, uint64_t offset) {
  while(size) {
    /* A small FTP/WebDAV probe must not trigger a full read-ahead window. */
    ssize_t n = net_fd(fd) ? net_pread(fd, data, size, offset, 0) : read_at(fd, data, size, offset);
    if(n <= 0) { if(!n) errno = EIO; return -1; }
    data += n;
    offset += n;
    size -= n;
  }
  return 0;
}

/* Keep these non-overlapping ranges in sync with uploadSample() in main.js. */
static int sample_prefix(int fd, uint64_t length, char *data, size_t size, char digest[17]) {
  if(length == size) {
    if(read_sample(fd, data, size, 0)) return -1;
  } else {
    uint64_t tail = length - SAMPLE_TAIL;
    uint64_t middle = (length - SAMPLE_BLOCK) / 2;
    if(middle > tail - SAMPLE_BLOCK) middle = tail - SAMPLE_BLOCK;
    if(read_sample(fd, data, SAMPLE_BLOCK, 0) ||
       read_sample(fd, data + SAMPLE_BLOCK, SAMPLE_BLOCK, middle) ||
       read_sample(fd, data + 2 * SAMPLE_BLOCK, SAMPLE_TAIL, tail)) return -1;
  }
  snprintf(digest, 17, "%016llx", hash_bytes(data, size));
  return 0;
}

/* Previously written bytes count towards progress but not current write speed. */
static void credit_prefix(file_task_t *task, uint64_t offset) {
  pthread_mutex_lock(&g_tasks_lock);
  task->done += offset;
  task->speed_sample_done += offset;
  task->eta_sample_count = task->eta_sample_next = 0;
  pthread_mutex_unlock(&g_tasks_lock);
}

int transfer_open_partial(const char *part, uint64_t size, uint64_t offset,
                          const char *sample, int source, file_task_t *task) {
  if(!offset) return open(part, O_WRONLY | O_CREAT | O_EXCL, 0600);
  /* A short prefix can be sampled entirely from zero without ever testing REST.
     Probe the real offset first so ESPIPE restarts without reading the part. */
  if(source >= 0 && net_fd(source)) {
    char byte;
    if(read_sample(source, &byte, 1, offset)) return -1;
  }
  int fd = open(part, O_RDWR | O_NOFOLLOW);
  if(fd < 0) return -1;
  struct stat st;
  if(fstat(fd, &st)) goto fail;
  if(!valid_partial(&st, size) || (uint64_t)st.st_size != offset) goto mismatch;
  if(source < 0 && (!sample || strlen(sample) != 16)) goto mismatch;
  size_t size_to_check = SAMPLE_TAIL + 2 * SAMPLE_BLOCK;
  if(offset < size_to_check) size_to_check = (size_t)offset;
  char *data = malloc(size_to_check);
  if(!data) goto fail;
  char local[17], original[17];
  int error = (source >= 0 && sample_prefix(source, offset, data, size_to_check, original)) ||
              task_cancel_requested(task) || sample_prefix(fd, offset, data, size_to_check, local);
  free(data);
  if(error || task_cancel_requested(task)) goto fail;
  if(strcmp(source >= 0 ? original : sample, local)) goto mismatch;
  if(lseek(fd, (off_t)offset, SEEK_SET) < 0) goto fail;
  credit_prefix(task, offset);
  return fd;
mismatch:
  errno = EINVAL;
fail: {
    int error = errno;
    close(fd);
    errno = error;
    return -1;
  }
}

int transfer_checkpoint(int fd, uint64_t written, uint64_t size) {
  if(written < MIN_PART_SIZE || written >= size) return 0;
  off_t length = (off_t)written;
  return !(usbntfs_fd(fd) ? usbntfs_shrink(fd, length) : ftruncate(fd, length)) && !fsync(fd);
}

static void *
transfer_reader_worker(void *arg) {
  transfer_reader_t *p = arg;
  uint64_t read_size = 0;
  pthread_mutex_lock(&p->lock);
  while(read_size < p->size && !p->stop) {
    while(p->slots[p->tail].ready && !p->stop)
      pthread_cond_wait(&p->changed, &p->lock);
    if(p->stop) break;
    if(p->task && task_cancel_requested(p->task)) { p->error = ECANCELED; break; }
    size_t want = p->size - read_size < TRANSFER_READ_BUFFER_SIZE ?
      (size_t)(p->size - read_size) : TRANSFER_READ_BUFFER_SIZE;
    int slot = p->tail;
    pthread_mutex_unlock(&p->lock);
    ssize_t n = read_at(p->fd, p->slots[slot].data, want, p->start + read_size);
    int error = n < 0 ? errno : EIO;
    pthread_mutex_lock(&p->lock);
    if(n <= 0) { p->error = error; break; }
    read_size += (size_t)n;
    p->slots[slot].size = (size_t)n;
    p->slots[slot].ready = 1;
    p->tail = (slot + 1) % p->slot_count;
    pthread_cond_broadcast(&p->changed);
  }
  p->done = 1;
  pthread_cond_broadcast(&p->changed);
  pthread_mutex_unlock(&p->lock);
  return NULL;
}

static void
transfer_reader_stop(transfer_reader_t *p) {
  if(!p->started) return;
  pthread_mutex_lock(&p->lock);
  p->stop = 1;
  pthread_cond_broadcast(&p->changed);
  pthread_mutex_unlock(&p->lock);
  pthread_join(p->thread, NULL);
  p->started = 0;
}

void
transfer_reader_close(transfer_reader_t *p) {
  if(!p) return;
  int error = errno;
  transfer_reader_stop(p);
  for(int i = 0; i < TRANSFER_READ_SLOTS; i++) free(p->slots[i].data);
  pthread_cond_destroy(&p->changed);
  pthread_mutex_destroy(&p->lock);
  free(p);
  errno = error;
}

static transfer_reader_t *
transfer_reader_create(int fd, uint64_t start, uint64_t size, file_task_t *task) {
  transfer_reader_t *p = calloc(1, sizeof(*p));
  if(!p) return NULL;
  p->fd = fd; p->task = task; p->start = start; p->size = size; p->position = start;
  p->slot_count = size / TRANSFER_READ_BUFFER_SIZE >= TRANSFER_READ_SLOTS ? TRANSFER_READ_SLOTS :
    (int)(size / TRANSFER_READ_BUFFER_SIZE + (size % TRANSFER_READ_BUFFER_SIZE != 0));
  if(pthread_mutex_init(&p->lock, NULL)) { free(p); return NULL; }
  if(pthread_cond_init(&p->changed, NULL)) {
    pthread_mutex_destroy(&p->lock); free(p); return NULL;
  }
  for(int i = 0; i < p->slot_count; i++) {
    if(posix_memalign((void **)&p->slots[i].data, TRANSFER_BUFFER_ALIGNMENT, TRANSFER_READ_BUFFER_SIZE)) {
      transfer_reader_close(p); return NULL;
    }
  }
  if(pthread_create(&p->thread, NULL, transfer_reader_worker, p)) {
    transfer_reader_close(p); return NULL;
  }
  p->started = 1;
#if WFM_DEBUG
  fprintf(stderr, "Transfer prefetch fd=%d size=%llu buffers=%d x %d bytes\n",
          fd, (unsigned long long)size, p->slot_count, TRANSFER_READ_BUFFER_SIZE);
#endif
  return p;
}

transfer_reader_t *
transfer_reader_start(int fd, uint64_t start, uint64_t size, file_task_t *task) {
  return transfer_use_pipeline(start + size) && size > TRANSFER_READ_BUFFER_SIZE ?
    transfer_reader_create(fd, start, size, task) : NULL;
}

transfer_reader_t *
transfer_http_reader_start(int fd, uint64_t start, uint64_t size, uint64_t file_size, file_task_t *task) {
  if(!wfm_fd_remote(fd)) return NULL;
  wfm_set_transfer_size(fd, file_size);
  /* A single buffer cannot overlap reads; avoid a worker for header probes. */
  return transfer_use_pipeline(file_size) && size > TRANSFER_READ_BUFFER_SIZE ?
    transfer_reader_create(fd, start, size, task) : NULL;
}

ssize_t
transfer_reader_peek(transfer_reader_t *p, const char **data) {
  pthread_mutex_lock(&p->lock);
  while(!p->slots[p->head].ready && !p->done)
    pthread_cond_wait(&p->changed, &p->lock);
  ssize_t n = 0;
  if(p->task && task_cancel_requested(p->task)) { errno = ECANCELED; n = -1; }
  else if(p->slots[p->head].ready) {
    *data = p->slots[p->head].data + p->used;
    n = (ssize_t)(p->slots[p->head].size - p->used);
  } else if(p->error) { errno = p->error; n = -1; }
  pthread_mutex_unlock(&p->lock);
  return n;
}

void
transfer_reader_advance(transfer_reader_t *p, size_t size) {
  pthread_mutex_lock(&p->lock);
  p->used += size; p->position += size;
  if(p->used == p->slots[p->head].size) {
    p->slots[p->head].ready = 0;
    p->head = (p->head + 1) % p->slot_count;
    p->used = 0;
    pthread_cond_broadcast(&p->changed);
  }
  pthread_mutex_unlock(&p->lock);
}

ssize_t
transfer_read_at(transfer_reader_t *p, int fd, void *data, size_t size, uint64_t offset) {
  if(!size) return 0;
  /* A callback can seek/retry. Discard prefetch before using its new position. */
  if(p && p->started && offset != p->position) transfer_reader_stop(p);
  if(!p || !p->started) return read_at(fd, data, size, offset);
  const char *buffer;
  ssize_t n = transfer_reader_peek(p, &buffer);
  if(n <= 0) return n;
  if((size_t)n > size) n = (ssize_t)size;
  memcpy(data, buffer, (size_t)n);
  transfer_reader_advance(p, (size_t)n);
  return n;
}

#ifdef __SCE__
#define BFS_ALIGNMENT (64 * 1024)

int sceFsBfsExtendFile(int fd, off_t length);

static int
is_internal_bfs(const struct statfs *fs) {
  if(!strcmp(fs->f_fstypename, "nullfs"))
    return !strcmp(fs->f_mntonname, "/data") && !strcmp(fs->f_mntfromname, "/user/data");
  return !strcmp(fs->f_fstypename, "bfs") && !strcmp(fs->f_mntonname, "/user") &&
    !strcmp(fs->f_mntfromname, "ssd0.user");
}

static int
usb_write_policy(const struct statfs *fs) {
  return !strcmp(fs->f_fstypename, "exfatfs") && is_ps5_usb_mount(fs->f_mntonname)
    ? USB_EXFAT : USB_SKIP;
}

/* Booskazed's PR #52 workaround for progressive exFAT write slowdowns.
 * Open a second handle at most once a second, without disturbing the writer. */
static void
reopen_usb_temp(int fd, transfer_output_t *state) {
  if(state->usb == USB_SKIP) return;
  if(!state->last.tv_sec && !state->last.tv_nsec) {
    if(strncmp(state->temp, "/mnt/usb", 8) || wfm_fd_remote(fd) ||
       clock_gettime(CLOCK_MONOTONIC, &state->last))
      state->usb = USB_SKIP;
    return;
  }
  struct timespec now;
  if(clock_gettime(CLOCK_MONOTONIC, &now) ||
     timespec_delta_ns(&now, &state->last) < 1000000000LL) return;
  state->last = now;
  int saved_errno = errno;
  /* Resumed and small files can bypass preallocation. Probe them only once. */
  if(state->usb == USB_UNCHECKED) {
    struct statfs fs;
    state->usb = fstatfs(fd, &fs) ? USB_SKIP : usb_write_policy(&fs);
  }
  if(state->usb == USB_EXFAT) {
    int probe = open(state->temp, O_RDONLY | O_NOFOLLOW);
    if(probe >= 0) close(probe);
  }
  errno = saved_errno;
}
#endif

int
transfer_prepare_output(int fd, uint64_t size, transfer_output_t *output) {
  wfm_set_transfer_size(fd, size);
  if(!transfer_use_pipeline(size) || size > INT64_MAX) return 0;
  if(usbntfs_fd(fd)) return usbntfs_preallocate(fd, size);
#ifdef __SCE__
  if(wfm_fd_remote(fd)) return 0;
  int saved_errno = errno;
  struct statfs fs;
  if(fstatfs(fd, &fs)) {
    errno = saved_errno;
    return 0;
  }
  int bfs = is_internal_bfs(&fs);
  output->usb = usb_write_policy(&fs);
  if(!bfs && output->usb != USB_EXFAT) return 0;

  off_t length = (off_t)size;
  int status;
  if(bfs) {
    length -= length % BFS_ALIGNMENT;
    status = sceFsBfsExtendFile(fd, length);
    /* A rounded-down reservation must never look like a resumable prefix. */
    if(!status && length != (off_t)size && resume_enabled()) {
      struct stat st;
      if(fstat(fd, &st)) return -1;
      if(st.st_size == length) status = ftruncate(fd, (off_t)size);
    }
  } else {
    do { status = ftruncate(fd, length); } while(status && errno == EINTR);
  }
#if WFM_DEBUG
  fprintf(stderr, "%s preallocate fd=%d bytes=%lld result=0x%08x\n",
          bfs ? "BFS" : "exFAT", fd, (long long)length, (unsigned int)status);
#endif
  if(status && ftruncate(fd, 0)) return -1;
  if(bfs && lseek(fd, 0, SEEK_SET) < 0) return -1;
  errno = saved_errno;
  return !status;
#else
  return 0;
#endif
}

int transfer_write_all(file_task_t *task, int fd, const char *target,
                       transfer_output_t *output, const void *data, size_t size,
                       unsigned long long *written) {
  const char *bytes = data;
  size_t offset = 0;
  while(offset < size) {
    if(task && task_cancel_requested(task)) { errno = ECANCELED; return -1; }
    ssize_t n = write(fd, bytes + offset, size - offset);
    if(n < 0 && errno == EINTR) continue;
    if(n <= 0) { if(!n) errno = EIO; return -1; }
    offset += (size_t)n;
    if(written) *written += (unsigned long long)n;
#ifdef __SCE__
    if(output) reopen_usb_temp(fd, output);
#endif
    if(task) task_update(task, TASK_RUNNING, target, (unsigned long long)n, NULL);
  }
  return 0;
}

void transfer_socket_option(int fd, int level, int option, int value,
                           const char *label, const char *name) {
  int saved_errno = errno;
  if(setsockopt(fd, level, option, &value, sizeof(value)) < 0) {
#if WFM_DEBUG
    fprintf(stderr, "%s fd=%d %s requested=%d failed: %s\n", label, fd, name, value, strerror(errno));
#else
    (void)label; (void)name;
#endif
  }
#if WFM_DEBUG
  if(level == SOL_SOCKET && (option == SO_RCVBUF || option == SO_SNDBUF)) {
    socklen_t size = sizeof(value);
    if(!getsockopt(fd, level, option, &value, &size))
      fprintf(stderr, "%s fd=%d %s actual=%d bytes\n", label, fd, name, value);
    else fprintf(stderr, "%s fd=%d get %s failed: %s\n", label, fd, name, strerror(errno));
  }
#endif
  errno = saved_errno;
}
