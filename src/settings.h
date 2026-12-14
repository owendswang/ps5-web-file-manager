#pragma once

#include <stdio.h>
#include <microhttpd.h>
#include "json_util.h"

const char *config_dir(void);
int write_config_file(const char *name, int (*write_contents)(FILE *, int), int value);
#if WFM_SETTINGS
void settings_load(void);
int resume_enabled(void);
void settings_json(strbuf_t *b);
enum MHD_Result api_settings(struct MHD_Connection *conn, const char *method,
                             const char *body, size_t size);
#else
static inline int resume_enabled(void) { return 1; }
#endif
