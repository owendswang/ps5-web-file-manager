#include "pkg_info.h"

#include <errno.h>
#include <jansson.h>
#include <fcntl.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <unistd.h>

#include "filemgr_internal.h"
#include "json_util.h"
#include "path_util.h"
#include "websrv.h"
#include "vfs.h"

#define PKG_CNT_MAGIC 0x7f434e54u
#define PKG_FIH_MAGIC 0x7f464948u
#define PKG_LIH_MAGIC 0x7f4c4948u
#define PKG_HEADER_SIZE 0xa0
#define PKG_ENTRY_SIZE 0x20
#define PKG_ENTRY_PARAM_SFO 0x1000u
#define PKG_ENTRY_ICON0_PNG 0x1200u
#define PKG_ENTRY_ICON0_LOCALIZED_LAST 0x121fu
#define PKG_ENTRY_PARAM_JSON 0x2000u
#define PKG_ENTRY_FLAG_ENCRYPTED 0x80000000u
#define PKG_ENTRY_MAX 65536u
#define PKG_PARAM_MAX (4u * 1024u * 1024u)
#define PKG_ICON_MAX (32u * 1024u * 1024u)
#define SFO_MAGIC 0x46535000u
#define SFO_ENTRY_SIZE 0x10
#define SFO_ENTRY_MAX 256u

typedef enum pkg_param_type {
  PKG_PARAM_SFO,
  PKG_PARAM_JSON,
} pkg_param_type_t;

typedef struct pkg_source {
  int fd;
  int borrowed;
  uint64_t size;
  uint32_t content_type;
  uint32_t content_flags;
  char content_id[37];
  uint64_t param_offset;
  uint32_t param_size;
  pkg_param_type_t param_type;
  int platform;
  uint64_t icon_offset;
  uint32_t icon_size;
} pkg_source_t;

static uint16_t
read_le16(const unsigned char *p) {
  return (uint16_t)p[0] | (uint16_t)p[1] << 8;
}

static uint32_t
read_le32(const unsigned char *p) {
  return (uint32_t)p[0] | (uint32_t)p[1] << 8 |
         (uint32_t)p[2] << 16 | (uint32_t)p[3] << 24;
}

static uint64_t
read_le64(const unsigned char *p) {
  return (uint64_t)read_le32(p) | (uint64_t)read_le32(p + 4) << 32;
}

static uint32_t
read_be32(const unsigned char *p) {
  return (uint32_t)p[0] << 24 | (uint32_t)p[1] << 16 |
         (uint32_t)p[2] << 8 | (uint32_t)p[3];
}

static int
range_valid(uint64_t offset, uint64_t size, uint64_t file_size) {
  return offset <= file_size && size <= file_size - offset;
}

static int
read_at(int fd, void *buffer, size_t size, uint64_t offset) {
  unsigned char *p = buffer;
  size_t done = 0;

  while(done < size) {
    ssize_t n = pread(fd, p + done, size - done, (off_t)(offset + done));
    if(n <= 0) {
      if(n < 0 && errno == EINTR) continue;
      return -1;
    }
    done += (size_t)n;
  }
  return 0;
}

static int
png_signature_valid(const unsigned char *data, size_t size) {
  static const unsigned char signature[] = "\x89PNG\r\n\x1a\n";

  return size >= sizeof(signature) - 1 &&
         !memcmp(data, signature, sizeof(signature) - 1);
}

static int
pkg_icon_is_png(const pkg_source_t *pkg, uint64_t offset, uint32_t size) {
  unsigned char signature[8];

  return size >= sizeof(signature) &&
         !read_at(pkg->fd, signature, sizeof(signature), offset) &&
         png_signature_valid(signature, sizeof(signature));
}

static void
pkg_source_close(pkg_source_t *pkg) {
  if(pkg->fd >= 0 && !pkg->borrowed) close(pkg->fd);
  pkg->fd = -1;
}

static int
pkg_source_open_fd(int fd, int borrowed, pkg_source_t *pkg) {
  unsigned char header[PKG_HEADER_SIZE];
  unsigned char *table = NULL;
  struct stat st;
  uint64_t container_offset = 0;
  uint64_t container_size;
  uint32_t magic;
  uint32_t entry_count;
  uint32_t table_offset;
  size_t table_size;
  int ret = -1;

  memset(pkg, 0, sizeof(*pkg));
  pkg->fd = fd;
  pkg->borrowed = borrowed;
  if(pkg->fd < 0 || fstat(pkg->fd, &st) ||
     !S_ISREG(st.st_mode) || st.st_size < PKG_HEADER_SIZE ||
     read_at(pkg->fd, header, sizeof(header), 0)) goto done;

  pkg->size = (uint64_t)st.st_size;
  magic = read_be32(header);
  pkg->platform = magic == PKG_FIH_MAGIC || magic == PKG_LIH_MAGIC ? 5 : 4;
  if(magic == PKG_FIH_MAGIC) {
    container_offset = read_le64(header + 0x58);
  } else if(magic == PKG_LIH_MAGIC) {
    container_offset = read_le64(header + 0x30);
  } else if(magic != PKG_CNT_MAGIC) {
    goto done;
  }
  if(container_offset) {
    if(!range_valid(container_offset, sizeof(header), pkg->size) ||
       read_at(pkg->fd, header, sizeof(header), container_offset) ||
       read_be32(header) != PKG_CNT_MAGIC) goto done;
  }
  container_size = pkg->size - container_offset;

  memcpy(pkg->content_id, header + 0x40, 36);
  pkg->content_id[36] = 0;
  pkg->content_type = read_be32(header + 0x74);
  pkg->content_flags = read_be32(header + 0x78);
  entry_count = read_be32(header + 0x10);
  table_offset = read_be32(header + 0x18);
  if(!entry_count || entry_count > PKG_ENTRY_MAX) goto done;
  table_size = (size_t)entry_count * PKG_ENTRY_SIZE;
  if(!range_valid(table_offset, table_size, container_size) ||
     !(table = malloc(table_size)) ||
     read_at(pkg->fd, table, table_size, container_offset + table_offset)) {
    goto done;
  }

  for(uint32_t i = 0; i < entry_count; i++) {
    const unsigned char *entry = table + (size_t)i * PKG_ENTRY_SIZE;
    uint32_t id = read_be32(entry);
    uint32_t flags1 = read_be32(entry + 0x08);
    uint32_t offset = read_be32(entry + 0x10);
    uint32_t size = read_be32(entry + 0x14);
    int encrypted = (flags1 & PKG_ENTRY_FLAG_ENCRYPTED) != 0;

    if(!range_valid(offset, size, container_size)) goto done;
    if(encrypted || !size) continue;
    if(id == PKG_ENTRY_PARAM_SFO && size <= PKG_PARAM_MAX &&
       (!pkg->param_size || pkg->param_type == PKG_PARAM_SFO)) {
      pkg->param_offset = container_offset + offset;
      pkg->param_size = size;
      pkg->param_type = PKG_PARAM_SFO;
    } else if(id == PKG_ENTRY_PARAM_JSON && size <= PKG_PARAM_MAX) {
      pkg->param_offset = container_offset + offset;
      pkg->param_size = size;
      pkg->param_type = PKG_PARAM_JSON;
      pkg->platform = 5;
    } else if(id >= PKG_ENTRY_ICON0_PNG &&
              id <= PKG_ENTRY_ICON0_LOCALIZED_LAST &&
              size <= PKG_ICON_MAX &&
              (id == PKG_ENTRY_ICON0_PNG || !pkg->icon_size) &&
              pkg_icon_is_png(pkg, container_offset + offset, size)) {
      /* Prefer icon0.png; otherwise keep the first valid localized icon. */
      pkg->icon_offset = container_offset + offset;
      pkg->icon_size = size;
    }
  }
  if(!pkg->param_size) goto done;
  ret = 0;

done:
  free(table);
  if(ret) {
    errno = EINVAL;
    pkg_source_close(pkg);
  }
  return ret;
}

static int
pkg_source_open(const char *path, pkg_source_t *pkg) {
  return pkg_source_open_fd(open(path, O_RDONLY), 0, pkg);
}

static int
append_sfo_fields(strbuf_t *json, const unsigned char *sfo, size_t size, pkg_details_t *details) {
  uint32_t key_offset;
  uint32_t value_offset;
  uint32_t count;
  uint64_t index_end;
  int first = 1;

  if(size < 20 || read_le32(sfo) != SFO_MAGIC) return -1;
  key_offset = read_le32(sfo + 8);
  value_offset = read_le32(sfo + 12);
  count = read_le32(sfo + 16);
  index_end = 20 + (uint64_t)count * SFO_ENTRY_SIZE;
  if(count > SFO_ENTRY_MAX || index_end > size || key_offset < index_end ||
     value_offset < key_offset || value_offset > size) return -1;

  strbuf_append(json, "[");
  for(uint32_t i = 0; i < count; i++) {
    const unsigned char *entry = sfo + 20 + (size_t)i * SFO_ENTRY_SIZE;
    uint16_t name_offset = read_le16(entry);
    uint16_t format = read_le16(entry + 2);
    uint32_t value_size = read_le32(entry + 4);
    uint32_t value_max = read_le32(entry + 8);
    uint32_t data_offset = read_le32(entry + 12);
    uint64_t key_pos = (uint64_t)key_offset + name_offset;
    uint64_t value_pos = (uint64_t)value_offset + data_offset;
    const unsigned char *key_end;
    char number[32];
    char *value = NULL;

    if(key_pos >= value_offset || value_pos > size ||
       (value_max && value_size > value_max)) continue;
    key_end = memchr(sfo + key_pos, 0, value_offset - (size_t)key_pos);
    if(!key_end) continue;
    if(format == 0x0204) {
      size_t length;
      if(!value_size || !range_valid(value_pos, value_size, size)) continue;
      length = strnlen((const char *)sfo + value_pos, value_size);
      if(!(value = malloc(length + 1))) continue;
      memcpy(value, sfo + value_pos, length);
      value[length] = 0;
    } else if(format == 0x0404 && range_valid(value_pos, 4, size)) {
      snprintf(number, sizeof(number), "%u", read_le32(sfo + value_pos));
      value = strdup(number);
    }
    if(!value) continue;
    if(details && !strcmp((const char *)sfo + key_pos, "TITLE") && strlen(value) < sizeof(details->title))
      strcpy(details->title, value);
    if(details && !strcmp((const char *)sfo + key_pos, "CONTENT_ID") && strlen(value) == 36)
      strcpy(details->content_id, value);
    if(!first) strbuf_append(json, ",");
    first = 0;
    strbuf_append(json, "{\"name\":");
    json_escape(json, (const char *)sfo + key_pos);
    strbuf_append(json, ",\"value\":");
    json_escape(json, value);
    strbuf_append(json, "}");
    free(value);
  }
  strbuf_append(json, "]");
  return 0;
}

static json_t *
localized_title(json_t *root) {
  json_t *locales = json_object_get(root, "localizedParameters");
  const char *language = json_string_value(json_object_get(locales, "defaultLanguage"));
  json_t *title = language ?
      json_object_get(json_object_get(locales, language), "titleName") : NULL;
  if(json_is_string(title)) return title;
  title = json_object_get(json_object_get(locales, "en-US"), "titleName");
  if(json_is_string(title)) return title;
  const char *key;
  json_t *locale;
  json_object_foreach(locales, key, locale) {
    title = json_object_get(locale, "titleName");
    if(json_is_string(title)) return title;
  }
  return NULL;
}

/* PKG fields are UTF-8 JSON, unlike the byte-preserving filesystem API. */
static int
append_json_bytes(const char *data, size_t size, void *opaque) {
  strbuf_t *out = opaque;
  if(strbuf_reserve(out, size)) return -1;
  memcpy(out->data + out->len, data, size);
  out->len += size;
  out->data[out->len] = 0;
  return 0;
}

static int
append_json_field(strbuf_t *out, const char *name, json_t *value, int *first) {
  json_t *key = json_string_nocheck(name);
  if(!key) return -1;
  /* The preview API always returns strings, including numbers and booleans. */
  int quote = !json_is_string(value);
  int result = strbuf_append(out, *first ? "{\"name\":" : ",{\"name\":") ||
      json_dump_callback(key, append_json_bytes, out, JSON_ENCODE_ANY) ||
      strbuf_append(out, quote ? ",\"value\":\"" : ",\"value\":") ||
      json_dump_callback(value, append_json_bytes, out, JSON_ENCODE_ANY) ||
      strbuf_append(out, quote ? "\"}" : "}");
  json_decref(key);
  *first = 0;
  return result;
}

static int
append_param_json_fields(strbuf_t *out, const unsigned char *data,
                         size_t size, pkg_details_t *details) {
  /* Some containers pad the metadata entry with NUL bytes. */
  while(size && !data[size - 1]) size--;
  json_t *root = json_loadb((const char *)data, size, JSON_REJECT_DUPLICATES, NULL);
  int result = -1;
  if(!json_is_object(root)) goto done;
  json_t *title = localized_title(root);
  if(details) {
    json_t *id = json_object_get(root, "contentId");
    if(json_string_length(id) == 36)
      memcpy(details->content_id, json_string_value(id), 37);
    if(!json_string_length(title) || json_string_length(title) >= sizeof(details->title))
      title = json_object_get(root, "titleName");
    if(json_is_string(title) && json_string_length(title) < sizeof(details->title))
      strcpy(details->title, json_string_value(title));
    result = 0;
    goto done;
  }

  int first = 1;
  if(strbuf_append(out, "[") || (title && append_json_field(out, "titleName", title, &first)))
    goto done;
  const char *key;
  json_t *value;
  json_object_foreach(root, key, value) {
    if(json_is_object(value) || json_is_array(value)) continue;
    if(append_json_field(out, key, value, &first)) goto done;
  }
  result = strbuf_append(out, "]");
done:
  json_decref(root);
  return result;
}

int
pkg_read_details(const char *path, pkg_details_t *details) {
  pkg_source_t pkg = {.fd = -1};
  strbuf_t fields = {0};
  unsigned char *param = NULL;
  int result = -1;
  memset(details, 0, sizeof(*details));
  if(pkg_source_open(path, &pkg)) return -1;
  if(!(param = malloc(pkg.param_size)) || read_at(pkg.fd, param, pkg.param_size, pkg.param_offset)) goto done;
  details->platform = pkg.platform;
  details->has_icon = pkg.icon_size != 0;
  memcpy(details->content_id, pkg.content_id, sizeof(details->content_id));
  result = pkg.param_type == PKG_PARAM_JSON ?
    append_param_json_fields(&fields, param, pkg.param_size, details) :
    append_sfo_fields(&fields, param, pkg.param_size, details);
  if(strlen(details->content_id) != 36 || strspn(details->content_id,
      "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_") != 36) details->content_id[0] = 0;
done:
  free(fields.data); free(param); pkg_source_close(&pkg);
  if(result) memset(details, 0, sizeof(*details));
  return result;
}

static enum MHD_Result
pkg_error(struct MHD_Connection *conn, const char *path) {
  return send_json_error_detail(conn, MHD_HTTP_BAD_REQUEST,
                                "could not read package information",
                                "pkg_info_failed", path);
}

enum MHD_Result
api_pkg_info(struct MHD_Connection *conn) {
  char *path = fs_path_value(query_value(conn, "path"));
  pkg_source_t pkg = {.fd = -1};
  unsigned char *param;
  strbuf_t json = {0};

  if(!path || pkg_source_open(path, &pkg)) {
    enum MHD_Result ret = pkg_error(conn, path);
    free(path);
    return ret;
  }
  if(!(param = malloc(pkg.param_size)) ||
     read_at(pkg.fd, param, pkg.param_size, pkg.param_offset)) {
    enum MHD_Result ret = pkg_error(conn, path);
    free(param);
    pkg_source_close(&pkg);
    free(path);
    return ret;
  }

  strbuf_printf(&json,
                "{\"ok\":true,\"size\":%llu,\"content_id\":",
                (unsigned long long)pkg.size);
  json_escape(&json, pkg.content_id);
  strbuf_printf(&json,
                ",\"platform\":\"%s\",\"content_type\":%u,"
                "\"content_flags\":%u,\"has_icon\":%s,\"fields\":",
                pkg.platform == 5 ? "PS5" : "PS4",
                pkg.content_type, pkg.content_flags,
                pkg.icon_size ? "true" : "false");
  if((pkg.param_type == PKG_PARAM_JSON &&
      append_param_json_fields(&json, param, pkg.param_size, NULL)) ||
     (pkg.param_type == PKG_PARAM_SFO &&
      append_sfo_fields(&json, param, pkg.param_size, NULL))) {
    enum MHD_Result ret;
    free(json.data);
    ret = pkg_error(conn, path);
    free(param);
    pkg_source_close(&pkg);
    free(path);
    return ret;
  }
  strbuf_append(&json, "}");

  free(param);
  pkg_source_close(&pkg);
  free(path);
  return send_buffer(conn, MHD_HTTP_OK, json.data, "application/json");
}

enum MHD_Result
pkg_icon_response_fd(struct MHD_Connection *conn, int fd) {
  pkg_source_t pkg = {.fd = -1};
  unsigned char *icon = NULL;
  struct MHD_Response *response;
  enum MHD_Result ret;

  if(pkg_source_open_fd(fd, 1, &pkg) || !pkg.icon_size ||
     !(icon = malloc(pkg.icon_size)) ||
     read_at(pkg.fd, icon, pkg.icon_size, pkg.icon_offset)) {
    free(icon);
    if(pkg.fd >= 0) pkg_source_close(&pkg);
    return send_json_error(conn, MHD_HTTP_NOT_FOUND, "package icon not found");
  }
  if(!png_signature_valid(icon, pkg.icon_size)) {
    free(icon);
    pkg_source_close(&pkg);
    return send_json_error(conn, MHD_HTTP_NOT_FOUND,
                           "package icon not found");
  }
  pkg_source_close(&pkg);

  response = MHD_create_response_from_buffer(pkg.icon_size, icon,
                                              MHD_RESPMEM_MUST_FREE);
  if(!response) {
    free(icon);
    return MHD_NO;
  }
  MHD_add_response_header(response, MHD_HTTP_HEADER_CONTENT_TYPE, "image/png");
  ret = websrv_queue_response(conn, MHD_HTTP_OK, response);
  MHD_destroy_response(response);
  return ret;
}

enum MHD_Result
pkg_icon_response(struct MHD_Connection *conn, const char *path) {
  int fd = path ? open(path, O_RDONLY) : -1;
  enum MHD_Result result = pkg_icon_response_fd(conn, fd);
  if(fd >= 0) close(fd);
  return result;
}

enum MHD_Result
api_pkg_icon(struct MHD_Connection *conn) {
  char *path = fs_path_value(query_value(conn, "path"));
  enum MHD_Result result = pkg_icon_response(conn, path);
  free(path);
  return result;
}
