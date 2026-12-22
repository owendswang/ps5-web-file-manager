ifneq ($(filter-out linux linux-deps clean,$(MAKECMDGOALS)),)
  ifdef PS5_PAYLOAD_SDK
    include $(PS5_PAYLOAD_SDK)/toolchain/prospero.mk
  else
    $(error PS5_PAYLOAD_SDK is undefined)
  endif
endif
ifeq ($(MAKECMDGOALS),)
  ifdef PS5_PAYLOAD_SDK
    include $(PS5_PAYLOAD_SDK)/toolchain/prospero.mk
  else
    $(error PS5_PAYLOAD_SDK is undefined)
  endif
endif

VERSION_TAG := v1.18
TITLE_ID    := FMGR88888
PYTHON      ?= python3
CMAKE       ?= cmake
STRIP       ?= $(PS5_PAYLOAD_SDK)/bin/prospero-strip
PKG_CONFIG  ?= $(PS5_PAYLOAD_SDK)/bin/prospero-pkg-config
HOST_CC     ?= cc
HOST_STRIP  ?= strip
HOST_PKG_CONFIG ?= pkg-config

BIN        := web-file-mgr.elf
LINUX_BIN  := web-file-mgr-linux
PS5_DEBUG  := $(if $(filter debug,$(MAKECMDGOALS)),1,0)
WFM_SETTINGS ?= $(if $(filter debug linux,$(MAKECMDGOALS)),1,0)
PS5_BUILD_DIR := .build-ps5/$(if $(filter debug,$(MAKECMDGOALS)),debug,release)
PS5_BUILD_BIN := $(PS5_BUILD_DIR)/settings-$(WFM_SETTINGS)/$(BIN)
LINUX_BUILD_BIN := .build-linux/settings-$(WFM_SETTINGS)/$(notdir $(LINUX_BIN))
COMMON_SRCS := src/main.c src/websrv.c src/filemgr.c src/file_response.c src/task.c src/upload.c src/download.c src/text.c src/list.c src/space.c src/fs_util.c src/json_util.c src/path_util.c src/asset.c src/mime.c src/notify.c src/pkg_installer.c src/pkg_info.c src/archive_extract.c src/archive_helper.c src/smb.c src/remote.c src/ntfs.c src/vfs.c src/transfer.c vendor/yxml/yxml.c
COMMON_SRCS += src/settings.c
PS5_SRCS    := $(COMMON_SRCS) src/app_installer.c src/browser_patch.c .build-fullscreen/hbc_patch.c
HEADERS     := $(wildcard src/*.h)
FULLSCREEN_HEAD := $(shell if test -f vendor/browser-fullscreen/.git; then git -C vendor/browser-fullscreen rev-parse --git-path HEAD; fi)
FULLSCREEN_INPUTS := $(FULLSCREEN_HEAD) $(wildcard vendor/browser-fullscreen/src/*.[ch])
SMB2_HEAD   := $(shell if test -f vendor/libsmb2/.git; then git -C vendor/libsmb2 rev-parse --git-path HEAD; fi)
SMB2_INPUTS := $(SMB2_HEAD) $(wildcard vendor/libsmb2/CMakeLists.txt vendor/libsmb2/cmake/* vendor/libsmb2/lib/* vendor/libsmb2/include/*.h vendor/libsmb2/include/smb2/*)
SMB2_CMAKE_FLAGS := -DBUILD_SHARED_LIBS=OFF -DENABLE_LIBKRB5=OFF -DENABLE_GSSAPI=OFF -DENABLE_EXAMPLES=OFF -DCMAKE_BUILD_TYPE=Release
SMB2_CMAKE_FLAGS += -DENABLE_UTILS=OFF -DENABLE_LIBDCERPC=OFF
SMB2_CFLAGS := -DWFM_SMB_CLIENT_ONLY
SMB2_LINUX_LIB := .build-smb2/linux/build/lib/libsmb2.a
SMB2_PS5_LIB := .build-smb2/ps5/build/lib/libsmb2.a
CURL_HEAD := $(shell git -C vendor/curl rev-parse --git-path HEAD 2>/dev/null)
CURL_INPUTS := $(CURL_HEAD) $(wildcard vendor/curl/CMakeLists.txt vendor/curl/CMake/*.cmake vendor/curl/include/curl/*.h vendor/curl/lib/*.[ch] vendor/curl/lib/vauth/*.[ch])
# WebDAV Digest uses the hash implementations already linked from libsmb2.
CURL_INPUTS += vendor/libsmb2/lib/md5.h vendor/libsmb2/lib/sha.h
CURL_CFLAGS := -ffunction-sections -fdata-sections -I$(CURDIR)/vendor
CURL_CFLAGS += -DUSE_WFM_DIGEST -DCURL_HAVE_MD5 -DCURL_HAVE_SHA256 -DCURL_HAVE_SHA512_256
CURL_LIB := .build-curl/ps5/lib/libcurl.a
CURL_LINUX_LIB := .build-curl/linux/lib/libcurl.a
CURL_FLAGS := -DBUILD_SHARED_LIBS=OFF -DBUILD_STATIC_LIBS=ON -DBUILD_CURL_EXE=OFF -DBUILD_TESTING=OFF -DCURL_ENABLE_EXPORT_TARGET=OFF -DCURL_USE_PKGCONFIG=OFF -DCURL_USE_LIBPSL=OFF -DCURL_USE_LIBSSH2=OFF -DCURL_USE_LIBSSH=OFF -DCURL_USE_GSSAPI=OFF -DCURL_ZLIB=OFF -DCURL_BROTLI=OFF -DCURL_ZSTD=OFF -DUSE_NGHTTP2=OFF -DUSE_LIBIDN2=OFF -DCURL_DISABLE_LDAP=ON -DCURL_DISABLE_LDAPS=ON -DCURL_DISABLE_DICT=ON -DCURL_DISABLE_TELNET=ON -DCURL_DISABLE_TFTP=ON -DCURL_DISABLE_POP3=ON -DCURL_DISABLE_IMAP=ON -DCURL_DISABLE_SMTP=ON -DCURL_DISABLE_GOPHER=ON -DCURL_DISABLE_MQTT=ON -DCURL_DISABLE_RTSP=ON -DCURL_DISABLE_FILE=ON -DENABLE_THREADED_RESOLVER=OFF -DCMAKE_BUILD_TYPE=MinSizeRel
CURL_FLAGS += -DCURL_DISABLE_IPFS=ON -DCURL_DISABLE_WEBSOCKETS=ON -DCURL_DISABLE_ALTSVC=ON -DCURL_DISABLE_HSTS=ON -DCURL_DISABLE_COOKIES=ON -DCURL_DISABLE_PROXY=ON
CURL_FLAGS += -DCURL_DISABLE_MIME=ON -DCURL_DISABLE_FORM_API=ON -DCURL_DISABLE_NETRC=ON -DCURL_DISABLE_AWS=ON -DCURL_DISABLE_PROGRESS_METER=ON
CURL_FLAGS += -DCURL_ENABLE_SSL=OFF -DCURL_USE_OPENSSL=OFF -DCURL_USE_MBEDTLS=OFF
# Keep FTP, HTTP/WebDAV and Basic/Digest; omit unused APIs and connection features.
CURL_FLAGS += -DCURL_DISABLE_BEARER_AUTH=ON -DCURL_DISABLE_KERBEROS_AUTH=ON -DCURL_DISABLE_NEGOTIATE_AUTH=ON -DCURL_DISABLE_DOH=ON -DCURL_DISABLE_GETOPTIONS=ON -DCURL_DISABLE_HEADERS_API=ON
CURL_FLAGS += -DCURL_DISABLE_BINDLOCAL=ON -DCURL_DISABLE_SOCKETPAIR=ON -DCURL_DISABLE_SHUFFLE_DNS=ON -DENABLE_UNIX_SOCKETS=OFF
# Verbose tracing is unused; curl's error buffer and our debug logs remain available.
CURL_FLAGS += -DCURL_DISABLE_VERBOSE_STRINGS=ON -DBUILD_LIBCURL_DOCS=OFF -DBUILD_MISC_DOCS=OFF -DBUILD_EXAMPLES=OFF -DENABLE_CURL_MANUAL=OFF
NTFS_HEAD := $(shell git -C vendor/ntfs-3g rev-parse --git-path HEAD 2>/dev/null)
NTFS_INPUTS := $(NTFS_HEAD) $(wildcard vendor/ntfs-3g/configure.ac vendor/ntfs-3g/libntfs-3g/*.[ch] vendor/ntfs-3g/include/ntfs-3g/*.h)
NTFS_FLAGS := --disable-shared --enable-static --disable-ntfs-3g --disable-ntfsprogs --disable-plugins --disable-crypto --disable-ldconfig
NTFS_LIB := .build-ntfs/ps5/libntfs-3g/.libs/libntfs-3g.a
NTFS_LINUX_LIB := .build-ntfs/linux/libntfs-3g/.libs/libntfs-3g.a
ARCHIVE_LIB := .build-libarchive/ps5/libarchive/libarchive.a
ARCHIVE_LINUX_LIB := .build-libarchive/linux/libarchive/libarchive.a
ARCHIVE_HEAD := $(shell if test -f vendor/libarchive/.git; then git -C vendor/libarchive rev-parse --git-path HEAD; fi)
JANSSON_LIB := .build-jansson/ps5/lib/libjansson.a
JANSSON_LINUX_LIB := .build-jansson/linux/lib/libjansson.a
JANSSON_HEAD := $(shell if test -f vendor/jansson/.git; then git -C vendor/jansson rev-parse --git-path HEAD; fi)
ARCHIVE_DISABLED := OPENSSL MD LIBB2 LZ4 LZMA ZSTD ZLIB BZip2 LIBXML2 BSDXML EXPAT \
                    PCREPOSIX PCRE2POSIX TAR CPIO CAT UNZIP XATTR ACL ICONV TEST INSTALL
ARCHIVE_FLAGS := -DBUILD_SHARED_LIBS=OFF $(foreach opt,$(ARCHIVE_DISABLED),-DENABLE_$(opt)=OFF)
JANSSON_FLAGS := -DJANSSON_BUILD_SHARED_LIBS=OFF -DJANSSON_EXAMPLES=OFF -DJANSSON_BUILD_DOCS=OFF \
                 -DJANSSON_WITHOUT_TESTS=ON -DJANSSON_INSTALL=OFF -DUSE_DTOA=OFF
FORMAT_FLAGS := -DCMAKE_BUILD_TYPE=MinSizeRel
FORMAT_LINUX := -DCMAKE_C_COMPILER=$(HOST_CC) '-DCMAKE_C_FLAGS=-ffunction-sections -fdata-sections'
FORMAT_PS5 := -DCMAKE_SYSTEM_NAME=FreeBSD -DCMAKE_C_COMPILER=$(CC) -DCMAKE_AR=$(AR) -DCMAKE_RANLIB=$(RANLIB) \
              -DCMAKE_FIND_ROOT_PATH=$(PS5_SYSROOT) -DCMAKE_FIND_ROOT_PATH_MODE_LIBRARY=ONLY -DCMAKE_FIND_ROOT_PATH_MODE_INCLUDE=ONLY \
              '-DCMAKE_C_FLAGS_MINSIZEREL=-Oz -DNDEBUG' \
              '-DCMAKE_C_FLAGS=-flto=thin -ffunction-sections -fdata-sections -fno-asynchronous-unwind-tables -fno-unwind-tables'
LINUX_SRCS  := $(COMMON_SRCS)
BASE_ASSETS := $(filter-out %.dds,$(wildcard assets/*))
ifeq ($(WFM_SETTINGS),0)
BASE_ASSETS := $(filter-out assets/icon-settings.png,$(BASE_ASSETS))
endif
ifneq ($(filter linux,$(MAKECMDGOALS)),)
ASSETS      := $(BASE_ASSETS)
else
ASSETS      := $(filter-out assets/icon0.png,$(BASE_ASSETS))
endif
GEN_SRCS    := $(patsubst assets/%,gen/%, $(ASSETS:=.c))

CFLAGS := -Oz -flto=thin -fno-asynchronous-unwind-tables -fno-unwind-tables -Wall -Werror -ffunction-sections -fdata-sections -Isrc -DVERSION_TAG=\"$(VERSION_TAG)\" -DTITLE_ID=\"$(TITLE_ID)\"
# Use the headers matching our static libraries before the SDK's copies.
VENDOR_CFLAGS := -Ivendor/libsmb2/include -Ivendor/curl/include -Ivendor/yxml -I.build-ntfs/source/include -DCURL_STATICLIB
VENDOR_CFLAGS += -Ivendor/libarchive/libarchive -DLIBARCHIVE_STATIC
CFLAGS += $(VENDOR_CFLAGS) -I.build-jansson/ps5/include `$(PKG_CONFIG) libmicrohttpd --cflags`
CFLAGS += -DWFM_DEBUG=$(PS5_DEBUG) -DWFM_SETTINGS=$(WFM_SETTINGS)
# Fullscreen release flags: fast native anchors only; live plan & safe scan omitted.
CFLAGS += -DFULLSCREEN_LIVE_PLAN=0
LDFLAGS := -Wl,--gc-sections
LDADD  := `$(PKG_CONFIG) libmicrohttpd --libs`
LDADD  += -lSceIpmi -lSceAppInstUtil -lSceUserService -lSceSystemService -lSceFsInternalForVsh
LINUX_CFLAGS := -O2 -flto=auto -Wall -Werror -Isrc -DVERSION_TAG=\"$(VERSION_TAG)\" -DTITLE_ID=\"$(TITLE_ID)\"
LINUX_CFLAGS += $(VENDOR_CFLAGS) -I.build-jansson/linux/include `$(HOST_PKG_CONFIG) libmicrohttpd --cflags`
LINUX_CFLAGS += -DWFM_DEBUG=1 -DWFM_SETTINGS=$(WFM_SETTINGS)
LINUX_LDADD := `$(HOST_PKG_CONFIG) libmicrohttpd --libs` -pthread -Wl,--gc-sections

.PHONY: all debug linux deps linux-deps clean force-copy
.SECONDARY: .build-smb2/linux/source.stamp .build-smb2/ps5/source.stamp

all: deps $(BIN)

debug: deps $(BIN)

linux: linux-deps $(LINUX_BIN)

deps:
	@$(PKG_CONFIG) --exists libmicrohttpd || ./install-libmicrohttpd.sh

linux-deps:
	@$(HOST_PKG_CONFIG) --exists libmicrohttpd || \
	  (echo "libmicrohttpd development package is required for make linux" >&2; exit 1)

gen:
	mkdir gen

clean:
	rm -rf $(BIN) $(LINUX_BIN) gen
	rm -rf .build-ps5/release .build-ps5/debug .build-linux
	rm -rf .build-smb2
	rm -rf .build-fullscreen
	rm -rf .build-curl
	rm -rf .build-ntfs
	rm -rf .build-libarchive .build-jansson

gen/%.c: assets/% gen-asset-module.py | gen
	$(PYTHON) gen-asset-module.py --path $* $< > $@

$(BIN): $(PS5_BUILD_BIN) force-copy
	cp $< $@

$(LINUX_BIN): $(LINUX_BUILD_BIN) force-copy
	cp $< $@

# Keep libcurl before libsmb2 for static linking.
$(PS5_BUILD_BIN): $(PS5_SRCS) $(HEADERS) $(GEN_SRCS) assets/icon0.png assets/param.json Makefile $(CURL_LIB) $(SMB2_PS5_LIB) $(NTFS_LIB) $(ARCHIVE_LIB) $(JANSSON_LIB) .build-fullscreen/source.stamp
	@mkdir -p $(dir $@)
	$(CC) $(CFLAGS) $(LDFLAGS) -o $@ $(filter %.c %.a,$^) $(LDADD)
	$(STRIP) $@

$(LINUX_BUILD_BIN): $(LINUX_SRCS) $(HEADERS) $(GEN_SRCS) Makefile $(CURL_LINUX_LIB) $(SMB2_LINUX_LIB) $(NTFS_LINUX_LIB) $(ARCHIVE_LINUX_LIB) $(JANSSON_LINUX_LIB)
	@mkdir -p $(dir $@)
	$(HOST_CC) $(LINUX_CFLAGS) -o $@ $(filter %.c %.a,$^) $(LINUX_LDADD)
	$(HOST_STRIP) $@

.build-fullscreen/source.stamp: Makefile patches/browser-fullscreen-embed.patch .gitmodules $(FULLSCREEN_INPUTS)
	@test -f vendor/browser-fullscreen/src/main.c || \
	  (echo "Initialize fullscreen with: git submodule update --init --recursive" >&2; exit 1)
	mkdir -p .build-fullscreen
	cp vendor/browser-fullscreen/src/*.[ch] .build-fullscreen/
	git apply --directory=.build-fullscreen patches/browser-fullscreen-embed.patch
	touch $@

.build-fullscreen/hbc_patch.c: .build-fullscreen/source.stamp
	@test -f $@

# Patch a build copy only. The first prerequisite is the patch file.
define prepare_vendor
	@test -f vendor/$(1)/$(2) || \
	  (echo "Initialize $(1) with: git submodule update --init --recursive" >&2; exit 1)
	rm -rf $(@D)/source
	mkdir -p $(@D)/source
	cp -R vendor/$(1)/. $(@D)/source/
	rm -rf $(@D)/source/.git
	git apply --directory=$(@D)/source $<
endef

.build-libarchive/source.stamp: patches/libarchive-wfm.patch Makefile .gitmodules $(ARCHIVE_HEAD) $(wildcard vendor/libarchive/CMakeLists.txt vendor/libarchive/libarchive/*.[ch] vendor/libarchive/libarchive/CMakeLists.txt vendor/libarchive/build/version)
	$(call prepare_vendor,libarchive,libarchive/archive.h)
	touch $@

.build-jansson/source.stamp: patches/jansson-wfm.patch Makefile .gitmodules $(JANSSON_HEAD) $(wildcard vendor/jansson/CMakeLists.txt vendor/jansson/src/*.[ch] vendor/jansson/cmake/*.cmake)
	$(call prepare_vendor,jansson,src/jansson.h)
	touch $@

$(ARCHIVE_LIB) $(JANSSON_LIB): FORMAT_TOOLCHAIN := $(FORMAT_PS5)
$(ARCHIVE_LINUX_LIB) $(JANSSON_LINUX_LIB): FORMAT_TOOLCHAIN := $(FORMAT_LINUX)

$(ARCHIVE_LIB) $(ARCHIVE_LINUX_LIB): .build-libarchive/source.stamp
	$(CMAKE) -S $(<D)/source -B $(dir $(@D)) $(FORMAT_FLAGS) $(FORMAT_TOOLCHAIN) $(ARCHIVE_FLAGS)
	$(CMAKE) --build $(dir $(@D)) --target archive_static --parallel 4

$(JANSSON_LIB) $(JANSSON_LINUX_LIB): .build-jansson/source.stamp
	$(CMAKE) -S $(<D)/source -B $(dir $(@D)) $(FORMAT_FLAGS) $(FORMAT_TOOLCHAIN) $(JANSSON_FLAGS)
	$(CMAKE) --build $(dir $(@D)) --target jansson --parallel 4

.build-smb2/%/source.stamp: patches/libsmb2-wfm.patch Makefile .gitmodules $(SMB2_INPUTS)
	$(call prepare_vendor,libsmb2,include/smb2/libsmb2.h)
	touch $@

$(SMB2_LINUX_LIB): .build-smb2/linux/source.stamp
	$(CMAKE) -S .build-smb2/linux/source -B .build-smb2/linux/build $(SMB2_CMAKE_FLAGS) \
	  -DENABLE_LIBQUIC=OFF -DENABLE_RDMA=OFF \
	  -DCMAKE_C_COMPILER="$(HOST_CC)" '-DCMAKE_C_FLAGS=$(SMB2_CFLAGS)'
	$(CMAKE) --build .build-smb2/linux/build --target smb2 --parallel 4

$(SMB2_PS5_LIB): .build-smb2/ps5/source.stamp
	$(CMAKE) -S .build-smb2/ps5/source -B .build-smb2/ps5/build $(SMB2_CMAKE_FLAGS) \
	  -DCMAKE_SYSTEM_NAME=FreeBSD -DCMAKE_TRY_COMPILE_TARGET_TYPE=STATIC_LIBRARY \
	  -DCMAKE_C_COMPILER="$(PS5_PAYLOAD_SDK)/bin/prospero-clang" \
	  -DCMAKE_AR="$(PS5_PAYLOAD_SDK)/bin/prospero-ar" \
	  -DCMAKE_RANLIB="$(PS5_PAYLOAD_SDK)/bin/prospero-ranlib" \
	  '-DCMAKE_C_FLAGS=$(SMB2_CFLAGS) -flto=thin -ffunction-sections -fdata-sections -fno-asynchronous-unwind-tables -fno-unwind-tables' \
	  '-DCMAKE_C_FLAGS_RELEASE=-Oz -DNDEBUG'
	$(CMAKE) --build .build-smb2/ps5/build --target smb2 --parallel 4

.build-curl/source.stamp: patches/curl-digest.patch Makefile .gitmodules $(CURL_INPUTS)
	$(call prepare_vendor,curl,CMakeLists.txt)
	# Older build trees cached vendor/curl as their CMake source directory.
	rm -f .build-curl/linux/CMakeCache.txt .build-curl/ps5/CMakeCache.txt
	touch $@

$(CURL_LINUX_LIB): .build-curl/source.stamp
	$(CMAKE) -S .build-curl/source -B .build-curl/linux $(CURL_FLAGS) -DCMAKE_C_FLAGS='$(CURL_CFLAGS)'
	$(CMAKE) --build .build-curl/linux --target libcurl_static --parallel 4

$(CURL_LIB): .build-curl/source.stamp
	$(CMAKE) -S .build-curl/source -B .build-curl/ps5 $(CURL_FLAGS) \
	  -DCMAKE_SYSTEM_NAME=FreeBSD -DCMAKE_TRY_COMPILE_TARGET_TYPE=STATIC_LIBRARY \
	  -DCMAKE_C_COMPILER=$(PS5_PAYLOAD_SDK)/bin/prospero-clang \
	  -DCMAKE_FIND_ROOT_PATH=$(PS5_PAYLOAD_SDK)/target -DCMAKE_FIND_ROOT_PATH_MODE_LIBRARY=ONLY -DCMAKE_FIND_ROOT_PATH_MODE_INCLUDE=ONLY \
	  '-DCMAKE_C_FLAGS_MINSIZEREL=-Oz -DNDEBUG' \
	  -DCMAKE_C_FLAGS='$(CURL_CFLAGS) -flto=thin -fno-unwind-tables -fno-asynchronous-unwind-tables' \
	  -DCMAKE_AR=$(PS5_PAYLOAD_SDK)/bin/prospero-ar -DCMAKE_RANLIB=$(PS5_PAYLOAD_SDK)/bin/prospero-ranlib
	$(CMAKE) --build .build-curl/ps5 --target libcurl_static --parallel 4

.build-ntfs/source.stamp: patches/ntfs-3g-library.patch Makefile .gitmodules $(NTFS_INPUTS)
	$(call prepare_vendor,ntfs-3g,libntfs-3g/volume.c)
	cd .build-ntfs/source && autoreconf -fi
	touch $@

$(NTFS_LINUX_LIB): .build-ntfs/source.stamp
	mkdir -p .build-ntfs/linux
	cd .build-ntfs/linux && ../source/configure $(NTFS_FLAGS) CC="$(HOST_CC)" CFLAGS='-Os -ffunction-sections -fdata-sections'
	$(MAKE) -C .build-ntfs/linux/libntfs-3g -j4

$(NTFS_LIB): .build-ntfs/source.stamp
	mkdir -p .build-ntfs/ps5
	cd .build-ntfs/ps5 && ../source/configure $(NTFS_FLAGS) --host=x86_64-unknown-freebsd \
	  CC="$(PS5_PAYLOAD_SDK)/bin/prospero-clang" AR="$(PS5_PAYLOAD_SDK)/bin/prospero-ar" \
	  RANLIB="$(PS5_PAYLOAD_SDK)/bin/prospero-ranlib" STRIP="$(PS5_PAYLOAD_SDK)/bin/prospero-strip" \
	  CFLAGS='-Oz -flto=thin -ffunction-sections -fdata-sections -fno-asynchronous-unwind-tables -fno-unwind-tables'
	$(MAKE) -C .build-ntfs/ps5/libntfs-3g -j4
