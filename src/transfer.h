#pragma once

#include <stddef.h>
#include <stdint.h>
#include <sys/types.h>
#include <time.h>

struct file_task;

#define TRANSFER_SOCKET_BUFFER_SIZE (512 * 1024)
#define TRANSFER_LARGE_FILE_THRESHOLD (256ULL * 1024 * 1024)
#define TRANSFER_BUFFER_ALIGNMENT 4096
#define TRANSFER_READ_BUFFER_SIZE (8 * 1024 * 1024)
#define TRANSFER_HTTP_BUFFER_SIZE (2 * 1024 * 1024)

/* All size-based transfer optimizations use this one policy. */
static inline int transfer_use_pipeline(uint64_t size) {
  return size >= TRANSFER_LARGE_FILE_THRESHOLD;
}

typedef struct transfer_reader transfer_reader_t;
/* Use the full file size for the pipeline threshold, even for a short range. */
transfer_reader_t *transfer_reader_start(int fd, uint64_t start, uint64_t size,
                                         uint64_t file_size, struct file_task *task);
/* HTTP copies prefetch data into MHD's buffer; native files read there directly. */
transfer_reader_t *transfer_http_reader_start(int fd, uint64_t start, uint64_t size,
                                              uint64_t file_size, struct file_task *task);
ssize_t transfer_reader_peek(transfer_reader_t *reader, const char **data);
void transfer_reader_advance(transfer_reader_t *reader, size_t size);
ssize_t transfer_read_at(transfer_reader_t *reader, int fd, void *data,
                         size_t size, uint64_t offset);
void transfer_reader_close(transfer_reader_t *reader);

/* One per open output. Keep the temporary path valid until the last write. */
typedef struct {
  const char *temp;
#ifdef __SCE__
  struct timespec last;
  enum { USB_UNCHECKED, USB_EXFAT, USB_SKIP } usb;
#endif
} transfer_output_t;

/* Prepare an empty temporary output. Returns 1 if preallocated, 0 for normal
 * writes, or -1 if the file could not be prepared safely. */
int transfer_prepare_output(int fd, uint64_t size, transfer_output_t *output);
/* A nonempty part path identifies one resumable local destination. */
int transfer_partial_path(char *part, const char *target, const char *source,
                          unsigned long long size, unsigned long long modified);
uint64_t transfer_partial_size(const char *part, uint64_t size);
int transfer_restart_partial(const char *part, uint64_t size);
int transfer_open_partial(const char *part, uint64_t size, uint64_t offset,
                          const char *sample, int source, struct file_task *task);
int transfer_checkpoint(int fd, uint64_t written, uint64_t size);
/* Text saves pass NULL for output and written. */
int transfer_write_all(struct file_task *task, int fd, const char *target,
                       transfer_output_t *output, const void *data, size_t size,
                       unsigned long long *written);
void transfer_socket_option(int fd, int level, int option, int value,
                           const char *label, const char *name);
#if WFM_DEBUG
#define TRANSFER_SOCKET_OPTION(fd, level, option, value, label) \
  transfer_socket_option(fd, level, option, value, label, #option)
#else
#define TRANSFER_SOCKET_OPTION(fd, level, option, value, label) \
  transfer_socket_option(fd, level, option, value, NULL, NULL)
#endif
