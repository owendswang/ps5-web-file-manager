let cwd = "/";
let rewindingRootHistory = false;
let entries = [];
let listWindow = null;
// A null value marks a requested path whose size cell is no longer visible.
const folderSizeButtons = new Map();
let selected = new Set();
let selectionAnchor = null;
let focusedPath = null;
let trackedTask = null;
let busy = false;
let clipboard = null;
let pendingTask = null;
let activeFileTask = null;
let initialListPending = true;
let hoverPaused = false;
let hoverResumeTimer = 0;
let hoveredRow = null;
let listX = -1, listY = -1;
const heldShortcuts = new Set();
// null stops selection without accepting another keydown until Square is released.
let squareChecked = null;
let loadingPath = null;
let directoryLoadingTimer = 0;
let lastCompletionId = null;
let taskPollPromise = null;
let localActionBusy = false;
let modalBackgroundLocked = false;
let specialStoragePaths = {};
let hasSpecialMntStorage = false;
let textEditorPath = null;
let textEditorVersion = null;
let textEditorOriginal = "";
let textEditorBusy = false;
let textEditorChanged = false;
let permissionItems = [];
let permissionOriginal = "";
let permissionBusy = false;
let extractItems = [];
let pkgInfoItem = null;
let pkgInfoRequestId = 0;
let downloadFrame = null;
let downloadQueue = [];
let downloadAck = 0;
let uploadXhr = null;
let L = {};

const APP_VERSION = "v1.19";
// Keep the existing storage prefix so saved passwords remain readable.
const REMOTE_PASSWORD_KEY = "ps5-web-file-mgr:smb-password:";
const remotePasswords = {};
const remoteReady = {};

const LAST_PATH_KEY = "ps5-web-file-mgr:last-path";
const PASTE_TASK_KEY = "ps5-web-file-mgr:paste-task";
const SORT_KEY = "ps5-web-file-mgr:list-sort";
const ARCHIVE_PASSWORD_KEY = "ps5-web-file-mgr:archive-password";
const LOADING_DISPLAY_DELAY = 250;
const LIST_WINDOW_THRESHOLD = 128;
const ROW_BATCH = 16;
const EXTRACT_NAME_LIMIT = 48;
const ARCHIVE_FILE_RE = /\.(7z|001|zip|zipx|rar|arj|bz2|bzip2|tbz2?|cab|gz|gzip|tgz|tpz|lzh|lha|tar|xz|txz|z|taz|zst|tzst|xar|xip|cpio|lzma|pmd)$/i;
const ARCHIVE_COMPOUND_SUFFIX_RE = /\.(tar\.(?:gz|bz2|xz|zst)|tbz2?|tgz|tpz|txz|taz|tzst)$/i;
const ARCHIVE_SIMPLE_SUFFIX_RE = /\.(7z|zipx?|rar|arj|bz2|bzip2|cab|gz|gzip|lzh|lha|tar|xz|z|zst|xar|xip|cpio|lzma|pmd)$/i;
const SORT_KEYS = { name: true, type: true, size: true, mtime: true, mode: true };

let sortKey = "";
let sortDir = "none";
let nameFilter = "";

const filesEl = document.getElementById("files");
const contentEl = document.getElementById("content");
const contentLoadingEl = document.getElementById("contentLoading");
const contentLoadingTextEl = contentLoadingEl.querySelector(".content-loading-text");
const emptyEl = document.getElementById("empty");
const pathEl = document.getElementById("path");
const spaceInfoEl = document.getElementById("spaceInfo");
let spaceTextContext = null;
const manageSmbBtn = document.getElementById("manageSmbBtn");
const smbManagerOverlayEl = document.getElementById("smbManagerOverlay");
const smbConnectionListEl = document.getElementById("smbConnectionList");
const smbManagerAddBtn = document.getElementById("smbManagerAddBtn");
const smbManagerCloseBtn = document.getElementById("smbManagerCloseBtn");
const pathTemplate = document.getElementById("pathForm");
const pathRows = document.getElementById("pathRows");
let openingPaths = false;
let remoteConnections = [];
let storagePaths = [];
const statusEl = document.getElementById("statusText");
const versionEl = document.getElementById("versionText");
const aboutOverlayEl = document.getElementById("aboutOverlay");
const aboutTitleEl = document.getElementById("aboutTitle");
const aboutContentEl = document.getElementById("aboutContent");
const aboutCloseBtn = document.getElementById("aboutCloseBtn");
const nameFilterBtn = document.getElementById("nameFilterBtn");
const nameFilterTextEl = document.getElementById("nameFilterText");
const tasksEl = document.getElementById("tasks");
const overlayEl = document.getElementById("taskOverlay");
const selectAllEl = document.getElementById("selectAll");
const parentBtn = document.getElementById("parentBtn");
const pasteBtn = document.getElementById("pasteBtn");
const pasteVerbEl = document.getElementById("pasteVerb");
const pasteNameEl = document.getElementById("pasteName");
const pasteCountEl = document.getElementById("pasteCount");
const pasteTargetTextEl = document.getElementById("pasteTargetText");
const installPkgBtn = document.getElementById("installPkgBtn");
const extractBtn = document.getElementById("extractBtn");
const clearClipboardBtn = document.getElementById("clearClipboardBtn");
const refreshBtn = document.getElementById("refreshBtn");
const uploadMenuEl = document.getElementById("uploadMenu");
const uploadOptionsEl = document.getElementById("uploadOptions");
const uploadBtn = document.getElementById("uploadBtn");
const uploadMenuBtn = document.getElementById("uploadMenuBtn");
const uploadFolderBtn = document.getElementById("uploadFolderBtn");
const uploadFilesEl = document.getElementById("uploadFiles");
const uploadFolderEl = document.getElementById("uploadFolder");
const dropUploadOverlayEl = document.getElementById("dropUploadOverlay");
const initLoadingEl = document.getElementById("initLoading");
const exitBtn = document.getElementById("exitBtn");
const fullscreenBtn = document.getElementById("fullscreenBtn");
let browserLayoutPending = false;
const textEditorOverlayEl = document.getElementById("textEditorOverlay");
const textEditorPathEl = document.getElementById("textEditorPath");
const textEditorEl = document.getElementById("textEditor");
const textEditorCloseBtn = document.getElementById("textEditorCloseBtn");
const textEditorSaveBtn = document.getElementById("textEditorSaveBtn");
const newTextBtn = document.getElementById("newTextBtn");
const imagePreviewOverlayEl = document.getElementById("imagePreviewOverlay");
const imagePreviewNameEl = document.getElementById("imagePreviewName");
const imagePreviewEl = document.getElementById("imagePreview");
const imagePreviewCloseBtn = document.getElementById("imagePreviewCloseBtn");
const pkgInfoOverlayEl = document.getElementById("pkgInfoOverlay");
const pkgInfoImageEl = document.getElementById("pkgInfoImage");
const pkgInfoTitleEl = document.getElementById("pkgInfoTitle");
const pkgInfoFieldsEl = document.getElementById("pkgInfoFields");
const pkgInfoCloseBtn = document.getElementById("pkgInfoCloseBtn");
const pkgInfoInstallBtn = document.getElementById("pkgInfoInstallBtn");
const permissionOverlayEl = document.getElementById("permissionOverlay");
const permissionPathEl = document.getElementById("permissionPath");
const permissionModeEl = document.getElementById("permissionMode");
const permissionRecursiveOptionEl = document.getElementById("permissionRecursiveOption");
const permissionRecursiveEl = document.getElementById("permissionRecursive");
const permissionCancelBtn = document.getElementById("permissionCancelBtn");
const permissionApplyBtn = document.getElementById("permissionApplyBtn");
const extractOverlayEl = document.getElementById("extractOverlay");
const extractPathEl = document.getElementById("extractPath");
const extractSeparateEl = document.getElementById("extractSeparate");
const extractSeparateTextEl = document.getElementById("extractSeparateText");
const extractCurrentEl = document.getElementById("extractCurrent");
const extractCustomEl = document.getElementById("extractCustom");
const extractCustomTextEl = document.getElementById("extractCustomText");
const extractCustomPathEl = document.getElementById("extractCustomPath");
const extractCancelBtn = document.getElementById("extractCancelBtn");
const extractApplyBtn = document.getElementById("extractApplyBtn");
const permissionChecks = [
  document.getElementById("permissionOwnerRead"),
  document.getElementById("permissionOwnerWrite"),
  document.getElementById("permissionOwnerExecute"),
  document.getElementById("permissionGroupRead"),
  document.getElementById("permissionGroupWrite"),
  document.getElementById("permissionGroupExecute"),
  document.getElementById("permissionOtherRead"),
  document.getElementById("permissionOtherWrite"),
  document.getElementById("permissionOtherExecute")
];

function chooseLanguage() {
  const langs = navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language || ""];
  const lang = String(langs[0] || "").toLowerCase();
  return lang.indexOf("zh") === 0 ? "zh" : "en";
}

function loadLanguage() {
  return new Promise(resolve => {
    const lang = chooseLanguage();
    initLoadingEl.textContent = lang === "zh" ? "加载中..." : "Loading...";
    const script = document.createElement("script");
    script.src = "/lang-" + lang + ".js";
    script.onload = () => {
      L = window.WFM_LANG || {};
      document.documentElement.lang = lang === "zh" ? "zh-CN" : "en";
      resolve();
    };
    script.onerror = () => {
      L = {};
      resolve();
    };
    document.head.appendChild(script);
  });
}

function t(key, params) {
  const text = L[key] || key;
  if (!params) return text;
  // Insert names literally, including '$&' and text resembling another placeholder.
  return text.replace(/\{(\w+)\}/g, (token, name) =>
    Object.prototype.hasOwnProperty.call(params, name) ? params[name] : token);
}

function errorPath(path) {
  // Ignore task phase names and multi-selection lists. Never show URL credentials.
  if (typeof path !== "string" || /[\r\n]/.test(path)) return "";
  if (path[0] === "/") return displayPath(path);
  if (!isRemotePath(path)) return "";
  return displayPath(path.replace(/^(\w+:\/\/)[^/]*@/, "$1"));
}

function errorItem(path, count) {
  if (count > 1) return t("countItems", { count });
  const name = path.slice(path.lastIndexOf("/") + 1);
  const chars = Array.from(name);
  return chars.length > 8 ? chars.slice(0, 3).join("") + "…" + chars.slice(-4).join("") : name;
}

function withErrorPath(message, path, count, source) {
  const shown = errorPath(path);
  if (!shown) return message;
  const item = errorItem(source || shown, count);
  if (item) message = message.replace(/^[^\n]+/, line =>
    t("itemError", { error: line.replace(/[。.]$/, ""), item }));
  return message + "\n" + shown;
}

function backendErrorText(code, arg, fallback, path, count) {
  if (!code) return fallback || t("backendError");
  let reported = errorPath(arg);
  const params = { arg: arg || "" };
  if (code === "no_space") {
    // A remote server may report a full disk without providing byte counts.
    if (!/^\d+,\d+$/.test(params.arg)) return t("spaceUnavailable") + (arg ? "\n" + arg : "");
    const parts = arg.split(",");
    params.required = formatBytes(parts[0], true);
    params.available = formatBytes(parts[1], true);
    if (params.required === params.available) {
      params.required = parts[0] + " B";
      params.available = parts[1] + " B";
    }
  }
  if (code.indexOf("ntfs_readonly") === 0 || code === "ntfs_unclean") {
    params.recovery = t("ntfsWriteRecovery");
  }
  if (code === "archive_extract_failed" || code === "archive_protocol_error") {
    params.arg = arg || fallback || t("backendError");
  }
  const key = "err_" + code;
  if (L[key] && L[key].indexOf("{item}") >= 0) {
    // Writable checks append stat details to the path in error_arg.
    const stat = /^target_.*_not_writable$/.test(code) && / \(mode=[0-7]{4}, uid=\d+, gid=\d+\)$/.exec(reported);
    if (stat) reported = reported.slice(0, stat.index);
    const shown = reported || errorPath(path);
    const volume = code === "archive_missing_volume" && !reported && arg;
    params.item = errorItem(volume ? displayPath(arg) : shown, count) || t("file");
    const message = t(key, params) + (stat ? stat[0] : "");
    return shown ? message + "\n" + shown : message;
  }
  // With a failing path in error_arg, the cause is in the original error.
  if (code === "system_error" && (reported || errorPath(path))) {
    const cause = fallback || (!reported && arg) || t("backendError");
    return withErrorPath(cause, reported ? arg : path, count);
  }
  const message = L[key] ? t(key, params) : fallback || t("backendError");
  switch (code) {
    case "file_not_found": case "invalid_path": case "target_path_too_long":
    case "destination_must_be_directory": case "source_destination_same":
    case "destination_inside_source": case "pkg_type_invalid":
      return withErrorPath(message, reported ? arg : path, count);
    case "path_too_long":
    case "smb_share_not_found": case "smb_connection_not_found":
    case "storage_path_not_found": case "storage_path_not_directory":
    case "storage_path_denied": case "storage_path_too_long": case "storage_path_loop":
    case "storage_path_unavailable": case "archive_bad_password": case "archive_io_error":
    case "archive_extract_failed": case "archive_unsafe_path": case "archive_unsupported_format":
      return withErrorPath(message, path, count);
  }
  return code.indexOf("ntfs_") === 0 ? withErrorPath(message, reported ? arg : path, count) : message;
}

function updateNameFilterButton() {
  nameFilterTextEl.textContent = nameFilter;
  nameFilterTextEl.title = nameFilter;
  nameFilterTextEl.hidden = !nameFilter;
  nameFilterBtn.classList.toggle("active", Boolean(nameFilter));
  const label = t(nameFilter ? "clearNameFilter" : "filterName");
  nameFilterBtn.title = label;
  nameFilterBtn.setAttribute("aria-label", label);
}

function createIcon(name) {
  const icon = document.createElement("img");
  icon.alt = "";
  icon.src = "/icon-" + name + ".png";
  return icon;
}

function applyStaticText() {
  document.title = t("appTitle");
  for (const el of document.querySelectorAll("[data-i18n]")) {
    el.textContent = t(el.dataset.i18n);
  }
  for (const button of pathTemplate.querySelectorAll(".path-order button")) {
    button.title = t(button.name);
    button.setAttribute("aria-label", button.title);
  }
  if (isPlayStationBrowser()) {
    for (const el of document.querySelectorAll(".remote-only")) el.hidden = true;
  }
  exitBtn.title = t("exit");
  exitBtn.setAttribute("aria-label", t("exit"));
  document.documentElement.classList.toggle("ps5-browser", isPlayStationBrowser());
  if (ps5Shortcuts) {
    document.documentElement.classList.add("ps5-keys");
    bindShortcut("F1", refreshBtn);
    renderClipboard();
  }
  fullscreenBtn.hidden = !isPlayStationBrowser();
  updateFullscreenButton();
  parentBtn.title = t("parent");
  parentBtn.setAttribute("aria-label", t("parent"));
  versionEl.textContent = APP_VERSION;
  updateNameFilterButton();
}

function nextPaint() {
  return new Promise(resolve => {
    if (window.requestAnimationFrame) {
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
    }
    else setTimeout(resolve, 0);
  });
}

function delay(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function showContentLoading(text = t("readDir")) {
  contentLoadingTextEl.textContent = text;
  contentLoadingEl.style.top = contentEl.scrollTop + "px";
  contentLoadingEl.hidden = false;
  contentEl.classList.add("loading");
  updateButtons();
}

// Synchronous work blocks timers. Check elapsed time before the next phase.
function showProcessingIfSlow(start) {
  if (performance.now() - start < LOADING_DISPLAY_DELAY) return false;
  showContentLoading(t("processing"));
  return true;
}

function startListLoading(path, text) {
  loadingPath = path;
  // Actions dim the list immediately. Only navigation and manual refresh wait.
  if (text || !contentLoadingEl.hidden) return showContentLoading(text);
  updateButtons();
  if (!modalBackgroundLocked) directoryLoadingTimer = setTimeout(showContentLoading, LOADING_DISPLAY_DELAY);
}

function hideContentLoading() {
  clearTimeout(directoryLoadingTimer);
  directoryLoadingTimer = 0;
  if (contentLoadingEl.hidden && loadingPath) return;
  contentEl.classList.toggle("loading", modalBackgroundLocked);
  contentLoadingEl.hidden = true;
  updateButtons();
}

async function request(path, params, options) {
  const qs = new URLSearchParams(params || {});
  const fetchOptions = Object.assign({ method: "POST" }, options || {});
  const checkRemote = path.indexOf("/api/smb/") !== 0 && path.indexOf("/api/storage/") !== 0 && path !== "/api/space";
  let fields = params;
  if (checkRemote) {
    await ensureRemotePaths(params);
    if (fetchOptions.body && fetchOptions.headers &&
        fetchOptions.headers["Content-Type"] === "application/x-www-form-urlencoded") {
      fields = {};
      new URLSearchParams(fetchOptions.body).forEach((value, key) => { fields[key] = value; });
      await ensureRemotePaths(fields);
    }
  }
  const response = await fetch(path + (qs.toString() ? "?" + qs.toString() : ""), fetchOptions).catch(error => {
    if (error.name !== "AbortError") error.code = "backend_unreachable";
    throw error;
  });
  if (!response.ok) {
    const data = await response.json();
    let target = fields && (fields.path || fields.destination || fields.dst || fields.paths);
    if (path === "/api/storage/connect") target = new URLSearchParams(fetchOptions.body).get("address");
    if (fields && target && fields.name) {
      target = pathJoin(path === "/api/rename" ? parentPath(target) : target, fields.name);
    }
    const count = fields && (fields.count || (fields.paths && fields.paths.split("\n").length));
    const error = new Error(backendErrorText(data.error_code, data.error_arg, data.error, target, count));
    error.code = data.error_code;
    error.detail = data.error_arg;
    // Recheck browser credentials on the next operation after a backend restart/error.
    if (checkRemote) {
      for (const root of Object.keys(remoteReady)) delete remoteReady[root];
    }
    throw error;
  }
  return response;
}

async function api(path, params, options) {
  const data = await (await request(path, params, options)).json();
  if (!data.ok) throw new Error(backendErrorText(data.error_code, data.error_arg, data.error));
  return data;
}

async function apiForm(path, params, options) {
  const fetchOptions = Object.assign({
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(params || {}).toString()
  }, options || {});
  return api(path, null, fetchOptions);
}

function decodeFsText(text) {
  text = String(text || "");
  if (typeof TextDecoder === "undefined" || typeof Uint8Array === "undefined") return text;

  let out = "";
  let bytes = [];
  let raw = "";
  let changed = false;

  function flushBytes() {
    if (!bytes.length) return;
    const decoded = decodeFsBytes(bytes, raw);
    if (decoded !== raw) changed = true;
    out += decoded;
    bytes = [];
    raw = "";
  }

  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code >= 0x80 && code <= 0xff) {
      bytes.push(code & 0xff);
      raw += text.charAt(i);
      continue;
    }
    flushBytes();
    out += text.charAt(i);
  }
  flushBytes();
  return changed ? out : text;
}

function decodeFsBytes(bytes, fallback) {
  const data = new Uint8Array(bytes);
  if (isUtf8Bytes(data)) {
    try {
      return new TextDecoder("utf-8").decode(data);
    } catch (err) {
      return fallback;
    }
  }
  try {
    return new TextDecoder("gbk").decode(data);
  } catch (err) {
    try {
      return new TextDecoder("gb18030").decode(data);
    } catch (err2) {
      return fallback;
    }
  }
}

function isUtf8Bytes(bytes) {
  for (let i = 0; i < bytes.length;) {
    const c = bytes[i];
    let n = 0;
    let cp = 0;

    if (c < 0x80) {
      i++;
      continue;
    }
    if ((c & 0xe0) === 0xc0) {
      n = 2;
      cp = c & 0x1f;
    } else if ((c & 0xf0) === 0xe0) {
      n = 3;
      cp = c & 0x0f;
    } else if ((c & 0xf8) === 0xf0) {
      n = 4;
      cp = c & 0x07;
    } else {
      return false;
    }
    if (i + n > bytes.length) return false;
    for (let j = 1; j < n; j++) {
      const t = bytes[i + j];
      if ((t & 0xc0) !== 0x80) return false;
      cp = (cp << 6) | (t & 0x3f);
    }
    if ((n === 2 && cp < 0x80) ||
        (n === 3 && cp < 0x800) ||
        (n === 4 && (cp < 0x10000 || cp > 0x10ffff)) ||
        (cp >= 0xd800 && cp <= 0xdfff)) return false;
    i += n;
  }
  return true;
}

function displayName(item) {
  return item.displayName || decodeFsText(item.name);
}

function displayPath(path) {
  if (isEncodedRemotePath(path)) {
    try { return decodeURIComponent(path); } catch (err) {}
  }
  return decodeFsText(path);
}

function renderEndOfPath(element, path) {
  element.textContent = path;
  if (element.scrollWidth <= element.clientWidth) return;

  let low = 0;
  let high = path.length;
  while (low < high) {
    const count = Math.ceil((low + high) / 2);
    element.textContent = "..." + path.slice(path.length - count);
    if (element.scrollWidth <= element.clientWidth) low = count;
    else high = count - 1;
  }
  element.textContent = "..." + path.slice(path.length - low);
}

function renderAddressPath() {
  const path = displayPath(cwd);
  pathEl.title = path;
  renderEndOfPath(pathEl, path);
  updateWorkspacePath(path);
}

async function fetchText(path, params) {
  const response = await request(path, params, { method: "GET" });
  return {
    text: await response.text(),
    version: response.headers.get("X-Text-Version") || ""
  };
}

function formatSize(size) {
  return formatBytes(size, true);
}

const UNIT_PREFIXES = ["", "K", "M", "G", "T", "P", "E"];

function formatBytes(size, decimals) {
  let value = Number(size || 0);
  let unit = 0;
  while (value >= 1024 && unit < UNIT_PREFIXES.length - 1) {
    value /= 1024;
    unit++;
  }
  if (!unit) return value + " B";
  return (decimals ? value.toFixed(2) : Math.round(value)) + " " + UNIT_PREFIXES[unit] + "B";
}

function formatTime(seconds) {
  if (!seconds) return "";
  const date = new Date(seconds * 1000);
  const year = date.getFullYear();
  const month = date.getMonth() + 1;
  const day = date.getDate();
  const time = [date.getHours(), date.getMinutes(), date.getSeconds()]
    .map(value => value < 10 ? "0" + value : value).join(":");
  return document.documentElement.lang === "en" ?
    month + "/" + day + "/" + year + " " + time :
    year + "/" + month + "/" + day + " " + time;
}

function formatSpeed(bytes) {
  return formatSize(bytes) + "/s";
}

function formatDuration(seconds) {
  if (!isFinite(seconds) || seconds < 0) return "--";
  seconds = Math.ceil(seconds);
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const secs = seconds % 60;
  if (hours) return t("durationHours", { hours, minutes });
  if (minutes) return t("durationMinutes", { minutes, seconds: secs });
  return t("durationSeconds", { seconds: secs });
}

function averageEta(task, done, total) {
  if (!total || !done || done >= total) return "--";
  const eta = Number(task.eta || 0);
  return eta > 0 ? formatDuration(eta) : "--";
}

function taskElapsed(task) {
  if (!task || !Object.prototype.hasOwnProperty.call(task, "total_elapsed")) return "--";
  return formatDuration(Number(task.total_elapsed || 0));
}

function opLabel(op) {
  return { copy: t("copy"), move: t("move"), delete: t("delete"), chmod: t("permissionsTitle"), download: t("download"), upload: t("upload"), extract: t("extract"), pkg_install: t("installPackage") }[op] || op;
}

function taskOpLabel(op) {
  return { copy: t("copying"), move: t("moving"), delete: t("deleting"), chmod: t("changingPermissions"), download: t("downloading"), upload: t("uploading"), extract: t("extracting"), pkg_install: t("installPackage") }[op] || op;
}

function isPlayStationBrowser() {
  return /PlayStation/i.test(navigator.userAgent || "");
}

function stateLabel(state) {
  return { queued: t("queued"), running: t("running"), done: t("done"), failed: t("failed"), canceled: t("canceled") }[state] || state;
}

function isTerminalTask(task) {
  return ["done", "failed", "canceled"].includes(task.state);
}

function trackTask(id, op, fromClipboard, clearClipboardOnDone) {
  pendingTask = null;
  trackedTask = {
    id,
    op,
    fromClipboard: Boolean(fromClipboard),
    clearClipboardOnDone: Boolean(clearClipboardOnDone),
    cancelRequested: false,
    state: "queued"
  };
}

function requestTaskCancel(id) {
  if (trackedTask && trackedTask.id === id) {
    trackedTask.cancelRequested = true;
    if (trackedTask.op === "download") downloadQueue = [];
  }
}

function clearTrackedTask() {
  if (trackedTask && trackedTask.fromClipboard) {
    try { sessionStorage.removeItem(PASTE_TASK_KEY); } catch (err) {}
  }
  if (trackedTask && trackedTask.op === "download" && downloadFrame) {
    downloadFrame.parentNode.removeChild(downloadFrame);
    downloadFrame = null;
  }
  if (trackedTask && trackedTask.op === "upload" && uploadXhr) uploadXhr.abort();
  trackedTask = null;
}

function clearClipboardAfterPaste() {
  clipboard = null;
  renderClipboard();
}

function taskFailureMessage(task) {
  const code = task.error_code;
  const current = task.src_count > 1 && task.current === task.src ? "" : task.current;
  let error = backendErrorText(code, task.error_arg, task.error || task.current, current, task.src_count);
  if (code === "no_space" || code === "archive_no_space") {
    error = withErrorPath(error, task.dst, task.src_count, errorPath(task.src));
  }
  if (code === "pkg_install_failed") error = withErrorPath(error, task.src);
  if ((!code || code === "upload_failed") && task.error && task.error !== "client disconnected" &&
      task.error !== "pthread_create failed") {
    error = withErrorPath(error, current, task.src_count);
  }
  return t("taskFailed", { label: opLabel(task.op), error });
}

function handleTerminalTask(task) {
  if (task.op === "extract" && task.state === "failed" &&
      task.error_code === "archive_overwrite_required" && trackedTask &&
      trackedTask.id === task.id && trackedTask.extractRequest) {
    const request = trackedTask.extractRequest;
    const password = trackedTask.extractPassword;
    const passwordPrompted = trackedTask.extractPasswordPrompted;
    clearTrackedTask();
    if (confirm(t("extractOverwriteConfirm", {
      names: task.error || ""
    }))) {
      startExtractRequest(request, password, true, passwordPrompted);
      return true;
    }
    return false;
  }
  if (task.op === "extract" && task.state === "failed" &&
      task.error_code === "archive_password_required" && trackedTask &&
      trackedTask.id === task.id && trackedTask.extractRequest &&
      !trackedTask.extractPasswordPrompted) {
    const request = trackedTask.extractRequest;
    const overwrite = trackedTask.extractOverwrite;
    clearTrackedTask();
    const password = prompt(t("archivePasswordPrompt"),
      readSavedArchivePassword());
    if (password !== null && password.length) {
      saveArchivePassword(password);
      startExtractRequest(request, password, overwrite, true);
      return true;
    }
    return false;
  }
  if (task.state === "failed") {
    if (task.op === "download") downloadQueue = [];
    if (task.op !== "pkg_install") clearTrackedTask();
    const message = taskFailureMessage(task);
    setStatus(message);
    alert(message);
    return false;
  }
  if (task.op === "pkg_install") return false;
  if (task.state === "canceled") {
    if (task.op === "download") downloadQueue = [];
    clearTrackedTask();
    setStatus(t("taskCanceled", { label: opLabel(task.op) }));
    return false;
  }
  if (task.state === "done") {
    if (trackedTask && trackedTask.id === task.id &&
        (trackedTask.fromClipboard || trackedTask.clearClipboardOnDone)) clearClipboardAfterPaste();
    clearTrackedTask();
    setStatus(t("actionDone", { label: opLabel(task.op) }));
  }
  return false;
}

function setStatus(text) {
  statusEl.textContent = text;
}

function setBusy(value) {
  busy = value;
  if (loadingPath || modalBackgroundLocked || !overlayEl.hidden) updateButtons();
  else if (busy) showContentLoading(t("processing"));
  else hideContentLoading();
}

function setModalBackgroundLocked(value) {
  modalBackgroundLocked = value;
  contentEl.classList.toggle("loading", value || !contentLoadingEl.hidden);
  if (value) clearHoverPath();
  updateButtons();
}

function backgroundInteractionLocked() {
  return Boolean(modalBackgroundLocked || busy || loadingPath ||
    contentEl.classList.contains("loading"));
}

function showTaskOverlay() {
  if (!overlayEl.hidden) return;
  overlayEl.hidden = false;
  busy = true;
  if (contentLoadingEl.hidden) updateButtons();
  else hideContentLoading();
}

function hideTaskOverlay() {
  pendingTask = null;
  tasksEl.textContent = "";
  overlayEl.hidden = true;
  if (localActionBusy) updateButtons();
  else setBusy(false);
}

function showActionFailed(label, error) {
  const message = t("actionFailed", { label, error });
  setStatus(message);
  alert(message);
}

function readSavedPath() {
  try {
    return browsePath(localStorage.getItem(LAST_PATH_KEY)) || "/";
  } catch (err) {
    return "/";
  }
}

function readSavedArchivePassword() {
  try {
    return localStorage.getItem(ARCHIVE_PASSWORD_KEY) || "";
  } catch (err) {
    return "";
  }
}

function saveArchivePassword(password) {
  try {
    localStorage.setItem(ARCHIVE_PASSWORD_KEY, password);
  } catch (err) {
  }
}

function historyPath() {
  let path = window.location.hash.slice(1);
  if (!path) return "";
  if (path[0] === "/" || isSmbPath(path)) {
    path = path.replace(/%([\da-f]{2})/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
  }
  return browsePath(path) || "/data";
}

function escapePathByte(character) {
  const code = character.charCodeAt(0);
  return code > 255 ? encodeURIComponent(character) : "%" + code.toString(16).toUpperCase().padStart(2, "0");
}

function historyHash(path) {
  // Local and SMB paths carry one character per filesystem byte in API JSON.
  // FTP and WebDAV already have escaped components, including FTP's leading %2F.
  return "#" + (isEncodedRemotePath(path) ? path : path.replace(/[^\w.~:/-]/gu, escapePathByte));
}

function writeHistoryPath(path, replace, allowDuplicate) {
  if (!window.history || !history.pushState) return;
  const hash = historyHash(path || "/");
  if (!allowDuplicate && window.location.hash === hash) return;
  const depth = (history.state && history.state.wfmDepth) || 0;
  const state = { path: path || "/", wfmDepth: depth };
  if (replace && history.replaceState) history.replaceState(state, "", hash);
  else {
    state.wfmDepth++;
    history.pushState(state, "", hash);
  }
}

function pathHistoryChain(path) {
  const clean = String(path || "/").replace(/\/+$/, "") || "/";
  if (isRemotePath(clean)) {
    let current = remoteRoot(clean);
    const segments = clean.slice(current.length).split("/").filter(Boolean);
    const chain = [current];
    for (let i = 0; i < segments.length; i++) {
      current += "/" + segments[i];
      chain.push(current);
    }
    return chain;
  }
  const parts = clean.split("/");
  const chain = ["/"];
  let current = "";
  for (let i = 1; i < parts.length; i++) {
    if (!parts[i]) continue;
    current += "/" + parts[i];
    chain.push(current);
  }
  return chain;
}

function seedHistoryPath(path) {
  if (!window.history || !history.pushState || !history.replaceState) return;
  const chain = pathHistoryChain(path);
  writeHistoryPath(chain[0], true);
  // Keep one same-page Back entry at the share root, including after a reload.
  if (isRemotePath(chain[0])) writeHistoryPath(chain[0], false, true);
  for (let i = 1; i < chain.length; i++) {
    writeHistoryPath(chain[i], false);
  }
}

function historyBlocked() {
  return Boolean(busy || loadingPath || !overlayEl.hidden || !smbManagerOverlayEl.hidden ||
    !contentLoadingEl.hidden || contentEl.classList.contains("loading") ||
    !textEditorOverlayEl.hidden || !imagePreviewOverlayEl.hidden ||
    !pkgInfoOverlayEl.hidden || !permissionOverlayEl.hidden ||
    !extractOverlayEl.hidden || !aboutOverlayEl.hidden);
}

function savePath(path) {
  try {
    localStorage.setItem(LAST_PATH_KEY, path || "/");
  } catch (err) {
  }
}

function readSavedSort() {
  try {
    const value = localStorage.getItem(SORT_KEY) || "";
    const parts = value.split(":");
    if (value === "none") {
      sortKey = "";
      sortDir = "none";
    } else if (SORT_KEYS[parts[0]] && (parts[1] === "asc" || parts[1] === "desc")) {
      sortKey = parts[0];
      sortDir = parts[1];
    }
  } catch (err) {
  }
}

function saveSort() {
  try {
    localStorage.setItem(SORT_KEY, sortDir === "none" ? "none" : sortKey + ":" + sortDir);
  } catch (err) {
  }
}

function fitSpaceOptions() {
  const select = document.getElementById("spaceSelect");
  if (!select || !select.clientWidth) return;
  const style = getComputedStyle(select);
  if (!spaceTextContext) spaceTextContext = document.createElement("canvas").getContext("2d");
  const context = spaceTextContext;
  context.font = style.font || style.fontSize + " " + style.fontFamily;
  // Let very narrow headers wrap the controls rather than clip capacity text.
  if (window.innerWidth <= 640) {
    let minimum = 0;
    for (const option of select.options) {
      const text = option.spaceName === undefined ? option.textContent : option.namePrefix + "…" + option.spaceSuffix;
      minimum = Math.max(minimum, context.measureText(text).width);
    }
    const padding = parseFloat(style.paddingLeft) + parseFloat(style.paddingRight) + 32 +
      parseFloat(style.marginLeft);
    spaceInfoEl.style.minWidth = Math.min(Math.ceil(minimum + padding), spaceInfoEl.parentNode.clientWidth) + "px";
  } else {
    spaceInfoEl.style.minWidth = "";
  }
  // Reserve padding and the native dropdown arrow; keep capacity text intact.
  const width = select.clientWidth - parseFloat(style.paddingLeft) -
    parseFloat(style.paddingRight) - 20;
  const selected = select.options[select.selectedIndex];
  let text = selected ? selected.textContent : "";
  if (selected && selected.spaceName !== undefined) {
    const name = Array.from(selected.spaceName);
    if (context.measureText(text).width > width) {
      let suffix = selected.spaceSuffix;
      if (selected.readOnlySuffix && context.measureText("…" + suffix).width > width) {
        suffix = selected.readOnlySuffix;
      }
      while (name.length && context.measureText(selected.namePrefix + name.join("") + "…" + suffix).width > width) {
        name.pop();
      }
      text = selected.namePrefix + name.join("") + "…" + suffix;
    }
  }
  spaceInfoEl.querySelector(".space-value").textContent = text;
  select.title = selected ? selected.title : "";
}

async function refreshSpaces(rescan, mode) {
  const path = cwd;
  try {
    const data = await api("/api/space", rescan ? { path, rescan: "1" } : { path });
    if (path !== cwd) return;
    const spaces = data.spaces || [];
    const previousConnections = remoteConnections;
    storagePaths = spaces.filter(item => item.custom || isRemotePath(item.path));
    remoteConnections = storagePaths.filter(item => isRemotePath(item.path));
    for (const previous of previousConnections) {
      const next = remoteConnections.find(item => item.path === previous.path);
      if (!next) forgetRemotePassword(previous.path);
      else if (next.user !== previous.user || next.domain !== previous.domain) delete remoteReady[previous.path];
    }
    updateSpecialStoragePaths(spaces);
    const select = document.createElement("select");
    select.id = "spaceSelect";
    select.className = "space-select";
    select.setAttribute("aria-label", t("disks"));
    select.disabled = spaceNavigationLocked();
    let currentIndex = -1;
    let internalIndex = -1;
    for (const item of spaces) {
      const option = document.createElement("option");
      option.value = item.path || "";
      const remote = isRemotePath(item.path);
      const name = remote ? displayPath(item.path).replace(/\/+$/, "").split("/").pop() :
        item.label_key ? t(item.label_key, { name: item.label || "" }) : displayPath(item.path || item.label);
      const label = remote ? remoteProtocol(item.path) + " " + name : name;
      const readOnlySuffix = item.read_only ? t("diskReadOnly") : "";
      const unknownCapacity = remote ?
        (isSmbPath(item.path) ? "diskSpaceUnknown" : "remoteCapacityUnknown") : "diskSpacePending";
      const suffix = item.available === false ?
        t("diskUnavailable", { name: "" }) :
        item.custom && !remote ? "" :
        item.available === null ? t(unknownCapacity, { name: "" }) :
        t("diskSpace", { name: "", free: formatBytes(item.free, false),
          total: formatBytes(item.total, false) });
      option.disk = {item, label, suffix: suffix + readOnlySuffix};
      option.textContent = label + suffix + readOnlySuffix;
      if (remote || item.custom || item.read_only) {
        option.spaceName = name;
        option.namePrefix = remote ? remoteProtocol(item.path) + " " : "";
        option.spaceSuffix = suffix + readOnlySuffix;
        option.readOnlySuffix = readOnlySuffix;
      }
      option.title = displayPath(item.path) + " " + option.textContent;
      if (item.read_only_code) option.title += "\n" + backendErrorText(item.read_only_code);
      if (item.label_key === "storageInternal") internalIndex = select.options.length;
      if ((!item.custom || remote) && item.current &&
          (currentIndex < 0 || option.value.length >= select.options[currentIndex].value.length)) {
        currentIndex = select.options.length;
      }
      select.appendChild(option);
    }
    if (currentIndex < 0 && cwd.charAt(0) === "/") {
      currentIndex = internalIndex;
      // PS5 keeps empty mount points after removal. Resolve them before seeding Back history.
      if (mode === "initial" && internalIndex >= 0 &&
          (/^\/mnt\/(?:usb[0-7]|ext[01])(?:\/|$)/.test(path) || isNtfsPath(path))) {
        cwd = select.options[internalIndex].value;
      }
    }
    select.selectedIndex = currentIndex;
    // A local bookmark displays its parent disk but keeps its own place when stepping.
    if (ps5Shortcuts) select.stepIndex = spaces.findIndex(item => item.path === cwd);
    select.addEventListener("change", async () => {
      if (!select.value || spaceNavigationLocked()) {
        select.selectedIndex = currentIndex;
        fitSpaceOptions();
        return;
      }
      const path = select.value;
      if (path.charAt(0) === "/" && storagePaths.some(item => item.path === path)) {
        select.selectedIndex = currentIndex;
      }
      const ok = await load(path, undefined, false, true, "seed");
      if (!ok) select.selectedIndex = currentIndex;
      fitSpaceOptions();
    });
    spaceInfoEl.innerHTML = "";
    spaceInfoEl.classList.toggle("space-steps", !!ps5Shortcuts && select.length > 1);
    if (select.options.length) {
      spaceInfoEl.appendChild(select);
      const value = document.createElement("span");
      value.className = "space-value";
      value.setAttribute("aria-hidden", "true");
      spaceInfoEl.appendChild(value);
      fitSpaceOptions();
    }
    updateLocations(select);
    renderAddressPath();
    if (previousConnections.some(item => remoteContainsPath(item.path, path)) &&
        !remoteConnections.some(item => remoteContainsPath(item.path, path))) {
      if (loadingPath) return true;
      if (!spaceNavigationLocked()) await load("/", undefined, true, true, "replace");
    }
  } catch (err) {
    renderAddressPath();
    if (mode === "manage") throw err;
  }
}

function spaceNavigationLocked() {
  return backgroundInteractionLocked() || !contentLoadingEl.hidden;
}

function* remotePasswordPaths(path) {
  // Try the current key first. Only scan for legacy aliases on a miss or removal.
  yield path;
  const paths = new Set(Object.keys(remotePasswords));
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && key.indexOf(REMOTE_PASSWORD_KEY) === 0) paths.add(key.slice(REMOTE_PASSWORD_KEY.length));
    }
  } catch (err) {}
  const canonical = normalizeRemotePath(path);
  for (const alias of paths) {
    if (alias !== path && normalizeRemotePath(alias) === canonical) yield alias;
  }
}

function readRemotePassword(item) {
  for (const path of remotePasswordPaths(item.path)) {
    let value = remotePasswords[path];
    if (!value) {
      try { value = JSON.parse(localStorage.getItem(REMOTE_PASSWORD_KEY + path)); } catch (err) {}
    }
    if (value && value.user === item.user && value.domain === item.domain && typeof value.password === "string") {
      if (path !== item.path && saveRemotePassword(item, value.password, true)) {
        delete remotePasswords[path];
        try { localStorage.removeItem(REMOTE_PASSWORD_KEY + path); } catch (err) {}
      }
      return value.password;
    }
  }
  return null;
}

function saveRemotePassword(item, password, migrating = false) {
  const value = { user: item.user, domain: item.domain, password: password };
  remotePasswords[item.path] = value;
  try {
    localStorage.setItem(REMOTE_PASSWORD_KEY + item.path, JSON.stringify(value));
    return true;
  } catch (err) {
    if (password && !migrating) alert(t("remotePasswordNotSaved"));
    return false;
  }
}

function forgetRemotePassword(path) {
  for (const saved of remotePasswordPaths(path)) {
    delete remotePasswords[saved];
    delete remoteReady[saved];
    try { localStorage.removeItem(REMOTE_PASSWORD_KEY + saved); } catch (err) {}
  }
}

function askRemotePassword(path) {
  const password = prompt(t("smbPasswordPrompt", { path: displayPath(path) }), "");
  if (typeof password !== "string" || !password.length) {
    const error = new Error(t("smbPasswordCanceled"));
    error.code = "smb_password_canceled";
    throw error;
  }
  return password;
}

async function unlockRemote(item) {
  const saved = readRemotePassword(item);
  let password = saved;
  const guest = /^(guest|anonymous)$/i.test(item.user || "Guest");
  if (password === null && !guest) password = askRemotePassword(item.path);
  let data;
  try {
    data = await apiForm("/api/storage/connect", { address: item.path, password: password || "" });
  } catch (err) {
    if (err.code !== "smb_password_required" && err.code !== "remote_password_required") throw err;
    if (password !== null) {
      forgetRemotePassword(item.path);
      throw err;
    }
    password = askRemotePassword(item.path);
    data = await apiForm("/api/storage/connect", { address: item.path, password });
  }
  if (saved === null) saveRemotePassword(data, password || "");
}

async function ensureRemotePaths(values) {
  const paths = [];
  for (const key of Object.keys(values || {})) {
    const value = values[key];
    if (typeof value === "string") paths.push.apply(paths, value.split("\n").filter(isRemotePath));
  }
  if (!paths.length) return;
  if (!remoteConnections.length) {
    const data = await api("/api/space");
    remoteConnections = (data.spaces || []).filter(item => isRemotePath(item.path));
  }
  for (const path of paths) {
    const item = remoteConnectionForPath(path);
    if (!item) continue;
    if (!remoteReady[item.path]) remoteReady[item.path] = unlockRemote(item);
    try { await remoteReady[item.path]; }
    catch (err) { delete remoteReady[item.path]; throw err; }
  }
}

function remoteConnectionForPath(path) {
  return remoteConnections.filter(item => remoteContainsPath(item.path, path))
    .sort((a, b) => b.path.length - a.path.length)[0];
}

function isSmbPath(path) {
  return /^smb:\/\//.test(path);
}

function isRemotePath(path) {
  return /^(?:smb|ftp|webdav|dav|http):\/\//.test(path);
}

function isEncodedRemotePath(path) {
  return isRemotePath(path) && !isSmbPath(path);
}

function isNtfsPath(path) {
  return /^\/mnt\/ntfs\d+p\d+(?:\/|$)/.test(path);
}

function isVirtualStoragePath(path) {
  return isRemotePath(path) || isNtfsPath(path);
}

function defaultRemotePort(protocol) {
  return protocol === "smb" ? 445 : protocol === "ftp" ? 21 : 80;
}

function normalizeRemotePath(path) {
  return path.replace(/^(smb|ftp|webdav|dav|http):\/\/([^/]+)/, (match, scheme, authority) => {
    const protocol = scheme === "http" || scheme === "dav" ? "webdav" : scheme;
    const at = authority.lastIndexOf("@");
    const server = authority.slice(at + 1).toLowerCase().replace(/:(\d+)$/, (suffix, port) =>
      Number(port) === defaultRemotePort(protocol) ? "" : suffix);
    return protocol + "://" + authority.slice(0, at + 1) + server;
  });
}

function browsePath(path) {
  if (typeof path !== "string") return "";
  const canonical = normalizeRemotePath(path);
  return canonical.charAt(0) === "/" || remoteRoot(canonical) ? canonical : "";
}

function remoteProtocol(path) {
  return isSmbPath(path) ? "SMB" : /^ftp:/.test(path) ? "FTP" : "WebDAV";
}

function remoteRoot(path) {
  const match = /^(?:smb:\/\/[^/\s]+\/[^/]+|(?:ftp|webdav|dav|http):\/\/[^/\s]+)(?=\/|$)/.exec(path);
  if (!match) return "";
  if (isSmbPath(path)) return match[0];
  const roots = remoteConnections.filter(item => remoteContainsPath(item.path, path))
    .sort((a, b) => a.path.length - b.path.length);
  return roots.length ? roots[0].path : match[0];
}

function remoteContainsPath(root, path) {
  return path === root || path.indexOf(root + "/") === 0;
}

function pathLogin(fields) {
  if (fields.protocol.value === "local") return "local";
  const port = fields.port.value.trim();
  return [fields.protocol.value, fields.host.value.trim().toLowerCase(),
    port ? Number(port) : defaultRemotePort(fields.protocol.value), fields.username.value.trim()].join("\n");
}

// Keep copied credentials out of the form and localStorage until the new path is saved.
const copiedPasswords = new WeakMap();

function pathPasswordSource(row, login) {
  const source = row.pathItem ? row : copiedPasswords.get(row);
  return source && source.login === login ? source : null;
}

function pathRowPassword(row, login) {
  const fields = row.elements;
  if (fields.protocol.value === "local") return "";
  if (fields.password.value) return fields.password.value;
  const source = pathPasswordSource(row, login || pathLogin(fields));
  if (!source) return "";
  return row.pathItem ? readRemotePassword(row.pathItem) || "" : source.password;
}

function setPathProtocol(row) {
  const fields = row.elements;
  const protocol = fields.protocol.value;
  fields.host.lastValid = fields.host.value;
  fields.port.lastValid = fields.port.value;
  row.classList.toggle("local", protocol === "local");
  fields.port.placeholder = defaultRemotePort(protocol);
  fields.username.placeholder = protocol === "ftp" ? "anonymous" : protocol === "smb" ? "Guest" : t("pathOptional");
  fields.directory.placeholder = protocol === "local" ? "/data/homebrew" :
    protocol === "smb" ? t("smbDirectoryHint") : "/";
  updatePathRow(row);
}

function onPathInput(event) {
  const field = event.target;
  if (field.tagName !== "INPUT" || event.isComposing) return;
  // Reject the entire edit so an invalid paste cannot silently target another server.
  if (field.name === "host" || field.name === "port") {
    const invalid = field.name === "host" ? /[^a-z0-9._:\[\]-]/i : /\D/;
    if (invalid.test(field.value)) field.value = field.lastValid;
    else field.lastValid = field.value;
  }
  updatePathRow(field.form);
}

function updatePathRow(row, keepShares) {
  const fields = row.elements;
  const login = pathLogin(fields);
  const source = pathPasswordSource(row, login);
  fields.password.placeholder = source && (!row.pathItem || row.hasPassword) ? "••••••••" : t("pathOptional");
  if (!keepShares && !fields.share.hidden) {
    fields.share.hidden = true;
    fields.share.options.length = 0;
    fields.directory.hidden = false;
  }
  const action = pathActionLabel(fields);
  if (!localActionBusy && fields.apply.textContent !== action) fields.apply.textContent = action;
  const directory = fields.directory.value.trim() || fields.directory.defaultValue;
  const loginChanged = row.login !== login && (login !== "local" || !!row.pathItem);
  const dirty = loginChanged || directory !== row.initialDirectory ||
    (login !== "local" && !!fields.password.value && (!row.hasPassword || fields.password.value !== readRemotePassword(row.pathItem)));
  row.classList.toggle("dirty", dirty);
  fields.apply.disabled = !dirty || smbManagerBusy();
}

function fillPathRow(row, item) {
  row.pathItem = item;
  const fields = row.elements;
  const path = displayPath(item.path);
  const remote = /^(\w+):\/\/(\[[^\]]+\]|[^/:]+)(?::(\d+))?(.*)$/.exec(path);
  row.hasPassword = !!remote && !!readRemotePassword(item);
  fields.protocol.value = remote ? remote[1] : "local";
  if (remote) {
    fields.host.value = remote[2];
    fields.port.value = remote[3] || "";
    if (remote[1] !== "smb" || item.domain || item.user !== "Guest" || row.hasPassword) {
      fields.username.value = (item.domain ? decodeFsText(item.domain) + "\\" : "") + decodeFsText(item.user);
    }
  }
  fields.directory.value = remote ? remote[4] || fields.directory.defaultValue : path;
  fields.discard.textContent = t("removeSmb");
  row.login = pathLogin(fields);
  row.initialDirectory = fields.directory.value.trim();
  setPathProtocol(row);
}

function createPathRow() {
  const row = pathTemplate.cloneNode(true);
  row.removeAttribute("id");
  row.hidden = false;
  return row;
}

function addPathRow(source) {
  const draft = createPathRow();
  const fields = draft.elements;
  draft.login = pathLogin(fields);
  draft.initialDirectory = fields.directory.defaultValue;
  if (source) {
    for (const name of ["protocol", "host", "port", "username", "directory"]) {
      fields[name].value = source.elements[name].value;
    }
    const login = pathLogin(source.elements);
    const password = pathRowPassword(source, login);
    if (password) copiedPasswords.set(draft, { login, password });
  }
  setPathProtocol(draft);
  pathRows.insertBefore(draft, source ? source.nextSibling : null);
  updatePathButtons(true);
  if (!source) smbConnectionListEl.scrollTop = smbConnectionListEl.scrollHeight;
  (source ? fields.directory : fields.protocol).focus();
}

function showStorageError(key, error, path) {
  if (error.code === "storage_config_read_failed" || error.code === "storage_config_save_failed" ||
      error.code === "storage_order_changed") return alert(error.message);
  const reason = backendErrorText(error.code, isPlayStationBrowser() ? "" : error.detail, error.message, path)
    .replace(/[:：]\s*$/, "");
  alert(t(key, { error: reason }));
}

async function openSmbManager(addedPath) {
  if (spaceNavigationLocked() || openingPaths) return;
  // Adding a favorite already refreshed the paths. Otherwise fetch before showing the panel.
  if (typeof addedPath !== "string") {
    const path = cwd;
    openingPaths = true;
    try { await refreshSpaces(false, "manage"); }
    catch (err) { alert(err.message); return; }
    finally { openingPaths = false; }
    if (cwd !== path || spaceNavigationLocked()) return;
  }
  let addedRow;
  for (const item of storagePaths) {
    const row = createPathRow();
    fillPathRow(row, item);
    pathRows.appendChild(row);
    if (item.path === addedPath) addedRow = row;
  }
  smbManagerOverlayEl.hidden = false;
  setModalBackgroundLocked(true);
  updatePathButtons(true);
  smbConnectionListEl.scrollTop = addedRow ?
    addedRow.getBoundingClientRect().top - pathRows.getBoundingClientRect().top : 0;
  smbManagerAddBtn.focus();
}

function closeSmbManager() {
  if (localActionBusy) return;
  if (pathRows.querySelector(".dirty") && confirm(t("unsavedPathsConfirm")) !== true) return;
  pathRows.textContent = "";
  smbManagerOverlayEl.hidden = true;
  setModalBackgroundLocked(false);
  manageSmbBtn.focus();
}

function setPathActionBusy(value) {
  localActionBusy = value;
  setBusy(value);
}

function smbManagerBusy() {
  return Boolean(localActionBusy || busy || loadingPath || !contentLoadingEl.hidden);
}

function updatePathButtons(rowsChanged) {
  const locked = smbManagerBusy();
  smbManagerCloseBtn.disabled = localActionBusy;
  if (!rowsChanged && smbManagerAddBtn.disabled === locked) return;
  smbManagerAddBtn.disabled = locked;
  for (const field of pathRows.querySelectorAll("input, select, button")) {
    field.disabled = locked || (field.name === "apply" && !field.form.classList.contains("dirty")) ||
      (field.name === "moveUp" && !field.form.previousElementSibling) ||
      (field.name === "moveDown" && !field.form.nextElementSibling);
  }
}

async function movePathRow(button) {
  if (smbManagerBusy() || button.disabled) return;
  const row = button.form;
  const up = button.name === "moveUp";
  const first = up ? row.previousElementSibling : row;
  const second = first.nextElementSibling;
  const top = row.getBoundingClientRect().top;
  // Drafts get their position when saved. Only crossing another saved row changes disk order.
  const persist = first.pathItem && second.pathItem;
  if (persist) setPathActionBusy(true);
  try {
    if (persist) {
      await apiForm("/api/storage/order", { first: first.pathItem.path, second: second.pathItem.path });
      await refreshSpaces();
    }
    pathRows.insertBefore(second, first);
  } catch (err) {
    showStorageError("storageSaveFailed", err);
    return;
  } finally {
    if (persist) setPathActionBusy(false);
    else updatePathButtons(true);
  }
  if (!button.disabled) button.focus();
  const delta = row.getBoundingClientRect().top - top;
  smbConnectionListEl.scrollTop += delta;
}

async function removePathRow(row) {
  if (smbManagerBusy()) return;
  if (!row.pathItem) {
    if (row.classList.contains("dirty") && confirm(t("discardPathConfirm")) !== true) return;
    row.remove();
    updatePathButtons(true);
    smbManagerAddBtn.focus();
    return;
  }
  const path = row.pathItem.path;
  if (confirm(t("smbRemoveConfirm", { path: displayPath(path) })) !== true) return;
  try {
    setPathActionBusy(true);
    await apiForm("/api/storage/remove", { path });
    row.remove();
    if (isRemotePath(path)) {
      forgetRemotePassword(path);
      if (remoteContainsPath(path, cwd)) await load("/", undefined, true, true, "replace");
    }
    await refreshSpaces();
  } catch (err) {
    showStorageError("smbRemoveFailed", err, path);
  } finally {
    setPathActionBusy(false);
    smbManagerAddBtn.focus();
  }
}

function shouldListShares(pathFields) {
  return pathFields.protocol.value === "smb" && /^\/*$/.test(pathFields.directory.value.trim());
}

function pathActionLabel(fields) {
  return t(shouldListShares(fields) ? "smbListShares" : "save");
}

function chooseSmbShare(select, shares) {
  if (!shares.length) throw new Error(t("smbNoShares"));
  select.setAttribute("aria-label", t("smbChooseShare"));
  select.options.length = 0;
  for (const rawName of shares) {
    const name = decodeFsText(rawName);
    select.add(new Option(name, "/" + name));
  }
  select.add(new Option(t("smbManualPath"), "manual"));
  select.selectedIndex = 0;
  select.form.elements.directory.hidden = true;
  select.hidden = false;
  applySmbShare(select);
}

function applySmbShare(select) {
  const directory = select.form.elements.directory;
  const manual = select.value === "manual";
  if (!manual) directory.value = select.value;
  updatePathRow(select.form, !manual);
  if (manual) directory.focus();
}

async function saveStoragePath(address, password, originalPath, before) {
  const fields = { address, password };
  if (originalPath !== undefined) fields.replace = originalPath;
  if (before) fields.before = before;
  const data = await apiForm("/api/storage/add", fields);
  if (data.duplicate) alert(t("storagePathExists"));
  if (originalPath && originalPath !== data.path && isRemotePath(originalPath)) forgetRemotePassword(originalPath);
  if (isRemotePath(data.path)) saveRemotePassword(data, password);
  await refreshSpaces();
  // Refresh invalidates the previous login, even when only the account changed.
  if (remoteConnections.some(item => item.path === data.path && item.user === data.user && item.domain === data.domain)) {
    remoteReady[data.path] = Promise.resolve();
  }
  return data;
}

async function actionFavorite(item) {
  if (item.type !== "d" || spaceNavigationLocked() ||
      confirm(t("favoriteConfirm", { path: displayPath(item.path) })) !== true) return;
  setPathActionBusy(true);
  let savedPath;
  try {
    let address = isEncodedRemotePath(item.path) ? item.path : displayPath(item.path);
    let password = "";
    if (isRemotePath(item.path)) {
      await ensureRemotePaths({ path: item.path });
      const connection = remoteConnectionForPath(item.path);
      if (connection) {
        const user = (connection.domain ? encodeURIComponent(decodeFsText(connection.domain)) + ";" : "") +
          encodeURIComponent(decodeFsText(connection.user || (isSmbPath(item.path) ? "Guest" : "")));
        if (user) address = address.replace(/^([a-z]+:\/\/)/, "$1" + user + "@");
        password = readRemotePassword(connection) || "";
      }
    }
    const data = await saveStoragePath(address, password);
    savedPath = data.path;
  } catch (err) {
    if (err.code !== "smb_password_canceled") showStorageError("storageAddFailed", err, item.path);
    return;
  } finally {
    setPathActionBusy(false);
  }
  await openSmbManager(savedPath);
}

function pathFormAddress(pathFields, password) {
  const protocol = pathFields.protocol.value;
  let directory = pathFields.directory.value.trim();
  if (protocol === "local") {
    if (directory[0] !== "/") throw new Error(t("pathAbsolute"));
    return directory;
  }
  let host = pathFields.host.value.trim();
  if (/^[0-9a-f:]*:[0-9a-f:]*:[0-9a-f:.]*$/i.test(host)) host = "[" + host + "]";
  if (host === pathFields.host.defaultValue || !/^(?:[a-z0-9._-]+|\[[0-9a-f:.]+\])$/i.test(host)) {
    throw new Error(t("pathInvalidHost"));
  }
  const port = pathFields.port.value.trim();
  if (port && (!/^\d+$/.test(port) || Number(port) < 1 || Number(port) > 65535)) {
    throw new Error(t("pathInvalidPort"));
  }
  const user = pathFields.username.value.trim();
  if (!user && password) throw new Error(t("pathMissingUser"));
  // SMB accepts DOMAIN\user in the form and DOMAIN;user in the existing URL API.
  const account = protocol === "smb" ? user.split(/[\\;]/).map(encodeURIComponent).join(";") : encodeURIComponent(user);
  const base = protocol + "://" + (account ? account + "@" : "") + host + (port ? ":" + Number(port) : "");
  if (protocol === "smb") {
    directory = directory.replace(/^\/+/, "");
    return directory ? base + "/" + directory : base;
  }
  if (!directory || directory === "/") return base;
  // Preserve separators, including FTP's double slash for an absolute path.
  return base + (directory[0] === "/" ? "" : "/") + directory.split("/").map(encodeURIComponent).join("/");
}

async function savePathRow(row) {
  if (smbManagerBusy()) return;
  const fields = row.elements;
  const previous = row.pathItem;
  const protocol = fields.protocol.value;
  let address;
  let focus = fields.apply;
  setPathActionBusy(true);
  const listShares = shouldListShares(fields);
  fields.apply.textContent = t(listShares ? "smbListingShares" : "savingText");
  try {
    const password = pathRowPassword(row);
    address = pathFormAddress(fields, password);
    if (listShares) {
      const listing = await apiForm("/api/smb/shares", { address, password });
      chooseSmbShare(fields.share, listing.shares);
      focus = fields.share;
      return;
    }
    let next = previous ? null : row.nextElementSibling;
    while (next && !next.pathItem) next = next.nextElementSibling;
    const data = await saveStoragePath(address, password, previous ? previous.path : "", next && next.pathItem.path);
    row.reset();
    copiedPasswords.delete(row);
    fillPathRow(row, data);
    focus = smbManagerAddBtn;
    if (!previous || (isRemotePath(previous.path) && remoteContainsPath(previous.path, cwd))) {
      await load(data.path, undefined, true, true, "seed");
    }
  } catch (err) {
    if (listShares) {
      updatePathRow(row);
      focus = fields.directory;
    }
    showStorageError(protocol === "smb" ? "smbConnectFailed" : "storageSaveFailed", err, address);
  } finally {
    fields.apply.textContent = pathActionLabel(fields);
    setPathActionBusy(false);
    focus.focus();
  }
}

function updateSpecialStoragePaths(spaces) {
  const next = {};
  let hasMnt = false;
  for (let i = 0; i < spaces.length; i++) {
    const path = spaces[i].path || "";
    if (!spaces[i].custom && /^\/mnt\/(?:usb|ext)[0-9]+$/.test(path)) {
      next[path] = true;
      hasMnt = true;
    }
  }

  const changed = hasMnt !== hasSpecialMntStorage ||
    Object.keys(next).join("\n") !== Object.keys(specialStoragePaths).join("\n");
  specialStoragePaths = next;
  hasSpecialMntStorage = hasMnt;
  if (changed && entries.length) render();
}

function visibleEntries() {
  if (!nameFilter) return entries;
  const query = nameFilter.toLowerCase();
  return entries.filter(item => displayName(item).toLowerCase().includes(query));
}

function selectedEntries() {
  return selected.size ? entries.filter(item => selected.has(item.path)) : [];
}

function pathJoin(dir, name) {
  if (isEncodedRemotePath(dir)) {
    name = encodeURIComponent(decodeFsText(name)).replace(/[!'()*]/g, escapePathByte);
  }
  return dir === "/" ? "/" + name : dir.replace(/\/+$/, "") + "/" + name;
}

function pathIsSameOrChild(parent, child) {
  parent = String(parent || "").replace(/\/+$/, "") || "/";
  child = String(child || "").replace(/\/+$/, "") || "/";
  return child === parent || (parent !== "/" && child.indexOf(parent + "/") === 0);
}

function isEditableText(item) {
  return item.type === "-" &&
    /\.(txt|json|xml|ini|cfg|conf|md|log|lua|js|css|html?|c|h|cpp|hpp|sh|csv|ya?ml|shn)$/i.test(item.name);
}

function isPreviewableImage(item) {
  return item.type === "-" && /\.(png|jpe?g|gif|bmp|webp)$/i.test(item.name);
}

function isPkgPackage(item) {
  return item.type === "-" && /\.pkg$/i.test(item.name);
}

function isElfFile(item) {
  return item.type === "-" && /\.elf$/i.test(item.name);
}

function isSupportedArchive(item) {
  if (item.type !== "-") return false;
  const part = /\.part(\d+)\.rar$/i.exec(item.name);
  if (part) return Number(part[1]) === 1;
  return ARCHIVE_FILE_RE.test(item.name);
}

function archiveFolderName(item) {
  let name = displayName(item);
  name = name.replace(/\.part\d+\.rar$/i, "");
  name = name.replace(/\.001$/i, "");
  name = name.replace(ARCHIVE_COMPOUND_SUFFIX_RE, "");
  name = name.replace(ARCHIVE_SIMPLE_SUFFIX_RE, "");
  return name || displayName(item);
}

function isSpecialDirectory(item) {
  if (item.type !== "d") return false;
  if (item.path === "/data") return true;
  if (item.path === "/mnt") return hasSpecialMntStorage;
  return Boolean(specialStoragePaths[item.path]);
}

const fileTypes = {};

function initFileTypes() {
  const labels = {
    folder: t("dir"), pkg: "PKG", elf: "ELF", archive: t("archiveFile"),
    image: t("image"), file: t("textFile"), generic: t("file")
  };
  // Preserve the localized column order without comparing labels on every sort.
  Object.keys(labels).sort((a, b) => compareText(labels[a], labels[b])).forEach((icon, order) => {
    fileTypes[icon] = { icon, label: labels[icon], order };
  });
}

function itemType(item) {
  if (!item.fileType) {
    item.fileType = item.type === "d" ? fileTypes.folder :
      isPkgPackage(item) ? fileTypes.pkg :
      isElfFile(item) ? fileTypes.elf :
      isSupportedArchive(item) ? fileTypes.archive :
      isPreviewableImage(item) ? fileTypes.image :
      isEditableText(item) ? fileTypes.file : fileTypes.generic;
  }
  return item.fileType;
}

async function queuePkgInstall(items) {
  if (busy || loadingPath || !items.length) return;
  if (items.length > 1 && confirm(t("pkgBatchInstallConfirm", { count: items.length })) !== true) return;
  try {
    localActionBusy = true;
    setBusy(true);
    setStatus(t("pkgInstalling", { name: itemTitle(items) }));
    await apiForm("/api/install-pkg", {
      paths: items.map(item => item.path).join("\n")
    });
    clearSelection();
    setStatus(t("pkgInstallStarted", { name: itemTitle(items) }));
    await pollTasks();
  } catch (err) {
    showActionFailed(t("installPackage"), err.message);
  } finally {
    localActionBusy = false;
    if (overlayEl.hidden) setBusy(false);
  }
}

function installPkg(item) {
  return queuePkgInstall([item]);
}

function actionInstallSelectedPkgs() {
  return queuePkgInstall(selectedEntries().filter(isPkgPackage));
}

function launchElf(item) {
  if (!confirm(t("elfLaunchConfirm", { name: displayName(item) }))) return;
  runImmediateAction(t("launchElf"), () => apiForm("/api/launch-elf", {
    path: item.path
  }), false);
}

function openImagePreview(item) {
  if (busy) return;
  setModalBackgroundLocked(true);
  imagePreviewNameEl.textContent = displayName(item);
  imagePreviewNameEl.title = displayName(item);
  imagePreviewEl.src = "/fs?path=" + encodeURIComponent(item.path);
  imagePreviewOverlayEl.hidden = false;
  imagePreviewCloseBtn.focus();
}

function closeImagePreview() {
  imagePreviewOverlayEl.hidden = true;
  imagePreviewNameEl.textContent = "";
  imagePreviewNameEl.title = "";
  imagePreviewEl.removeAttribute("src");
  setModalBackgroundLocked(false);
}

function closeAbout() {
  aboutOverlayEl.hidden = true;
  setModalBackgroundLocked(false);
  versionEl.focus();
}

function addPkgInfoRow(name, value) {
  if (value === undefined || value === null || String(value) === "") return;
  const row = document.createElement("div");
  row.className = "pkg-info-row";
  const key = document.createElement("div");
  key.className = "pkg-info-key";
  key.textContent = name;
  const text = document.createElement("div");
  text.className = "pkg-info-value";
  text.textContent = String(value);
  appendChildren(row, key, text);
  pkgInfoFieldsEl.appendChild(row);
}

function pkgHex(value) {
  return "0x" + ("00000000" + (Number(value || 0) >>> 0).toString(16).toUpperCase()).slice(-8);
}

async function openPkgInfo(item) {
  if (busy || loadingPath) return;
  const requestId = ++pkgInfoRequestId;
  pkgInfoItem = item;
  setModalBackgroundLocked(true);
  pkgInfoFieldsEl.innerHTML = "";
  pkgInfoImageEl.src = "/icon-pkg.png";
  pkgInfoInstallBtn.disabled = true;
  setStatus(t("pkgInfoLoading"));
  try {
    const data = await api("/api/pkg-info", { path: item.path }, { method: "GET" });
    if (requestId !== pkgInfoRequestId || pkgInfoItem !== item) return;
    pkgInfoFieldsEl.innerHTML = "";
    const platform = data.platform === "PS5" ? "PS5" : "PS4";
    pkgInfoTitleEl.textContent = platform + " " + t("pkgInfoTitle");
    const fields = data.fields || [];
    const priority = [
      "TITLE", "titleName", "TITLE_ID", "titleId",
      "VERSION", "masterVersion", "APP_VER", "contentVersion"
    ];
    const shown = {};
    for (const name of priority) {
      const field = fields.find(item => item.name === name);
      if (field) {
        addPkgInfoRow(field.name, field.value);
        shown[name] = true;
      }
    }
    addPkgInfoRow("PKG_SIZE", formatBytes(data.size, true));
    for (const field of fields) {
      if (!shown[field.name]) addPkgInfoRow(field.name, field.value);
    }
    if (!fields.some(field => field.name === "CONTENT_ID" || field.name === "contentId")) {
      addPkgInfoRow("PKG_CONTENT_ID", data.content_id);
    }
    addPkgInfoRow("PKG_CONTENT_TYPE", pkgHex(data.content_type));
    addPkgInfoRow("PKG_CONTENT_FLAGS", pkgHex(data.content_flags));
    if (data.has_icon) {
      pkgInfoImageEl.src = "/api/pkg-icon?path=" + encodeURIComponent(item.path) +
        "&mtime=" + encodeURIComponent(item.mtime || 0);
    }
    pkgInfoInstallBtn.disabled = false;
    pkgInfoOverlayEl.hidden = false;
    pkgInfoFieldsEl.scrollTop = 0;
    pkgInfoInstallBtn.focus();
    await nextPaint();
    if (requestId === pkgInfoRequestId) pkgInfoFieldsEl.scrollTop = 0;
  } catch (err) {
    if (requestId !== pkgInfoRequestId) return;
    pkgInfoItem = null;
    pkgInfoFieldsEl.innerHTML = "";
    setModalBackgroundLocked(false);
    showActionFailed(t("pkgInfoTitle"), err.message);
  }
}

function closePkgInfo() {
  pkgInfoRequestId++;
  pkgInfoOverlayEl.hidden = true;
  pkgInfoItem = null;
  pkgInfoTitleEl.textContent = t("pkgInfoTitle");
  pkgInfoFieldsEl.innerHTML = "";
  pkgInfoImageEl.src = "/icon-pkg.png";
  pkgInfoInstallBtn.disabled = true;
  setModalBackgroundLocked(false);
}

function installPkgFromInfo() {
  const item = pkgInfoItem;
  if (!item || pkgInfoInstallBtn.disabled) return;
  closePkgInfo();
  installPkg(item);
}

function permissionModeText(mode) {
  const octal = (Number(mode || 0) & 0x1ff).toString(8);
  return "0" + ("000" + octal).slice(-3);
}

function validPermissionMode(value) {
  return /^0[0-7]{3}$/.test(String(value || ""));
}

function syncPermissionChecks(value) {
  if (!validPermissionMode(value)) return;
  const mode = parseInt(value, 8);
  const bits = [0x100, 0x080, 0x040, 0x020, 0x010, 0x008, 0x004, 0x002, 0x001];
  for (let i = 0; i < permissionChecks.length; i++) {
    permissionChecks[i].checked = Boolean(mode & bits[i]);
  }
}

function syncPermissionMode() {
  const bits = [0x100, 0x080, 0x040, 0x020, 0x010, 0x008, 0x004, 0x002, 0x001];
  let mode = 0;
  for (let i = 0; i < permissionChecks.length; i++) {
    if (permissionChecks[i].checked) mode |= bits[i];
  }
  permissionModeEl.value = permissionModeText(mode);
}

function validatePermissionMode() {
  if (validPermissionMode(permissionModeEl.value)) {
    syncPermissionChecks(permissionModeEl.value);
    return true;
  }
  alert(t("permissionInvalid"));
  permissionModeEl.value = permissionModeText(permissionItems.length ? permissionItems[0].mode : 0);
  syncPermissionChecks(permissionModeEl.value);
  permissionModeEl.focus();
  permissionModeEl.select();
  return false;
}

function setPermissionBusy(value) {
  permissionBusy = value;
  permissionModeEl.disabled = value;
  permissionRecursiveEl.disabled = value;
  permissionCancelBtn.disabled = value;
  permissionApplyBtn.disabled = value;
  for (const checkbox of permissionChecks) checkbox.disabled = value;
}

function openPermissionDialog(item) {
  if (busy || loadingPath || permissionBusy) return;
  const items = selected.has(item.path) ? selectedEntries() : [item];
  setModalBackgroundLocked(true);
  permissionItems = items;
  renderDialogItems(permissionPathEl, items);
  permissionModeEl.value = permissionModeText(item.mode);
  permissionOriginal = permissionModeEl.value;
  permissionRecursiveOptionEl.hidden = !items.some(entry => entry.type === "d");
  permissionRecursiveEl.checked = true;
  syncPermissionChecks(permissionModeEl.value);
  setPermissionBusy(false);
  permissionOverlayEl.hidden = false;
  renderSinglePermissionPath();
  permissionModeEl.focus();
  permissionModeEl.select();
}

function closePermissionDialog() {
  if (permissionBusy) return;
  permissionOverlayEl.hidden = true;
  permissionItems = [];
  permissionOriginal = "";
  permissionPathEl.textContent = "";
  permissionPathEl.title = "";
  permissionRecursiveOptionEl.hidden = true;
  setModalBackgroundLocked(false);
}

function requestClosePermissionDialog() {
  if (permissionBusy) return;
  if (validPermissionMode(permissionModeEl.value) &&
      (permissionModeEl.value !== permissionOriginal ||
       (!permissionRecursiveOptionEl.hidden && !permissionRecursiveEl.checked)) &&
      !confirm(t("unsavedPermissionConfirm"))) return;
  closePermissionDialog();
}

function extractFolderDisplayName(item) {
  const name = archiveFolderName(item);
  return name.length <= EXTRACT_NAME_LIMIT ? name :
    name.slice(0, EXTRACT_NAME_LIMIT - 3) + "...";
}

function extractFolderList(items) {
  const names = items.map(archiveFolderName).join(", ");
  if (names.length <= EXTRACT_NAME_LIMIT) return names;
  return t("extractFolderListMore", {
    folders: names.slice(0, EXTRACT_NAME_LIMIT)
  });
}

function syncExtractDestination(focusCustom) {
  extractCustomPathEl.disabled = !extractCustomEl.checked;
  if (focusCustom && extractCustomEl.checked) {
    extractCustomPathEl.focus();
    extractCustomPathEl.select();
  }
}

function renderSingleExtractPath() {
  if (!extractOverlayEl.hidden) renderSingleDialogPath(extractPathEl, extractItems);
}

function openExtractDialogForItems(items) {
  if (busy || loadingPath || !items.length) return;
  if (isVirtualStoragePath(cwd) || items.some(item => isVirtualStoragePath(item.path))) {
    showActionFailed(t("extract"), t("smbLocalOperation"));
    return;
  }

  setModalBackgroundLocked(true);
  extractItems = items.slice();
  renderDialogItems(extractPathEl, items);
  if (items.length === 1) {
    extractSeparateTextEl.textContent = t("extractToFolder", {
      name: extractFolderDisplayName(items[0])
    });
    extractCustomTextEl.textContent = t("extractToCustom");
  } else {
    extractSeparateTextEl.textContent = t("extractSeparateFolders", {
      folders: extractFolderList(items)
    });
    extractCustomTextEl.textContent = t("extractToCustomSeparate");
  }
  extractSeparateEl.checked = true;
  extractCustomPathEl.value = items.length === 1 ?
    pathJoin(displayPath(cwd), archiveFolderName(items[0])) : displayPath(cwd);
  syncExtractDestination(false);
  extractOverlayEl.hidden = false;
  renderSingleExtractPath();
  extractApplyBtn.focus();
}

function actionExtractSelected() {
  openExtractDialogForItems(selectedEntries().filter(isSupportedArchive));
}

function closeExtractDialog() {
  extractOverlayEl.hidden = true;
  extractItems = [];
  extractPathEl.textContent = "";
  extractPathEl.title = "";
  extractCustomPathEl.value = "";
  setModalBackgroundLocked(false);
}

async function startExtractRequest(request, password, overwrite, passwordPrompted) {
  const payload = Object.assign({}, request);
  if (password !== undefined) payload.password = password;
  payload.overwrite = overwrite ? "1" : "0";
  const paths = request.paths.split("\n");
  showPendingOverlay("extract", paths[0], paths.length);
  setStatus(t("extractStarting"));
  try {
    const data = await apiForm("/api/extract", payload);
    trackTask(data.task_id, "extract", false);
    trackedTask.extractRequest = request;
    trackedTask.extractPassword = password;
    trackedTask.extractOverwrite = Boolean(overwrite);
    trackedTask.extractPasswordPrompted = Boolean(passwordPrompted);
    clearSelection(false);
    setStatus(t("taskCreated", { label: t("extract") }));
    await pollTasks();
  } catch (err) {
    hideTaskOverlay();
    showActionFailed(t("extract"), err.message);
  }
}

function submitExtractDialog() {
  if (!extractItems.length) return;
  if (extractCustomEl.checked && !extractCustomPathEl.value.trim()) {
    extractCustomPathEl.focus();
    return;
  }
  const items = extractItems.slice();
  const useCustom = extractCustomEl.checked;
  const request = {
    paths: items.map(item => item.path).join("\n"),
    destination: useCustom ? extractCustomPathEl.value.trim() : cwd,
    separate: extractSeparateEl.checked || (useCustom && items.length > 1) ? "1" : "0"
  };
  if (isVirtualStoragePath(request.destination)) {
    showActionFailed(t("extract"), t("smbLocalOperation"));
    return;
  }
  closeExtractDialog();
  startExtractRequest(request);
}

async function applyPermissionMode() {
  if (permissionBusy || !permissionItems.length || !validatePermissionMode()) return;
  const items = permissionItems.slice();
  const mode = permissionModeEl.value;
  setPermissionBusy(true);
  permissionOverlayEl.hidden = true;
  showPendingOverlay("chmod", items[0].path, items.length);
  setStatus(t("permissionChanging"));
  try {
    const data = await apiForm("/api/chmod", {
      paths: items.map(item => item.path).join("\n"),
      mode,
      recursive: items.some(item => item.type === "d") && permissionRecursiveEl.checked ? "1" : "0"
    });
    setPermissionBusy(false);
    closePermissionDialog();
    trackTask(data.task_id, "chmod", false);
    clearSelection(false);
    setStatus(t("taskCreated", { label: t("permissionsTitle") }));
    await pollTasks();
  } catch (err) {
    hideTaskOverlay();
    permissionOverlayEl.hidden = false;
    setPermissionBusy(false);
    const message = t("permissionChangeFailed", { error: err.message });
    setStatus(message);
    alert(message);
    permissionModeEl.focus();
  }
}

function setTextEditorBusy(status) {
  textEditorBusy = Boolean(status);
  textEditorEl.disabled = textEditorBusy;
  textEditorCloseBtn.disabled = textEditorBusy;
  textEditorSaveBtn.disabled = textEditorBusy;
  textEditorSaveBtn.textContent = t(status || "save");
}

async function closeTextEditor() {
  if (textEditorBusy) return;
  // A newly created empty file already exists even if the user discards edits.
  if (textEditorChanged) {
    setTextEditorBusy("readDir");
    await load(cwd, false, true);
    setTextEditorBusy();
    textEditorChanged = false;
  }
  textEditorOverlayEl.hidden = true;
  setModalBackgroundLocked(false);
  textEditorPath = null;
  textEditorVersion = null;
  textEditorOriginal = "";
  textEditorEl.value = "";
}

function requestCloseTextEditor() {
  if (textEditorBusy) return;
  if (textEditorEl.value !== textEditorOriginal &&
      !confirm(t("unsavedSaveConfirm"))) return;
  return closeTextEditor();
}

function showTextEditor(item, text, version) {
  setModalBackgroundLocked(true);
  textEditorPath = item.path;
  textEditorVersion = version;
  textEditorPathEl.textContent = displayPath(item.path);
  textEditorPathEl.title = displayPath(item.path);
  textEditorEl.value = text;
  textEditorOriginal = textEditorEl.value;
  textEditorOverlayEl.hidden = false;
  setTextEditorBusy();
  textEditorEl.focus();
}

async function openTextEditor(item) {
  if (busy || textEditorBusy) return;
  setModalBackgroundLocked(true);
  textEditorPath = item.path;
  textEditorVersion = null;
  textEditorOriginal = "";
  textEditorPathEl.textContent = displayPath(item.path);
  textEditorPathEl.title = displayPath(item.path);
  textEditorEl.value = "";
  textEditorOverlayEl.hidden = false;
  setTextEditorBusy("loadingText");
  try {
    const data = await fetchText("/api/text", { path: item.path });
    showTextEditor(item, data.text, data.version);
  } catch (err) {
    setTextEditorBusy();
    const message = t("openTextFailed", { error: err.message });
    setStatus(message);
    alert(message);
    await closeTextEditor();
  }
}

async function saveTextEditor() {
  if (textEditorBusy || !textEditorPath || !textEditorVersion) return;
  if (textEditorEl.value === textEditorOriginal) {
    await closeTextEditor();
    return;
  }
  const path = textEditorPath;
  setTextEditorBusy("savingText");
  try {
    await api("/api/text/save", { path, version: textEditorVersion }, {
      body: textEditorEl.value,
      headers: { "Content-Type": "text/plain; charset=utf-8" }
    });
    textEditorChanged = true;
    setTextEditorBusy();
    await closeTextEditor();
    setStatus(t("textSaved"));
  } catch (err) {
    setTextEditorBusy();
    const message = t("saveTextFailed", { error: err.message });
    setStatus(message);
    alert(message);
  }
}

async function actionNewText() {
  if (busy || loadingPath) return;
  const dir = cwd;
  const input = prompt(t("newTextPrompt"));
  if (input === null) return;
  const name = input.trim();
  if (!name) return;

  startListLoading(dir, t("creatingText"));
  try {
    setStatus(t("creatingText"));
    const data = await api("/api/text/create", { path: dir, name });
    textEditorChanged = true;
    showTextEditor(data, "", data.version);
  } catch (err) {
    const message = t("createTextFailed", { error: err.message });
    setStatus(message);
    alert(message);
  } finally {
    loadingPath = null;
    hideContentLoading();
  }
}

function resetScrollTop() {
  const apply = () => {
    contentEl.scrollTop = 0;
    document.documentElement.scrollTop = 0;
    document.body.scrollTop = 0;
    window.scrollTo(0, 0);
  };
  apply();
  setTimeout(apply, 0);
  if (window.requestAnimationFrame) requestAnimationFrame(apply);
}

function revealPathInList(path) {
  if (listWindow) {
    const index = listWindow.items.findIndex(item => item.path === path);
    if (index < 0) return;
    contentEl.scrollTop = index * listWindow.height;
    updateListWindow();
  }
  const row = filesEl.querySelector("tr[data-path=\"" + cssEscape(path) + "\"]");
  if (!row) return;

  const top = row.offsetTop;
  const maxScroll = contentEl.scrollHeight - contentEl.clientHeight;
  if (maxScroll <= 0) return;
  const target = top - Math.floor((contentEl.clientHeight - row.offsetHeight) / 2);
  contentEl.scrollTop = Math.max(0, Math.min(maxScroll, target));
}

function clipboardTitle() {
  if (!clipboard || clipboard.items.length === 0) return "";
  return itemTitle(clipboard.items);
}

function itemTitle(items) {
  if (!items.length) return "";
  return items.length === 1 ? displayName(items[0]) : t("selectedItems", { name: displayName(items[0]), count: items.length });
}

function itemListTitle(items, limit) {
  if (!items.length) return "";
  if (items.length === 1) return displayName(items[0]);
  const shown = items.slice(0, limit).map(displayName).join(", ");
  return items.length > limit ? t("selectedItems", { name: shown, count: items.length }) : shown;
}

function renderSingleDialogPath(container, items) {
  if (items.length !== 1) return;
  const namesEl = container.querySelector(".permission-path-names");
  if (namesEl) renderEndOfPath(namesEl, displayPath(items[0].path));
}

function renderDialogItems(container, items) {
  const names = items.length === 1 ? displayPath(items[0].path) :
    items.map(displayName).join(", ");
  const count = items.length > 1 ? t("permissionObjectCount", { count: items.length }) : "";
  const namesEl = document.createElement("span");
  namesEl.className = "permission-path-names";
  namesEl.textContent = names;
  container.innerHTML = "";
  container.appendChild(namesEl);
  if (count) {
    const countEl = document.createElement("span");
    countEl.className = "permission-path-count";
    countEl.textContent = count;
    container.appendChild(countEl);
  }
  container.title = count ? names + " " + count : names;
}

function renderSinglePermissionPath() {
  if (!permissionOverlayEl.hidden) renderSingleDialogPath(permissionPathEl, permissionItems);
}

function compareText(a, b) {
  return String(a || "").localeCompare(String(b || ""));
}

function entrySize(item) {
  if (item.type !== "d") return Number(item.size || 0);
  const button = folderSizeButtons.get(item.path);
  return button ? button.folderBytes : undefined;
}

function compareEntries(a, b) {
  if (sortDir === "none") {
    if (a.type === "d" && b.type !== "d") return -1;
    if (a.type !== "d" && b.type === "d") return 1;
    let defaultResult = compareText(displayName(a), displayName(b));
    if (!defaultResult) defaultResult = compareText(a.path, b.path);
    return defaultResult;
  }

  let result = 0;
  if (sortKey === "name") result = compareText(displayName(a), displayName(b));
  else if (sortKey === "type") result = itemType(a).order - itemType(b).order;
  else if (sortKey === "size") {
    const aSize = entrySize(a);
    const bSize = entrySize(b);
    result = aSize === undefined || bSize === undefined ?
      Number(aSize !== undefined) - Number(bSize !== undefined) : aSize - bSize;
  }
  else if (sortKey === "mtime") result = Number(a.mtime || 0) - Number(b.mtime || 0);
  else if (sortKey === "mode") result = Number(a.mode || 0) - Number(b.mode || 0);

  if (!result) result = compareText(displayName(a), displayName(b));
  if (!result) result = compareText(a.path, b.path);
  return sortDir === "desc" ? -result : result;
}

function itemCountSuffix(items) {
  if (items.length <= 1) return "";
  const text = t("selectedItems", { name: "", count: items.length });
  return text.replace(/^\s+/, "");
}

function pathName(path) {
  const clean = displayPath(String(path || "")).replace(/\/+$/, "");
  const pos = clean.lastIndexOf("/");
  return pos >= 0 ? clean.slice(pos + 1) || "/" : clean;
}

function taskSubject(task) {
  const count = Number(task.src_count || 0);
  return count > 1 ? t("countItems", { count }) : pathName(task.src);
}

function renderTaskName(el, task) {
  const target = taskSubject(task);
  const op = document.createElement("span");
  op.className = "task-name-op";
  op.textContent = taskOpLabel(task.op);
  const subject = document.createElement("span");
  subject.className = "task-name-subject";
  subject.textContent = target;
  subject.title = target;
  appendChildren(el, op, subject);
}

function setActionAvailability(button, locked, unavailable) {
  button.disabled = locked || unavailable;
  button.classList.toggle("action-unavailable", unavailable);
}

function renderClipboard() {
  const hasClipboard = Boolean(clipboard && clipboard.items.length);
  const locked = backgroundInteractionLocked();
  pasteBtn.hidden = !hasClipboard;
  clearClipboardBtn.hidden = !hasClipboard;
  if (ps5Shortcuts) {
    bindShortcut("F7", hasClipboard ? pasteBtn : fileButtons.copy);
    bindShortcut("F8", hasClipboard ? clearClipboardBtn : fileButtons.move);
  }
  if (!hasClipboard) {
    pasteVerbEl.textContent = t("paste");
    pasteNameEl.textContent = "";
    pasteCountEl.textContent = "";
    pasteBtn.title = "";
    pasteBtn.disabled = true;
    clearClipboardBtn.disabled = true;
    return;
  }

  const title = clipboardTitle();
  pasteVerbEl.textContent = clipboard.op === "move" ? t("move") : t("paste");
  pasteNameEl.textContent = clipboard.items.length === 1 ? title : displayName(clipboard.items[0]);
  pasteCountEl.textContent = itemCountSuffix(clipboard.items);
  pasteBtn.title = t("pasteTitle", { label: clipboard.op === "move" ? t("move") : t("paste"), name: title, path: cwd });
  pasteBtn.disabled = locked;
  clearClipboardBtn.disabled = locked;
}

function renderInstallPkgButton(items, locked) {
  const pkgs = items.filter(isPkgPackage);
  installPkgBtn.hidden = pkgs.length === 0;
  if (!pkgs.length) {
    installPkgBtn.title = "";
    installPkgBtn.disabled = true;
    return;
  }
  const title = itemTitle(pkgs);
  installPkgBtn.title = t("installPackage") + ": " + title;
  installPkgBtn.disabled = locked;
}

function renderExtractButton(items, locked) {
  const archives = items.filter(isSupportedArchive);
  extractBtn.hidden = archives.length === 0;
  if (!archives.length) {
    extractBtn.title = "";
    extractBtn.disabled = true;
    return;
  }
  extractBtn.title = t("extract") + ": " + itemTitle(archives);
  extractBtn.disabled = locked;
}

function singleSelected() {
  const items = selectedEntries();
  return items.length === 1 ? items[0] : null;
}

function updateSelectionButtons(locked = backgroundInteractionLocked()) {
  const items = selectedEntries();
  for (const op in fileButtons) {
    const canUsePointer = ps5Shortcuts && !clipboard && (op === "copy" || op === "move");
    setActionAvailability(fileButtons[op], locked, op === "rename" ? items.length !== 1 : !items.length && !canUsePointer);
  }
  const visibleCount = visibleEntries().length;
  updateWorkspaceCount(visibleCount, items.length, locked);
  selectAllEl.checked = visibleCount > 0 && items.length === visibleCount;
  selectAllEl.indeterminate = items.length > 0 && items.length < visibleCount;
  renderInstallPkgButton(items, locked);
  renderExtractButton(items, locked);
}

function updateButtons() {
  const locked = backgroundInteractionLocked();
  if (locked) squareChecked = null;
  const shell = document.querySelector(".shell");
  shell.classList.toggle("interaction-locked", locked);
  shell.classList.toggle("quiet-loading", locked && contentLoadingEl.hidden && overlayEl.hidden && !modalBackgroundLocked);
  shell.classList.toggle("modal-open", modalBackgroundLocked || !overlayEl.hidden);
  versionEl.disabled = locked;
  const navigationLocked = spaceNavigationLocked();
  manageSmbBtn.disabled = navigationLocked;
  if (!smbManagerOverlayEl.hidden) updatePathButtons();
  for (const select of spaceInfoEl.querySelectorAll(".space-select")) {
    select.disabled = navigationLocked;
  }
  refreshBtn.disabled = locked;
  uploadBtn.disabled = locked;
  uploadMenuBtn.disabled = locked;
  uploadFolderBtn.disabled = locked;
  if (locked && !uploadOptionsEl.hidden) setUploadMenu(false);
  document.getElementById("mkdirBtn").disabled = locked;
  newTextBtn.disabled = locked;
  const virtualStorage = isVirtualStoragePath(cwd);
  for (const button of filesEl.querySelectorAll(".row-action, .mode-action, .size-action:not(.measured), .row-tool")) {
    if (button.classList.contains("mode-action")) setActionAvailability(button, locked, virtualStorage);
    else button.disabled = locked;
  }
  for (const checkbox of filesEl.querySelectorAll(".select-cell input")) checkbox.disabled = locked;
  selectAllEl.disabled = locked;
  nameFilterBtn.disabled = locked;
  setActionAvailability(parentBtn, locked, parentPath(cwd) === cwd);
  exitBtn.disabled = locked;
  fullscreenBtn.disabled = locked;
  updateSelectionButtons(locked);
  renderClipboard();
}

function updateSortHeaders() {
  const headers = document.querySelectorAll("th[data-sort]");
  for (const th of headers) {
    const key = th.getAttribute("data-sort");
    th.classList.remove("sorted-asc");
    th.classList.remove("sorted-desc");
    th.setAttribute("aria-sort", key === sortKey && sortDir !== "none" ?
      (sortDir === "asc" ? "ascending" : "descending") : "none");
    if (key === sortKey && sortDir !== "none") th.classList.add(sortDir === "asc" ? "sorted-asc" : "sorted-desc");
  }
}

async function updateListRows(prepare, update) {
  clearHoverPath();
  selectionAnchor = null;
  squareChecked = null;
  const start = performance.now();
  prepare();
  const useLoading = showProcessingIfSlow(start);
  try {
    if (useLoading) await nextPaint();
    update();
  } finally {
    if (useLoading) hideContentLoading();
    else updateSelectionButtons();
  }
}

async function setSort(key) {
  if (busy || loadingPath) return;
  if (!SORT_KEYS[key]) return;
  if (sortKey !== key || sortDir === "none") {
    sortKey = key;
    sortDir = "asc";
  } else if (sortDir === "asc") {
    sortDir = "desc";
  } else {
    sortKey = "";
    sortDir = "none";
  }
  saveSort();
  updateSortHeaders();
  return updateListRows(() => entries.sort(compareEntries), renderSortedRows);
}

function renderSortedRows() {
  if (listWindow) return render();
  // Keep the existing controls and any in-flight folder size requests.
  const rows = new Map();
  for (const row of filesEl.rows) rows.set(row.fileItem, row);
  let next = filesEl.firstElementChild;
  for (const item of entries) {
    const row = rows.get(item);
    if (!row) continue; // Filtered out.
    if (row === next) next = row.nextElementSibling;
    else filesEl.insertBefore(row, next);
  }
}

function focusRow(row) {
  const path = row.fileItem.path;
  if (focusedPath === path) return;
  focusedPath = path;
  const old = filesEl.querySelector("tr.focused");
  if (old) old.classList.remove("focused");
  row.classList.add("focused");
}

function hoverRow(target) {
  if (backgroundInteractionLocked()) return;
  const row = findRowFromTarget(target);
  if (ps5Shortcuts && squareChecked === null && row && !row.classList.contains("show-checkbox")) {
    row.classList.toggle("square-hint", !row.cells[0].contains(target));
  }
  if (hoveredRow === row) return;
  const previous = hoveredRow;
  clearHoverPath();
  hoveredRow = row;
  if (hoveredRow) {
    fillRowTools(hoveredRow);
    hoveredRow.classList.add("hovered");
    if (squareChecked !== null) applySquareSelection(row, previous);
  }
}

function clearHoverPath() {
  if (hoveredRow) hoveredRow.classList.remove("hovered", "square-hint", "show-checkbox");
  hoveredRow = null;
}

function cssEscape(value) {
  if (window.CSS && CSS.escape) return CSS.escape(value);
  return String(value).replace(/["\\]/g, "\\$&");
}

function appendChildren(parent) {
  for (let i = 1; i < arguments.length; i++) {
    parent.appendChild(arguments[i]);
  }
}

function bindPress(el, fn) {
  let handled = false;
  const run = event => {
    if (handled) {
      if (event && event.preventDefault) event.preventDefault();
      return;
    }
    handled = true;
    if (event && event.preventDefault) event.preventDefault();
    fn();
    setTimeout(() => {
      handled = false;
    }, 350);
  };
  el.addEventListener("mousedown", run);
  el.addEventListener("click", run);
}

function findRowFromTarget(target) {
  return target && target.closest("tr[data-path]");
}

function setRowChecked(row, checked) {
  row.classList.toggle("selected", checked);
  row.querySelector("input").checked = checked;
}

function selectRow(row, checked) {
  if (checked) selected.add(row.fileItem.path);
  else selected.delete(row.fileItem.path);
  setRowChecked(row, checked);
  updateSelectionButtons();
}

// A range can span rows that have scrolled out of the DOM.
function selectRange(items, first, last, checked) {
  for (let i = first; i <= last; i++) {
    if (checked) selected.add(items[i].path);
    else selected.delete(items[i].path);
  }
}

function syncRowSelection() {
  for (const row of filesEl.rows) {
    if (!row.fileItem) continue;
    const value = selected.has(row.fileItem.path);
    if (row.classList.contains("selected") !== value) setRowChecked(row, value);
  }
}

function selectBetween(from, to, checked) {
  const items = listWindow ? listWindow.items : visibleEntries();
  const a = items.indexOf(from);
  const b = items.indexOf(to);
  if (a < 0 || b < 0) return;
  selectRange(items, Math.min(a, b), Math.max(a, b), checked);
  syncRowSelection();
}

function applySquareSelection(row, previous) {
  row.classList.remove("square-hint");
  row.classList.add("show-checkbox");
  if (previous && previous.nextElementSibling !== row && previous.previousElementSibling !== row) {
    // A fast scroll may skip rows or replace the entire rendered window.
    selectBetween(previous.fileItem, row.fileItem, squareChecked);
    updateSelectionButtons();
  } else if (selected.has(row.fileItem.path) !== squareChecked) selectRow(row, squareChecked);
}

function releaseShortcuts(key) {
  if (key) heldShortcuts.delete(key);
  else heldShortcuts.clear();
  if (!key || key === "F2") squareChecked = null;
}

function resetSelection(updateVisibleRows = true) {
  selectionAnchor = null;
  if (selected.size && updateVisibleRows) {
    for (const row of filesEl.querySelectorAll("tr.selected")) setRowChecked(row, false);
  }
  selected.clear();
}

function clearSelection(updateVisibleRows) {
  resetSelection(updateVisibleRows);
  updateButtons();
}

const FILE_ACTIONS = { download: actionDownload, copy: actionCopy, move: actionMove, rename: actionRename, delete: actionDelete, favorite: actionFavorite };
const ROW_ACTIONS = Object.keys(FILE_ACTIONS).filter(op => op !== "download" || !isPlayStationBrowser());
const touchRowTools = window.matchMedia("(min-width: 641px) and (hover: none)");
const fileButtons = Object.create(null);
for (const op of Object.keys(FILE_ACTIONS)) {
  const button = document.getElementById(op + "Btn");
  if (!button) continue;
  fileButtons[op] = button;
  button.addEventListener("click", FILE_ACTIONS[op]);
}

const ps5Shortcuts = /PlayStation\s*5\b/i.test(navigator.userAgent) ? {
  F1: { key: "triangle" },
  F7: { key: "l2" },
  F8: { key: "r2" }
} : null;

function bindShortcut(code, button) {
  const shortcut = ps5Shortcuts[code];
  if (shortcut.button === button) return;
  if (!shortcut.icon) {
    shortcut.icon = createIcon("key-" + shortcut.key);
    shortcut.icon.className = "key-guide";
  }
  button.insertBefore(shortcut.icon, button.firstChild);
  shortcut.button = button;
}

function fillRowTools(row) {
  if (!row.fileItem) return;
  const tools = row.querySelector(".row-tools");
  if (tools.firstChild) return;
  const name = displayName(row.fileItem);
  const locked = backgroundInteractionLocked();
  for (const op of ROW_ACTIONS) {
    if (op === "favorite" && row.fileItem.type !== "d") continue;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "row-tool";
    button.dataset.action = op;
    button.disabled = locked;
    button.title = t(op);
    button.setAttribute("aria-label", button.title + ": " + name);
    button.appendChild(createIcon(op));
    tools.appendChild(button);
  }
}

function runRowAction(row, action) {
  if (backgroundInteractionLocked()) return;
  if (action === actionFavorite) {
    action(row.fileItem);
    return;
  }
  resetSelection();
  selectRow(row, true);
  focusRow(row);
  action();
}

function resetFolderSize(button) {
  const xhr = button.sizeRequest;
  const hadSize = button.folderBytes !== undefined;
  button.sizeRequest = null;
  delete button.folderBytes;
  if (xhr) xhr.abort();
  button.classList.remove("counting");
  button.textContent = "—";
  button.parentNode.title = t("folderSize");
  return hadSize;
}

function clearFolderSizes() {
  let clearedSize = false;
  for (const button of folderSizeButtons.values()) {
    if (button && resetFolderSize(button)) clearedSize = true;
  }
  return clearedSize && sortKey === "size";
}

function clearHiddenFolderSizes() {
  if (clearFolderSizes()) {
    entries.sort(compareEntries);
    render();
  }
}

function lockFolderSize(button, path) {
  folderSizeButtons.set(path, button);
  button.disabled = true;
  button.classList.add("measured");
}

function formatFolderCount(count) {
  let unit = 0;
  let scale = 1;
  while (count >= scale * 1000 && unit < UNIT_PREFIXES.length - 1) {
    scale *= 1000;
    unit++;
  }
  return unit ? Math.floor(count / (scale / 10)) / 10 + UNIT_PREFIXES[unit] : String(count);
}

function fileCountText(count) {
  return count === 1 && L.folderSingleFile ? t("folderSingleFile") :
    t("folderCountProgress", { count: formatFolderCount(count) });
}

function showFolderCount(button, count) {
  button.textContent = fileCountText(count);
  button.parentNode.title = t("folderFiles", { count });
}

function reorderMeasuredFolder(row, path) {
  if (sortKey !== "size") return;
  if (!listWindow && row.parentNode !== filesEl) return;
  entries.sort(compareEntries);
  if (listWindow) return render();
  const index = visibleEntries().findIndex(item => item.path === path);
  const previous = row.sectionRowIndex;
  if (index >= 0 && index !== previous) {
    clearHoverPath();
    // The row still occupies its old slot when choosing the insertion point.
    const next = index > previous ? index + 1 : index;
    filesEl.insertBefore(row, filesEl.rows[next] || null);
  }
}

async function measureFolder(button, path) {
  if (button.disabled || folderSizeButtons.has(path)) return;
  lockFolderSize(button, path);
  const cell = button.parentNode;
  const xhr = new XMLHttpRequest();
  button.sizeRequest = xhr;
  button.classList.add("counting");
  showFolderCount(button, 0);
  function fail(message) {
    if (button.sizeRequest !== xhr) return;
    resetFolderSize(button);
    if (message) {
      cell.title = message;
      setStatus(message);
    }
  }
  try {
    await ensureRemotePaths({ path });
    if (button.sizeRequest !== xhr) return;
    xhr.open("GET", "/api/folder-size?path=" + encodeURIComponent(path));
    xhr.onprogress = xhr.onload = event => {
      if (button.sizeRequest !== xhr) return;
      // A progress event can split a record or deliver several at once.
      const done = event.type === "load";
      const text = done ? xhr.responseText.trim() : xhr.responseText;
      const end = done ? text.length : text.lastIndexOf("\n");
      if (end < 0) return;
      let data;
      try { data = JSON.parse(text.slice(text.lastIndexOf("\n", end - 1) + 1, end)); }
      catch (err) { return fail(t("backendError")); }
      if (!data) return fail(t("backendError"));
      if (!done) {
        if (typeof data.files === "number") showFolderCount(button, data.files);
        return;
      }
      if (xhr.status !== 200 || typeof data.bytes !== "number") {
        return fail(backendErrorText(data.error_code, data.error_arg, data.error));
      }
      button.sizeRequest = null;
      button.folderBytes = data.bytes;
      button.classList.remove("counting");
      button.textContent = formatSize(data.bytes);
      cell.title = t("folderFiles", { count: data.files });
      reorderMeasuredFolder(cell.parentNode, path);
    };
    xhr.onerror = () => fail(t("backendError"));
    xhr.send();
  } catch (err) {
    fail(err.code === "smb_password_canceled" ? "" : err.message);
  }
}

function sizeCell(item, locked) {
  if (item.type !== "d") return classCell("size-col", formatSize(item.size));
  const old = folderSizeButtons.get(item.path);
  if (old) return old.parentNode;
  const td = document.createElement("td");
  td.className = "size-col folder-size";
  const button = document.createElement("button");
  button.type = "button";
  button.className = "size-action";
  button.disabled = locked;
  button.setAttribute("aria-label", t("folderSize") + " " + displayName(item));
  if (folderSizeButtons.has(item.path)) lockFolderSize(button, item.path);
  td.appendChild(button);
  resetFolderSize(button);
  return td;
}

function buildRows(items, start, end) {
  const fragment = document.createDocumentFragment();
  const locked = backgroundInteractionLocked();

  for (let i = start; i < end; i++) {
    const item = items[i];
    const tr = document.createElement("tr");
    tr.fileItem = item;
    tr.dataset.path = item.path;
    tr.dataset.type = item.type;
    tr.className = (selected.has(item.path) ? "selected " : "") +
      (focusedPath === item.path ? "focused" : "");

    const selectTd = document.createElement("td");
    selectTd.className = "select-cell";
    const label = document.createElement("label");
    label.className = "select-hit";
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.checked = selected.has(item.path);
    checkbox.disabled = locked;
    label.appendChild(checkbox);
    selectTd.appendChild(label);

    const nameTd = document.createElement("td");
    nameTd.className = "name-col";
    const nameBtn = document.createElement("button");
    nameBtn.className = "row-action";
    nameBtn.type = "button";
    nameBtn.disabled = locked;
    const nameText = document.createElement("span");
    nameText.className = "name-text";
    nameText.textContent = displayName(item);
    nameBtn.title = displayPath(item.path);
    const type = itemType(item);
    const iconImg = createIcon(type.icon);
    iconImg.className = "icon" + (isSpecialDirectory(item) ? " special-folder-icon" : "");
    nameBtn.appendChild(type.icon === "folder" ? folderSymbol(iconImg.className) : iconImg);
    nameBtn.appendChild(nameText);
    const nameCell = document.createElement("div");
    nameCell.className = "file-name-cell";
    nameCell.appendChild(nameBtn);
    const tools = document.createElement("span");
    tools.className = "row-tools";
    nameCell.appendChild(tools);
    nameTd.appendChild(nameCell);

    const modeTd = document.createElement("td");
    modeTd.className = "mode-col";
    const modeBtn = document.createElement("button");
    modeBtn.className = "mode-action";
    modeBtn.type = "button";
    const ntfs = isNtfsPath(item.path);
    const virtualStorage = ntfs || isRemotePath(item.path);
    modeBtn.textContent = virtualStorage ? "—" : permissionModeText(item.mode);
    modeBtn.title = ntfs ? t("ntfsPermissions") : virtualStorage ? t("smbPermissions") : t("permissionChangeTitle", { name: displayName(item) });
    modeBtn.setAttribute("aria-label", modeBtn.title);
    setActionAvailability(modeBtn, locked, virtualStorage);
    modeTd.appendChild(modeBtn);

    appendChildren(
      tr,
      selectTd,
      nameTd,
      classCell("type-col", type.label),
      sizeCell(item, locked),
      classCell("time-col", formatTime(item.mtime)),
      modeTd
    );
    if (touchRowTools.matches) fillRowTools(tr);
    fragment.appendChild(tr);
  }
  return fragment;
}

function listSpacer() {
  const row = filesEl.insertRow();
  row.className = "list-spacer";
  row.setAttribute("aria-hidden", "true");
  row.insertCell().colSpan = 6;
  return row;
}

// Keep the overlapping rows in place so scrolling preserves focus and pending size requests.
function updateListWindow(scrollTop) {
  if (!listWindow) return;
  const { items, height, top, bottom } = listWindow;
  const page = Math.ceil(contentEl.clientHeight / height);
  if (scrollTop === undefined) scrollTop = contentEl.scrollTop;
  const first = Math.max(0, Math.min(Math.floor(scrollTop / height), items.length - page));
  const block = Math.floor(first / ROW_BATCH) * ROW_BATCH;
  const start = Math.max(0, block - ROW_BATCH);
  const end = Math.min(items.length, block + page + 2 * ROW_BATCH);
  if (start === listWindow.start && end === listWindow.end) return;

  let left = listWindow.start;
  let right = listWindow.end;
  while (left < start && left < right) {
    filesEl.removeChild(top.nextSibling);
    left++;
  }
  while (right > end && right > left) {
    filesEl.removeChild(bottom.previousSibling);
    right--;
  }
  if (left === right) left = right = start;
  if (left > start) filesEl.insertBefore(buildRows(items, start, left), top.nextSibling);
  if (right < end) filesEl.insertBefore(buildRows(items, right, end), bottom);
  top.style.height = start * height + "px";
  bottom.style.height = (items.length - end) * height + "px";
  listWindow.start = start;
  listWindow.end = end;
}

function render(fromTop = false) {
  hoveredRow = null;
  squareChecked = null;
  const visible = visibleEntries();
  // Filtering removes a measurement. Scrolling it out of view does not.
  if (nameFilter && folderSizeButtons.size) {
    const paths = new Set(visible.map(item => item.path));
    let clearedSize = false;
    folderSizeButtons.forEach((button, path) => {
      if (button && !paths.has(path)) {
        if (resetFolderSize(button)) clearedSize = true;
        folderSizeButtons.set(path, null);
      }
    });
    if (clearedSize && sortKey === "size") entries.sort(compareEntries);
  }
  const windowed = visible.length >= LIST_WINDOW_THRESHOLD;
  const scroll = windowed && !fromTop ? contentEl.scrollTop : 0;
  filesEl.innerHTML = "";
  listWindow = null;
  if (windowed) {
    const top = listSpacer();
    filesEl.appendChild(buildRows(visible, 0, 1));
    const height = filesEl.lastElementChild.getBoundingClientRect().height;
    if (height > 0) {
      listWindow = { items: visible, height, top, bottom: listSpacer(), start: 0, end: 1 };
      updateListWindow(scroll);
      contentEl.scrollTop = scroll;
    } else {
      top.remove();
      filesEl.appendChild(buildRows(visible, 1, visible.length));
    }
  } else {
    filesEl.appendChild(buildRows(visible, 0, visible.length));
  }
  emptyEl.hidden = visible.length !== 0;
  emptyEl.textContent = entries.length ? t("noMatches") : t("empty");
  updateButtons();
}

function parentPath(path) {
  if (path === "/") return "/";
  if (isRemotePath(path) && path.replace(/\/+$/, "") === remoteRoot(path)) return path;
  const parts = path.replace(/\/+$/, "").split("/");
  parts.pop();
  return parts.join("/") || "/";
}

function actionParentDirectory(event) {
  if (event) {
    event.preventDefault();
    event.stopPropagation();
  }
  if (busy || loadingPath || parentPath(cwd) === cwd) return;
  if (window.history && history.back && historyPath() === cwd) {
    history.back();
  } else {
    load(parentPath(cwd), undefined, false, true, "push");
  }
}

function cell(text) {
  const td = document.createElement("td");
  td.textContent = text;
  td.title = text;
  return td;
}

function classCell(className, text) {
  const td = cell(text);
  td.className = className;
  return td;
}

async function load(path, scrollTop, force, alertOnError, historyMode, rescan) {
  const shouldScrollTop = scrollTop !== false;
  if ((busy && !force) || loadingPath) return;
  initialListPending = false;
  let storageRemoved;
  const reorderOnFailure = clearFolderSizes();
  startListLoading(path);
  try {
    const data = await api("/api/list", { path });
    if (cwd !== data.path && nameFilter) {
      nameFilter = "";
      updateNameFilterButton();
    }
    cwd = data.path;
    renderAddressPath();
    savePath(cwd);
    if (historyMode === "seed") seedHistoryPath(cwd);
    else if (historyMode) writeHistoryPath(cwd, historyMode === "replace");
    const depth = history.state && history.state.wfmDepth;
    if (cwd === "/" && depth > 0 && !rewindingRootHistory) {
      // Leave the next Back to the browser at the first WFM history entry.
      rewindingRootHistory = true;
      history.go(-depth);
    }
    entries = data.entries;
    folderSizeButtons.clear();
    for (const item of entries) item.displayName = decodeFsText(item.name);
    entries.sort(compareEntries);
    resetSelection(false);
    focusedPath = null;
    render(shouldScrollTop);
    if (shouldScrollTop) resetScrollTop();
    // Capacity refresh keeps navigation locked without covering the new list.
    hideContentLoading();
    storageRemoved = await refreshSpaces(rescan);
    setStatus(t("totalItems", { count: entries.length }));
    return true;
  } catch (err) {
    hideContentLoading();
    if (reorderOnFailure) {
      entries.sort(compareEntries);
      render();
    }
    setStatus(err.message);
    if (rescan) storageRemoved = await refreshSpaces(true);
    if (alertOnError && err.code !== "smb_password_canceled") alert(err.message);
    return false;
  } finally {
    loadingPath = null;
    updateButtons();
    if (storageRemoved && !spaceNavigationLocked()) await load("/", undefined, true, true, "replace");
  }
}

async function loadAndReveal(path, scrollTop, force, alertOnError, historyMode, revealPath) {
  const ok = await load(path, scrollTop, force, alertOnError, historyMode);
  if (ok && revealPath) revealPathInList(revealPath);
  return ok;
}

async function runImmediateAction(label, fn, refresh = true) {
  const refreshPath = cwd;
  startListLoading(refreshPath, t("processing"));
  try {
    setStatus(t("actionBusy", { label }));
    await fn();
  } catch (err) {
    loadingPath = null;
    hideContentLoading();
    showActionFailed(label, err.message);
    return;
  }
  loadingPath = null;
  if (!refresh) hideContentLoading();
  if (!refresh || await load(refreshPath, false, true)) setStatus(t("actionDone", { label }));
  else clearSelection();
}

function setClipboard(op) {
  if (busy || loadingPath || selected.size === 0) return;
  const items = selectedEntries().map(item => ({ path: item.path, name: item.name, type: item.type }));
  if (items.length === 0) return;
  clipboard = { op, items };
  renderClipboard();
  setStatus(t("selectedForPaste", { name: itemTitle(items), verb: op === "move" ? t("move") : t("paste") }));
}

function cancelSelection() {
  if (backgroundInteractionLocked()) return;
  squareChecked = null;
  if (clipboard) {
    clipboard = null;
    renderClipboard();
    setStatus(t("clipboardCleared"));
  }
  resetSelection();
  updateSelectionButtons();
}

function pathsTouchClipboard(paths) {
  if (!clipboard || !clipboard.items.length) return false;
  for (const path of paths) {
    for (const item of clipboard.items) {
      if (pathIsSameOrChild(path, item.path)) return true;
    }
  }
  return false;
}

function validatePasteTarget() {
  const byName = new Map(entries.map(item => [item.name, item]));
  let sameTarget = "";
  const sameFiles = [];
  const sameDirs = [];

  for (const item of clipboard.items) {
    const targetPath = pathJoin(cwd, item.name);
    const existing = byName.get(item.name);
    if (item.path === targetPath) {
      if (!sameTarget) sameTarget = targetPath;
      continue;
    }
    if (item.type === "d" && pathIsSameOrChild(item.path, targetPath)) {
      return {
        ok: false,
        path: targetPath,
        message: t("err_destination_inside_source")
      };
    }
    if (!existing) continue;

    if ((item.type === "d") !== (existing.type === "d")) {
      return {
        ok: false,
        path: targetPath,
        message: t("removeConflictFirst", {
          existingType: itemType(existing).label,
          label: clipboard.op === "move" ? t("move") : t("copy"),
          sourceType: itemType(item).label
        })
      };
    }
    if (item.type === "d") sameDirs.push(item.name);
    else sameFiles.push(item.name);
  }
  if (sameTarget) {
    return {
      ok: false,
      path: clipboard.items.length === 1 ? sameTarget : cwd,
      message: t("sameSourceTarget", { label: clipboard.op === "move" ? t("move") : t("copy") })
    };
  }

  return { ok: true, sameFiles, sameDirs };
}

function conflictText(names) {
  if (!names.length) return "";
  const shown = names.slice(0, 4).map(decodeFsText).join(", ");
  return names.length > 4 ? t("selectedItems", { name: shown, count: names.length }) : shown;
}

function showPendingOverlay(op, src, count, controller) {
  pendingTask = { op, src, src_count: count, controller, state: "queued" };
  renderTask(pendingTask);
}

function renderTaskPath(element, path) {
  path = displayPath(path);
  element.title = path;
  element.textContent = path;
  if (element.scrollWidth <= element.clientWidth) return;

  let low = 0;
  let high = path.length;
  while (low < high) {
    const count = Math.ceil((low + high) / 2);
    const left = Math.ceil(count / 2);
    const right = Math.floor(count / 2);
    element.textContent = path.slice(0, left) + "..." +
      (right ? path.slice(-right) : "");
    if (element.scrollWidth <= element.clientWidth) low = count;
    else high = count - 1;
  }

  const left = Math.ceil(low / 2);
  const right = Math.floor(low / 2);
  element.textContent = path.slice(0, left) + "..." +
    (right ? path.slice(-right) : "");
}

function confirmResume(op) {
  return confirm(t("resumeConfirm") + (op === "move" ? "\n" + t("resumeMoveWarning") : "") +
    "\n" + t("resumeChoices"));
}

async function actionPaste() {
  if (busy || loadingPath || !clipboard || clipboard.items.length === 0) return;
  const op = clipboard.op;
  const label = clipboard.op === "move" ? t("move") : t("copy");
  const check = validatePasteTarget();
  if (!check.ok) {
    alert(withErrorPath(check.message, check.path, clipboard.items.length));
    setStatus(check.message);
    return;
  }

  const hasFileConflicts = check.sameFiles.length > 0;
  const hasDirConflicts = check.sameDirs.length > 0;
  if (hasFileConflicts || hasDirConflicts) {
    const lines = [];
    if (hasFileConflicts) lines.push(t("overwriteFiles", { names: conflictText(check.sameFiles) }));
    if (hasDirConflicts) lines.push(t("mergeDirs", { names: conflictText(check.sameDirs) }));
    if (!confirm(lines.join("\n") + "\n\n" + t("continueConfirm"))) return;
  }

  try {
    const controller = new AbortController();
    showPendingOverlay(op, clipboard.items[0].path, clipboard.items.length, controller);
    setStatus(t("preparingStatus", { label }));
    if (!document.hidden) await nextPaint();
    const payload = {
      paths: clipboard.items.map(item => item.path).join("\n"),
      dst: cwd,
      overwrite: hasFileConflicts || hasDirConflicts ? "1" : "0"
    };
    const data = await apiForm("/api/" + op, payload, { signal: controller.signal });
    setStatus(t("taskCreated", { label }));
    trackTask(data.task_id, op, true);
    // Remember only the initiating tab's task, never the user's resume decision.
    try { sessionStorage.setItem(PASTE_TASK_KEY, data.task_id + ":" + data.created_at); } catch (err) {}
    clearSelection(false);
    await pollTasks();
  } catch (err) {
    const aborted = err && err.name === "AbortError";
    hideTaskOverlay();
    if (aborted) setStatus(t("cancelPrepare"));
    else showActionFailed(label, err.message);
    renderClipboard();
  }
}

function renderTasks(fileTasks) {
  // An idle poll must not dismiss the preparation view before the task ID arrives.
  if (pendingTask) return;
  activeFileTask = fileTasks.find(task => task.state === "queued" || task.state === "running");
  if (activeFileTask) renderTask(activeFileTask);
  else if (trackedTask || !overlayEl.hidden) hideTaskOverlay();
}

function renderTask(task) {
  tasksEl.innerHTML = "";
  showTaskOverlay();
  const pending = task === pendingTask;
  const byItems = !task.total && task.copy_items > 0;
  const total = Number(task.total || 0);
  const done = Number(task.done || 0);
  const showItems = byItems || (!done && task.copied_items > 0);
  const speed = Number(task.speed || 0);
  const isDelete = task.op === "delete";
  const isDownload = task.op === "download";
  const isChmod = task.op === "chmod";
  const isExtract = task.op === "extract";
  const isPreparing = (task.op === "copy" || task.op === "move" ||
    isChmod || isExtract) && task.state === "running" && !done && !showItems;
  const isFinishing = !isDelete && !isDownload && !isExtract &&
    task.state === "running" && (byItems ? task.copied_items >= task.copy_items : total > 0 && done >= total);
  let pct = byItems ? Math.floor(task.copied_items * 100 / task.copy_items) :
    total > 0 ? Math.min(100, Math.floor(done * 100 / total)) : 0;
  if (!isDownload && task.state === "running" && pct >= 100) pct = 99;
  const div = document.createElement("div");
  div.className = "task " + task.state;

  const head = document.createElement("div");
  head.className = "task-head";
  const name = document.createElement("div");
  name.className = "task-name";
  renderTaskName(name, task);
  head.appendChild(name);
  const elapsed = document.createElement("div");
  elapsed.className = "task-elapsed";
  elapsed.textContent = pending ? t("pleaseWait") : t("elapsedLabel") + ": " + taskElapsed(task);
  head.appendChild(elapsed);

  const current = document.createElement("div");
  current.className = "task-current";
  if (task.error) {
    current.className += " task-current-plain";
    current.textContent = task.error;
  }
  else current.textContent = displayPath(task.current || task.src);

  const meta = document.createElement("div");
  meta.className = "task-meta";
  const speedItem = document.createElement("div");
  speedItem.textContent = t("speedLabel") + ": " + (isChmod ?
    t("itemsPerSecond", { count: Math.round(speed) }) : formatSpeed(speed));
  const progressItem = document.createElement("div");
  progressItem.textContent = t("progressLabel") + ": " + (isChmod ?
    t("permissionProgress", { done, total }) : formatSize(done) + " / " + formatSize(total));
  const etaItem = document.createElement("div");
  etaItem.textContent = t("etaLabel") + ": " + averageEta(task, done, total);
  appendChildren(meta, speedItem, progressItem, etaItem);

  const progress = document.createElement("div");
  progress.className = "progress";
  const bar = document.createElement("div");
  bar.className = "progress-bar";
  bar.style.width = isDelete ? "0" : pct + "%";
  const progressText = document.createElement("div");
  progressText.className = "progress-text";
  progressText.textContent = pending ? t("preparing") : task.resume_pending ? t("resumeWaiting") :
    task.scanned_files ? t("preparing") + " · " + fileCountText(task.scanned_files) :
    isDownload ? (total ? pct + "%" : t("preparing")) :
    isPreparing ? t("preparing") : isFinishing ? t("finishing") :
    showItems ? task.copied_items + " / " + t("countItems", { count: task.copy_items }) :
    total ? pct + "%" : stateLabel(task.state);
  appendChildren(progress, bar, progressText);

  const cancel = document.createElement("button");
  cancel.className = "danger";
  cancel.textContent = task.cancel_requested ? t("canceling") : t("cancel");
  cancel.disabled = pending ? !task.controller : task.cancel_requested;
  bindPress(cancel, () => {
    if (pending) {
      if (pendingTask === task && task.controller) task.controller.abort();
      return;
    }
    if (confirm(t("cancelTaskConfirm", { label: opLabel(task.op) }))) {
      // Keep sampling until the backend accepts an upload cancellation.
      if (task.op !== "upload") requestTaskCancel(task.id);
      api("/api/cancel", { id: task.id }).then(() => {
        if (task.op === "upload" && trackedTask && trackedTask.id === task.id) {
          trackedTask.cancelRequested = true;
          if (uploadXhr) uploadXhr.abort();
        }
        return pollTasks();
      }).catch(err => {
        if (trackedTask && trackedTask.id === task.id) trackedTask.cancelRequested = false;
        setStatus(t("cancelFailed", { error: err.message }));
      });
    }
  });

  if (isDelete && !pending) appendChildren(div, head, current, cancel);
  else if (total && !isFinishing) appendChildren(div, head, current, meta, progress, cancel);
  else appendChildren(div, head, current, progress, cancel);
  tasksEl.appendChild(div);
  if (!task.error) renderTaskPath(current, task.current || task.src);
}

async function pollTasksOnce() {
  const trackedIdAtStart = trackedTask ? trackedTask.id : 0;
  try {
    const acknowledgeDownload = downloadAck;
    const params = {};
    if (acknowledgeDownload) params.download_ack = acknowledgeDownload;
    if (trackedIdAtStart) params.tracked_id = trackedIdAtStart;
    const data = await api("/api/tasks", params);
    if (downloadAck === acknowledgeDownload) downloadAck = 0;
    if ((trackedTask ? trackedTask.id : 0) !== trackedIdAtStart) {
      setTimeout(pollTasks, 0);
      return;
    }
    const tasks = data.tasks || [];
    const fileTasks = tasks.filter(task => task.op !== "pkg_install");
    const completion = data.completion;
    if (lastCompletionId === null) {
      lastCompletionId = completion ? completion.id : 0;
      // Task IDs start over on backend restart. Match the creation time too.
      if (!trackedTask) {
        try {
          const saved = sessionStorage.getItem(PASTE_TASK_KEY);
          const task = saved && fileTasks.find(item => (item.op === "copy" || item.op === "move") &&
            !isTerminalTask(item) && saved === item.id + ":" + item.created_at);
          if (task) trackTask(task.id, task.op, true);
          else if (saved) sessionStorage.removeItem(PASTE_TASK_KEY);
        } catch (err) {}
      }
    }
    const previous = trackedTask || activeFileTask;
    renderTasks(fileTasks);
    const taskBecameIdle = previous && !busy;
    // Another client can consume the final result before this poll.
    let shouldRefresh = taskBecameIdle && (initialListPending ||
      (previous.op !== "download" && !fileTasks.some(task => task.id === previous.id)));
    let sawTrackedTask = false;
    let completedDownload = false;
    for (const task of tasks) {
      if ((task.op === "download" || task.op === "upload") && isTerminalTask(task) &&
          (!trackedTask || trackedTask.id !== task.id)) {
        if (taskBecameIdle && previous.id === task.id && task.op === "upload" && !task.unchanged)
          shouldRefresh = true;
        continue;
      }
      if (trackedTask && trackedTask.id === task.id) {
        sawTrackedTask = true;
        if (task.cancel_requested) trackedTask.cancelRequested = true;
        if (task.resume_pending && !trackedTask.cancelRequested) {
          if (!trackedTask.resumeDecision)
            trackedTask.resumeDecision = confirmResume(task.op) ? "resume" : "restart";
          await api("/api/" + trackedTask.resumeDecision, { id: task.id });
        }
        if (task.range_fallback && !trackedTask.rangeNotified && !task.cancel_requested && task.state !== "failed") {
          trackedTask.rangeNotified = true;
          alert(t("resumeUnavailable"));
        }
        if (trackedTask.state === task.state) continue;
        trackedTask.state = task.state;
        completedDownload = task.op === "download" && task.state === "done";
      }
      if (isTerminalTask(task)) {
        if (task.op === "download") downloadAck = task.id;
        const retryingPassword = handleTerminalTask(task);
        if (task.op !== "pkg_install" && task.op !== "download" && !task.unchanged && !retryingPassword)
          shouldRefresh = true;
      }
    }
    if (trackedTask && trackedTask.id === trackedIdAtStart &&
        taskBecameIdle && !sawTrackedTask) {
      if ((trackedTask.fromClipboard || trackedTask.clearClipboardOnDone) &&
          !trackedTask.cancelRequested) clearClipboardAfterPaste();
      if (trackedTask.op === "download") {
        downloadQueue = [];
        showActionFailed(t("download"), t("downloadInterrupted"));
      }
      clearTrackedTask();
    }
    if (completedDownload && downloadQueue.length && !trackedTask) {
      await startDownload([downloadQueue.shift()]);
      return;
    }
    if (shouldRefresh) {
      if (taskBecameIdle && !loadingPath && !modalBackgroundLocked) showContentLoading();
      clearSelection(false);
      if (!await load(cwd, false) && !loadingPath) await refreshSpaces();
    }
    if (completion && completion.id !== lastCompletionId && !busy && overlayEl.hidden) {
      if (!document.hidden) await nextPaint();
      if (busy || !overlayEl.hidden) return;
      lastCompletionId = completion.id;
      alert(t(completion.op === "extract" ? "extractComplete" :
        completion.file_count ? "transferCompleteFiles" : "transferComplete", {
        label: opLabel(completion.op),
        name: taskSubject(completion),
        duration: formatDuration(Number(completion.elapsed || 0)),
        size: formatBytes(completion.total, true),
        count: completion.file_count,
        archives: completion.src_count
      }));
    }
  } catch (err) {
    const message = t("tasksPollFailed", { error: err.message });
    setStatus(message);
  }
}

function pollTasks() {
  if (taskPollPromise) return taskPollPromise;
  const request = pollTasksOnce();
  taskPollPromise = request;
  request.then(() => {
    if (taskPollPromise === request) taskPollPromise = null;
  }, () => {
    if (taskPollPromise === request) taskPollPromise = null;
  });
  return request;
}

function actionCopy() {
  setClipboard("copy");
}

function actionMove() {
  setClipboard("move");
}

function actionRename() {
  if (busy || loadingPath) return;
  const item = singleSelected();
  if (!item) return;
  const name = (prompt(t("renamePrompt"), displayName(item)) || "").trim();
  if (!name || name === displayName(item)) return;
  runImmediateAction(t("rename"), () => api("/api/rename", { path: item.path, name }));
}

async function actionDelete() {
  if (busy || loadingPath || selected.size === 0) return;
  const items = selectedEntries();
  const paths = items.map(item => item.path);
  const target = itemListTitle(items, 4);
  const confirmKey = items.some(item => item.type === "d") ?
    "deleteConfirmRecursive" : "deleteConfirm";
  if (!confirm(t(confirmKey, { name: target }))) return;
  const label = t("delete");
  const clearOnDone = pathsTouchClipboard(paths);
  showPendingOverlay("delete", paths[0], paths.length);
  try {
    setStatus(t("actionBusy", { label }));
    const data = await apiForm("/api/delete", { paths: paths.join("\n") });
    setStatus(t("taskCreated", { label }));
    trackTask(data.task_id, "delete", false, clearOnDone);
    clearSelection(false);
    await pollTasks();
  } catch (err) {
    hideTaskOverlay();
    showActionFailed(label, err.message);
  }
}

async function actionDownload() {
  if (busy || loadingPath || selected.size === 0) return;
  const items = selectedEntries();
  if (!items.length) return;
  const archive = items.length > 1 && confirm(t("downloadAsTar"));
  downloadQueue = archive ? [] : items.slice(1);
  await startDownload(archive ? items : [items[0]]);
  await pollTasks();
}

async function startDownload(items) {
  const label = t("download");
  try {
    showPendingOverlay("download", items[0].path, items.length);
    setStatus(t("actionBusy", { label }));
    const data = await apiForm("/api/download/prepare", {
      paths: items.map(item => item.path).join("\n")
    });
    trackTask(data.task_id, "download", false);
    if (downloadFrame) downloadFrame.parentNode.removeChild(downloadFrame);
    downloadFrame = document.createElement("iframe");
    downloadFrame.hidden = true;
    downloadFrame.src = "/api/download?id=" + encodeURIComponent(data.task_id);
    if (data.version) downloadFrame.src += "&v=" + encodeURIComponent(data.version) +
      "&path=" + encodeURIComponent(items[0].path);
    document.body.appendChild(downloadFrame);
    setStatus(t("downloadStarted", { name: itemTitle(items) }));
  } catch (err) {
    downloadQueue = [];
    hideTaskOverlay();
    showActionFailed(label, err.message);
  }
}

function uploadRelativeName(file) {
  return file.webkitRelativePath || file.name;
}

function uploadConflicts(rels) {
  const names = new Set(entries.map(displayName));
  const conflicts = [];
  for (const rel of rels) {
    const top = rel.split("/")[0];
    if (names.delete(top)) conflicts.push(top);
  }
  return conflicts;
}

function uploadModified(file) {
  return file.arrayBuffer && file.lastModified || 0;
}

async function uploadSample(taskId, file, offset) {
  // Match sample_prefix() and hash_bytes(). Split the 64-bit multiply by 2^40 + 435.
  const block = 64 * 1024;
  const tail = offset - 8 * 1024 * 1024;
  const middle = Math.min(Math.floor((offset - block) / 2), tail - block);
  const ranges = tail <= 2 * block ? [[0, offset]] :
    [[0, block], [middle, middle + block], [tail, offset]];
  let hi = 0x14650fb0, lo = 0x739d0383;
  for (const [start, end] of ranges) {
    for (let at = start; at < end; at += 1024 * 1024) {
      const bytes = new Uint8Array(await file.slice(at, Math.min(end, at + 1024 * 1024)).arrayBuffer());
      if (!trackedTask || trackedTask.id !== taskId || trackedTask.cancelRequested)
        throw new DOMException("aborted", "AbortError");
      for (let i = 0; i < bytes.length; i++) {
        lo ^= bytes[i];
        const carry = ((lo >>> 16) * 435 + (((lo & 65535) * 435) >>> 16)) >>> 16;
        hi = (Math.imul(hi, 435) + (lo << 8) + carry) | 0;
        lo = Math.imul(lo, 435);
      }
    }
  }
  return (hi >>> 0).toString(16).padStart(8, "0") + (lo >>> 0).toString(16).padStart(8, "0");
}

async function uploadFileRequest(taskId, file, rel, overwrite, index, offset) {
  const sample = offset ? await uploadSample(taskId, file, offset) : "";
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    uploadXhr = xhr;
    xhr.open("POST", "/api/upload-file", true);
    xhr.setRequestHeader("Content-Type", "application/octet-stream");
    xhr.setRequestHeader("X-WFM-Task-ID", String(taskId));
    xhr.setRequestHeader("X-WFM-Index", String(index));
    xhr.setRequestHeader("X-WFM-Path", encodeURIComponent(cwd));
    xhr.setRequestHeader("X-WFM-Rel", encodeURIComponent(rel));
    xhr.setRequestHeader("X-WFM-Size", String(file.size));
    if (uploadModified(file))
      xhr.setRequestHeader("X-WFM-Modified", String(file.lastModified));
    if (offset) {
      xhr.setRequestHeader("X-WFM-Offset", String(offset));
      xhr.setRequestHeader("X-WFM-Sample", sample);
    }
    xhr.setRequestHeader("X-WFM-Overwrite", overwrite ? "1" : "0");
    xhr.onload = () => {
      uploadXhr = null;
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve();
        return;
      }
      try {
        const data = JSON.parse(xhr.responseText || "{}");
        reject(new Error(backendErrorText(data.error_code, data.error_arg, data.error)));
      } catch (err) {
        reject(new Error(xhr.statusText || String(xhr.status)));
      }
    };
    xhr.onerror = () => {
      uploadXhr = null;
      const error = new Error(xhr.statusText || t("backendError"));
      api("/api/tasks").then(data => {
        const task = (data.tasks || []).find(item => item.id === taskId);
        if (task && Number(task.completed_count || 0) >= index) {
          resolve();
        } else if (task && task.state === "failed") {
          reject(new Error(backendErrorText(task.error_code, task.error_arg,
            task.error || task.current)));
        } else {
          reject(error);
        }
      }).catch(() => reject(error));
    };
    xhr.onabort = () => {
      uploadXhr = null;
      reject(new DOMException("aborted", "AbortError"));
    };
    xhr.send(offset ? file.slice(offset) : file);
  });
}

async function uploadFiles(files, relativeNames) {
  if (backgroundInteractionLocked() || !files.length) return;
  const target = cwd;
  const list = Array.prototype.slice.call(files);
  const first = relativeNames ? relativeNames[0] : uploadRelativeName(list[0]);
  let taskId = 0;

  try {
    showPendingOverlay("upload", first, list.length);
    if (!document.hidden) await nextPaint();
    const rels = [], sizes = [];
    let total = 0;
    for (let i = 0; i < list.length; i++) {
      const file = list[i];
      rels.push(relativeNames ? relativeNames[i] : uploadRelativeName(file));
      const modified = uploadModified(file);
      sizes.push(String(file.size || 0) + (modified ? ":" + modified : ""));
      total += Number(file.size || 0);
    }
    const conflicts = uploadConflicts(rels);
    const overwrite = conflicts.length &&
      confirm(t("uploadOverwriteConfirm", { names: conflictText(conflicts) }));
    if (conflicts.length && !overwrite) return;

    const manifest = {
      path: target,
      src: rels[0],
      total,
      count: list.length,
      rels: rels.join("\n"),
      sizes: sizes.join("\n")
    };
    let task = await apiForm("/api/upload/prepare", manifest);
    if (task.resume_pending) {
      manifest.resume = confirmResume("upload") ? 1 : 0;
      task = await apiForm("/api/upload/prepare", manifest);
    }
    taskId = task.task_id;
    trackTask(taskId, "upload", false);
    await pollTasks();
    for (let i = 0; i < list.length; i++) {
      const file = list[i];
      const rel = rels[i];
      setStatus(t("uploadingStatus", { index: i + 1, count: list.length, name: rel }));
      await uploadFileRequest(taskId, file, rel, overwrite, i + 1, task.offsets && task.offsets[i]);
    }
    await api("/api/upload/finish", { task_id: taskId });
    await pollTasks();
    setStatus(t("uploadDone", { count: list.length }));
  } catch (err) {
    // Explicit cancellation and terminal task cleanup already abort the XHR.
    if (taskId && err.name !== "AbortError") {
      await api("/api/upload/finish", { task_id: taskId, interrupted: 1 }).catch(() => {});
    }
    await pollTasks();
    if (!taskId && err.name !== "AbortError") {
      const error = err.code === "no_space" ? withErrorPath(err.message, target, list.length, first) : err.message;
      const message = t("uploadFailed", { error });
      setStatus(message);
      alert(message);
    }
  } finally {
    uploadXhr = null;
    uploadFilesEl.value = "";
    uploadFolderEl.value = "";
    if (!taskId) hideTaskOverlay();
  }
}

async function readDroppedDirectory(directory) {
  const reader = directory.createReader();
  const entries = [];
  for (;;) {
    const batch = await new Promise((resolve, reject) => reader.readEntries(resolve, reject));
    if (!batch.length) return entries;
    for (const entry of batch) entries.push(entry);
  }
}

async function collectDroppedEntry(entry, prefix, files, relativeNames) {
  if (entry.isFile) {
    const file = await new Promise((resolve, reject) => entry.file(resolve, reject));
    files.push(file);
    relativeNames.push(prefix + file.name);
    return;
  }
  if (!entry.isDirectory) return;
  const entries = await readDroppedDirectory(entry);
  const childPrefix = prefix + entry.name + "/";
  for (let i = 0; i < entries.length; i++) {
    await collectDroppedEntry(entries[i], childPrefix, files, relativeNames);
  }
}

async function uploadDroppedItems(dataTransfer) {
  const files = [];
  const relativeNames = [];
  const entries = [];
  const items = dataTransfer.items;

  if (items && items.length) {
    for (let i = 0; i < items.length; i++) {
      if (items[i].kind !== "file") continue;
      const entry = items[i].webkitGetAsEntry ? items[i].webkitGetAsEntry() : null;
      if (entry) entries.push(entry);
      else {
        const file = items[i].getAsFile();
        if (file) {
          files.push(file);
          relativeNames.push(file.name);
        }
      }
    }
  } else {
    for (let i = 0; i < dataTransfer.files.length; i++) {
      files.push(dataTransfer.files[i]);
      relativeNames.push(uploadRelativeName(dataTransfer.files[i]));
    }
  }
  for (let i = 0; i < entries.length; i++) {
    await collectDroppedEntry(entries[i], "", files, relativeNames);
  }
  await uploadFiles(files, relativeNames);
}

function dataTransferHasFiles(dataTransfer) {
  const types = dataTransfer && dataTransfer.types;
  if (!types) return false;
  for (let i = 0; i < types.length; i++) {
    if (types[i] === "Files") return true;
  }
  return false;
}

function setupDropUpload() {
  let dragDepth = 0;
  window.addEventListener("dragenter", event => {
    if (!dataTransferHasFiles(event.dataTransfer)) return;
    event.preventDefault();
    dragDepth++;
    if (!backgroundInteractionLocked()) dropUploadOverlayEl.hidden = false;
  });
  window.addEventListener("dragover", event => {
    if (!dataTransferHasFiles(event.dataTransfer)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = backgroundInteractionLocked() ? "none" : "copy";
  });
  window.addEventListener("dragleave", () => {
    dragDepth = Math.max(0, dragDepth - 1);
    if (!dragDepth) dropUploadOverlayEl.hidden = true;
  });
  window.addEventListener("drop", event => {
    if (!dataTransferHasFiles(event.dataTransfer)) return;
    event.preventDefault();
    dragDepth = 0;
    dropUploadOverlayEl.hidden = true;
    if (backgroundInteractionLocked()) return;
    uploadDroppedItems(event.dataTransfer).catch(err => {
      const message = t("uploadFailed", { error: err.message || t("backendError") });
      setStatus(message);
      alert(message);
    });
  });
}

function chooseUpload(input) {
  if (backgroundInteractionLocked()) return;
  setUploadMenu(false);
  input.value = "";
  // Older pickers only return focus when dismissed without a selection.
  if (!("oncancel" in input)) window.addEventListener("focus", finishUploadPicker, { once: true });
  // Dispatch the native click before the shell starts blocking clicks.
  input.click();
  showContentLoading("");
}

function finishUploadPicker() {
  window.removeEventListener("focus", finishUploadPicker);
  if (!busy && !loadingPath && !contentLoadingEl.hidden) hideContentLoading();
}

// Keep the menu outside the horizontally scrolling toolbar so Safari cannot clip it.
let uploadMenuPinned = false;
function setUploadMenu(open, pin = open) {
  uploadMenuPinned = pin;
  uploadOptionsEl.hidden = !open;
  uploadMenuBtn.setAttribute("aria-expanded", String(open));
  if (open) positionUploadMenu();
}

function positionUploadMenu() {
  if (uploadOptionsEl.hidden) return;
  const rect = uploadMenuBtn.getBoundingClientRect();
  if (rect.right <= 0 || rect.left >= window.innerWidth) return setUploadMenu(false);
  const width = uploadOptionsEl.offsetWidth;
  uploadOptionsEl.style.left = Math.max(8, Math.min(rect.right, window.innerWidth - 8) - width) + "px";
  uploadOptionsEl.style.top = rect.bottom + "px";
}

function browserIsFullscreen() {
  return window.innerWidth === 1920 && window.innerHeight === 1080;
}

function updateFullscreenButton() {
  const restore = browserIsFullscreen();
  const label = t(restore ? "restoreWindow" : "fullscreen");
  fullscreenBtn.classList.toggle("restore", restore);
  fullscreenBtn.title = label;
  fullscreenBtn.setAttribute("aria-label", label);
}

async function actionFullscreen() {
  if (!isPlayStationBrowser() || backgroundInteractionLocked() || browserLayoutPending) return;
  const restore = browserIsFullscreen();
  browserLayoutPending = true;
  try {
    await apiForm("/api/browser/layout", {
      restore: restore ? "1" : "0",
      lang: document.documentElement.lang,
      hash: historyHash(cwd)
    });
  } catch (err) {
    showActionFailed(t(restore ? "restoreWindow" : "fullscreen"), err.message);
  } finally {
    browserLayoutPending = false;
  }
}

function actionExit() {
  if (!confirm(t("exitConfirm"))) return;
  setStatus(t("exiting"));
  exitBtn.disabled = true;
  api("/api/exit").catch(err => {
    exitBtn.disabled = false;
    showActionFailed(t("exit"), err.message);
  });
}

refreshBtn.addEventListener("click", () => load(cwd, false, false, false, undefined, true));
document.getElementById("mkdirBtn").addEventListener("click", () => {
  if (busy || loadingPath) return;
  const path = cwd;
  const name = (prompt(t("mkdirPrompt")) || "").trim();
  if (!name) return;
  runImmediateAction(t("mkdir"), () => api("/api/mkdir", { path, name }));
});
pasteBtn.addEventListener("click", actionPaste);
installPkgBtn.addEventListener("click", actionInstallSelectedPkgs);
extractBtn.addEventListener("click", actionExtractSelected);
clearClipboardBtn.addEventListener("click", cancelSelection);
uploadBtn.addEventListener("click", () => chooseUpload(uploadFilesEl));
uploadMenuBtn.addEventListener("click", () => setUploadMenu(!uploadMenuPinned));
uploadFolderBtn.addEventListener("click", () => chooseUpload(uploadFolderEl));
for (const input of [uploadFilesEl, uploadFolderEl]) {
  input.addEventListener("cancel", finishUploadPicker);
  input.addEventListener("change", () => {
    finishUploadPicker();
    uploadFiles(input.files);
  });
}
if (!isPlayStationBrowser()) {
  setupDropUpload();
  document.querySelector(".toolbar").addEventListener("scroll", positionUploadMenu);
  window.addEventListener("resize", positionUploadMenu);
  if (window.matchMedia("(hover: hover)").matches) {
    uploadMenuEl.addEventListener("mouseenter", () => {
      if (!uploadMenuBtn.disabled && uploadOptionsEl.hidden) setUploadMenu(true, false);
    });
    for (const el of [uploadMenuEl, uploadOptionsEl]) {
      el.addEventListener("mouseleave", event => {
        if (!uploadMenuPinned && !uploadMenuEl.contains(event.relatedTarget) && !uploadOptionsEl.contains(event.relatedTarget))
          setUploadMenu(false);
      });
    }
  }
}
exitBtn.addEventListener("click", actionExit);
fullscreenBtn.addEventListener("click", actionFullscreen);
window.addEventListener("resize", updateFullscreenButton);
versionEl.addEventListener("click", () => {
  if (backgroundInteractionLocked()) return;
  setModalBackgroundLocked(true);
  aboutTitleEl.textContent = "PS5 Web File Manager " + APP_VERSION;
  aboutContentEl.textContent = `A file manager for PS5 with a web UI. It is primarily intended for quickly and safely copying game dump folders from USB storage to internal storage.

Credits:
ps5-payload-dev/websrv, ps5-payload-dev/ftpsrv,
seregonwar/zftpd, itsPLK/ps5-payload-manager,
itsPLK/ps5-pkg-manager, libmicrohttpd, libsmb2,
libcurl (FTP/WebDAV), yxml (WebDAV XML),
NTFS-3G / libntfs-3g (USB NTFS),
ps5-payload-dev/sdk, etaHEN, ezremote,
owendswang/ps5-web-browser-fullscreen,
Hermes (bytecode opcode metadata).

License:
GPLv3 or later. Third-party licenses apply:
libmicrohttpd: LGPL; libsmb2: LGPLv2.1 or later.
libcurl: curl license; yxml and Hermes metadata: MIT.
libntfs-3g: GPLv2 or later, used under GPLv3 or later.
See README.md for individual project licenses and full copyright/permission notices.`;
  aboutOverlayEl.hidden = false;
  aboutContentEl.scrollTop = 0;
  aboutCloseBtn.focus();
});
aboutCloseBtn.addEventListener("click", closeAbout);
parentBtn.addEventListener("click", actionParentDirectory);
nameFilterBtn.addEventListener("click", event => {
  event.stopPropagation();
  if (busy || loadingPath) return;
  if (nameFilter) nameFilter = "";
  else {
    const value = prompt(t("nameFilterPrompt"));
    if (!value) return;
    nameFilter = value;
  }
  resetSelection(false);
  updateNameFilterButton();
  render(true);
  resetScrollTop();
});
textEditorCloseBtn.addEventListener("click", requestCloseTextEditor);
textEditorSaveBtn.addEventListener("click", saveTextEditor);
newTextBtn.addEventListener("click", actionNewText);
imagePreviewCloseBtn.addEventListener("click", closeImagePreview);
pkgInfoCloseBtn.addEventListener("click", closePkgInfo);
pkgInfoInstallBtn.addEventListener("click", installPkgFromInfo);
pkgInfoImageEl.addEventListener("error", () => {
  if (pkgInfoImageEl.getAttribute("src") !== "/icon-pkg.png") {
    pkgInfoImageEl.src = "/icon-pkg.png";
  }
});
manageSmbBtn.addEventListener("click", openSmbManager);
smbManagerAddBtn.addEventListener("click", () => addPathRow());
smbManagerCloseBtn.addEventListener("click", closeSmbManager);
pathRows.addEventListener("input", onPathInput);
pathRows.addEventListener("compositionend", onPathInput);
pathRows.addEventListener("change", event => {
  const field = event.target;
  const fields = field.form.elements;
  if (field === fields.protocol) {
    fields.port.value = "";
    setPathProtocol(field.form);
  } else if (field === fields.share) {
    applySmbShare(field);
  }
});
// Confirming a field on the PS5 keyboard must not submit the row.
pathRows.addEventListener("submit", event => event.preventDefault());
pathRows.addEventListener("click", event => {
  const button = event.target;
  if (button.name === "moveUp" || button.name === "moveDown") movePathRow(button);
  if (button.name === "apply" && !button.disabled) savePathRow(button.form);
  if (button.name === "duplicate") addPathRow(button.form);
  if (button.name === "discard") removePathRow(button.form);
});
permissionCancelBtn.addEventListener("click", requestClosePermissionDialog);
permissionApplyBtn.addEventListener("click", applyPermissionMode);
extractCancelBtn.addEventListener("click", closeExtractDialog);
extractApplyBtn.addEventListener("click", submitExtractDialog);
extractSeparateEl.addEventListener("change", () => syncExtractDestination(false));
extractCurrentEl.addEventListener("change", () => syncExtractDestination(false));
extractCustomEl.addEventListener("change", () => syncExtractDestination(true));
permissionModeEl.addEventListener("input", () => {
  if (validPermissionMode(permissionModeEl.value)) syncPermissionChecks(permissionModeEl.value);
});
permissionModeEl.addEventListener("change", validatePermissionMode);
for (const checkbox of permissionChecks) checkbox.addEventListener("change", syncPermissionMode);
window.addEventListener("resize", () => {
  if (listWindow) render();
  fitSpaceOptions();
  renderAddressPath();
  renderSinglePermissionPath();
  renderSingleExtractPath();
});
window.addEventListener("pagehide", clearHiddenFolderSizes);
document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    releaseShortcuts();
    clearHiddenFolderSizes();
  }
});
window.addEventListener("beforeunload", event => {
  if (!historyBlocked()) return;
  event.preventDefault();
  event.returnValue = "";
});
window.addEventListener("popstate", event => {
  if (rewindingRootHistory) {
    rewindingRootHistory = false;
    writeHistoryPath("/", true);
    return;
  }
  const path = browsePath(event.state && event.state.path) || historyPath();
  const remoteRootPath = isRemotePath(cwd) ? pathHistoryChain(cwd)[0] : "";
  const holdRemoteRoot = remoteRootPath && (!path || !remoteContainsPath(remoteRootPath, path) ||
    (parentPath(cwd) === cwd && parentPath(path) === path));
  if (holdRemoteRoot) writeHistoryPath(cwd, false, true);
  if (historyBlocked()) {
    writeHistoryPath(cwd, false);
    if (!aboutOverlayEl.hidden) {
      closeAbout();
      return;
    }
    if (!smbManagerOverlayEl.hidden) {
      closeSmbManager();
      return;
    }
    if (!textEditorOverlayEl.hidden) {
      requestCloseTextEditor();
      return;
    }
    if (!permissionOverlayEl.hidden) {
      requestClosePermissionDialog();
      return;
    }
    if (!extractOverlayEl.hidden) {
      closeExtractDialog();
      return;
    }
    if (!pkgInfoOverlayEl.hidden) {
      closePkgInfo();
      return;
    }
    setStatus(t("activeTask"));
    return;
  }
  if (holdRemoteRoot) return;
  if (cwd === "/" && isRemotePath(path) && !(event.state && typeof event.state.wfmDepth === "number")) {
    // A tab reloaded after an update may still have older SMB history entries.
    writeHistoryPath("/", true);
    history.back();
    return;
  }
  if (path && path !== cwd) {
    const revealPath = parentPath(cwd) === path ? cwd : "";
    loadAndReveal(path, false, false, true, null, revealPath);
  }
});
document.addEventListener("click", event => {
  if (!uploadOptionsEl.hidden && !uploadMenuEl.contains(event.target)) setUploadMenu(false);
});
document.addEventListener("mousedown", () => {
  document.body.classList.remove("keyboard-navigation");
}, true);

function ps5Key(event) {
  return event.keyCode >= 112 && event.keyCode <= 121 ? "F" + (event.keyCode - 111) : event.key;
}

if (ps5Shortcuts) {
  document.addEventListener("keyup", event => {
    const key = ps5Key(event);
    // The 4.03 browser toggles its window size on Square release.
    if (key === "F2" && (heldShortcuts.has(key) || !isShortcutInput(event.target))) event.preventDefault();
    releaseShortcuts(key);
  }, true);
  window.addEventListener("blur", () => releaseShortcuts());
}

function isShortcutInput(target) {
  return target.isContentEditable || /^(SELECT|TEXTAREA)$/.test(target.tagName) ||
    (target.tagName === "INPUT" && target.type !== "checkbox");
}

function handlePs5Shortcut(event) {
  const key = ps5Key(event);
  // PS5 can repeat keydown without event.repeat, even after the target changes.
  if (heldShortcuts.has(key)) {
    event.preventDefault();
    return true;
  }
  const step = key === "F5" ? -1 : key === "F6" ? 1 : 0;
  const shortcut = ps5Shortcuts[key];
  if (key === "F2" && !hoveredRow && listX >= 0) hoverRow(document.elementFromPoint(listX, listY));
  const button = step ? document.getElementById("spaceSelect") :
    key === "F2" ? hoveredRow && hoveredRow.querySelector("input") :
    shortcut && shortcut.button;
  if (!button || button.hidden || (step && button.length < 2)) return false;
  // Avoid browser Back/Forward while a previous path switch is still loading.
  if (step && loadingPath) {
    heldShortcuts.add(key);
    event.preventDefault();
    return true;
  }
  if (button.disabled && button !== refreshBtn) return false;
  // Always suppress Triangle's full-page reload, even while Refresh is disabled.
  if (button !== refreshBtn && (backgroundInteractionLocked() || isShortcutInput(event.target))) return false;
  event.preventDefault();
  if (!event.repeat && initLoadingEl.hidden) {
    if (button !== refreshBtn) heldShortcuts.add(key);
    if (step) {
      const index = button.stepIndex >= 0 ? button.stepIndex : button.selectedIndex;
      button.stepIndex = index < 0 ? (step > 0 ? 0 : button.length - 1) :
        (index + step + button.length) % button.length;
      button.selectedIndex = button.stepIndex;
      button.dispatchEvent(new Event("change"));
    } else if (key === "F2") {
      squareChecked = !button.checked;
      applySquareSelection(hoveredRow);
    } else if (!selected.size && (button === fileButtons.copy || button === fileButtons.move)) {
      // Scrolling can recycle the row under a stationary pointer.
      const row = listX >= 0 && findRowFromTarget(document.elementFromPoint(listX, listY));
      if (row) {
        row.classList.replace("square-hint", "show-checkbox");
        runRowAction(row, button === fileButtons.copy ? actionCopy : actionMove);
      }
    } else button.click();
  }
  return true;
}

document.addEventListener("keydown", event => {
  if (ps5Shortcuts && event.cancelable && handlePs5Shortcut(event)) return;
  if (event.key === "Backspace" && !isPlayStationBrowser() && !event.defaultPrevented &&
      !event.isComposing && !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey &&
      !isShortcutInput(event.target)) {
    event.preventDefault();
    if (!event.repeat && initLoadingEl.hidden && !historyBlocked()) actionParentDirectory();
    return;
  }
  if (listWindow && !isPlayStationBrowser() && !backgroundInteractionLocked()) {
    if ((event.ctrlKey || event.metaKey) && (event.key === "f" || event.key === "F")) {
      // Let native Find search the entire directory on demand.
      const { items, top, bottom, start, end } = listWindow;
      filesEl.replaceChild(buildRows(items, 0, start), top);
      filesEl.replaceChild(buildRows(items, end, items.length), bottom);
      listWindow = null;
    } else if (event.key === "Tab" && event.target === (event.shiftKey ? versionEl : nameFilterBtn)) {
      // Enter at the first or last item even after scrolling to the middle.
      contentEl.scrollTop = event.shiftKey ? contentEl.scrollHeight : 0;
      updateListWindow();
    }
  }
  if (event.key === "Tab" || event.keyCode === 9 ||
      (event.keyCode >= 37 && event.keyCode <= 40)) {
    document.body.classList.add("keyboard-navigation");
  }
  const tabOverlay = !aboutOverlayEl.hidden ? aboutOverlayEl : !smbManagerOverlayEl.hidden ? smbManagerOverlayEl : null;
  if (tabOverlay && (event.key === "Tab" || event.keyCode === 9)) {
    const buttons = Array.from(tabOverlay.querySelectorAll("select:not(:disabled), input:not(:disabled), button:not(:disabled)"))
      .filter(button => button.offsetParent !== null);
    if (!buttons.length) { event.preventDefault(); return; }
    const first = buttons[0];
    const last = buttons[buttons.length - 1];
    if (event.shiftKey && (document.activeElement === first || !tabOverlay.contains(document.activeElement))) {
      first.blur();
      last.focus();
      event.preventDefault();
    } else if (!event.shiftKey && (document.activeElement === last || !tabOverlay.contains(document.activeElement))) {
      first.focus();
      event.preventDefault();
    }
    return;
  }
  if (event.key !== "Escape" && event.keyCode !== 27) return;
  let handled = true;
  if (!aboutOverlayEl.hidden) closeAbout();
  else if (!smbManagerOverlayEl.hidden) closeSmbManager();
  else if (!extractOverlayEl.hidden) closeExtractDialog();
  else if (!permissionOverlayEl.hidden) requestClosePermissionDialog();
  else if (!pkgInfoOverlayEl.hidden) closePkgInfo();
  else if (!imagePreviewOverlayEl.hidden) closeImagePreview();
  else if (!textEditorOverlayEl.hidden) requestCloseTextEditor();
  else handled = false;
  if (!handled) return;
  event.preventDefault();
  event.stopPropagation();
}, true);
document.querySelector("thead").addEventListener("click", event => {
  if (busy || loadingPath) return;
  if (parentBtn.contains(event.target)) return;
  let target = event.target;
  while (target && target.tagName !== "TH") target = target.parentNode;
  if (target && target.getAttribute("data-sort")) setSort(target.getAttribute("data-sort"));
});
for (const [overlay, close] of [
  [aboutOverlayEl, closeAbout],
  [smbManagerOverlayEl, closeSmbManager],
  [textEditorOverlayEl, requestCloseTextEditor],
  [imagePreviewOverlayEl, closeImagePreview],
  [pkgInfoOverlayEl, closePkgInfo],
  [permissionOverlayEl, requestClosePermissionDialog],
  [extractOverlayEl, closeExtractDialog]
]) {
  overlay.addEventListener("click", event => {
    if (event.target === overlay) close();
  });
}
document.querySelector(".shell").addEventListener("click", event => {
  if (!backgroundInteractionLocked()) return;
  event.preventDefault();
  event.stopPropagation();
}, true);
touchRowTools.addListener(event => {
  if (!event.matches) return;
  for (const row of filesEl.rows) fillRowTools(row);
});
filesEl.addEventListener("focusin", event => {
  const row = findRowFromTarget(event.target);
  if (row) {
    fillRowTools(row);
    focusRow(row);
  }
});
filesEl.addEventListener("change", event => {
  if (backgroundInteractionLocked()) {
    event.preventDefault();
    return;
  }
  const row = findRowFromTarget(event.target);
  if (row && event.target.type === "checkbox") {
    if (!isPlayStationBrowser()) selectionAnchor = row.fileItem;
    selectRow(row, event.target.checked);
  }
});
filesEl.addEventListener("click", event => {
  if (busy || loadingPath) {
    event.preventDefault();
    return;
  }
  if (event.shiftKey && event.target.closest(".select-hit")) {
    if (isPlayStationBrowser() || backgroundInteractionLocked()) return;
    const row = findRowFromTarget(event.target);
    if (!row) return;
    // Firefox does not forward Shift-clicks on the label to its checkbox.
    const shiftLabel = event.target.type !== "checkbox";
    const checked = shiftLabel ? !selected.has(row.fileItem.path) : event.target.checked;
    if (selectionAnchor) selectBetween(selectionAnchor, row.fileItem, checked);
    if (shiftLabel) {
      event.preventDefault();
      selectionAnchor = row.fileItem;
      selectRow(row, checked);
    }
    return;
  }
  const target = event.target.closest("button");
  if (!target || target.disabled) return;
  const row = findRowFromTarget(target);
  if (!row) return;
  const item = row.fileItem;
  if (target.classList.contains("row-tool")) {
    event.preventDefault();
    event.stopPropagation();
    runRowAction(row, FILE_ACTIONS[target.dataset.action]);
    return;
  }
  focusRow(row);
  if (target.classList.contains("size-action")) return measureFolder(target, item.path);
  if (target.classList.contains("mode-action")) {
    event.preventDefault();
    event.stopPropagation();
    return openPermissionDialog(item);
  }
  if (!target.classList.contains("row-action")) return;
  if (item.type === "d") {
    setTimeout(async () => {
      if (!await load(item.path, undefined, false, true, "push")) {
        await load(cwd, false, true);
      }
    }, 0);
  }
  else if (isPkgPackage(item)) openPkgInfo(item);
  else if (isElfFile(item)) launchElf(item);
  else if (isSupportedArchive(item)) openExtractDialogForItems([item]);
  else if (isPreviewableImage(item)) openImagePreview(item);
  else if (isEditableText(item)) openTextEditor(item);
  else selectRow(row, !selected.has(item.path));
});
selectAllEl.addEventListener("change", async () => {
  if (busy || loadingPath) {
    selectAllEl.checked = selected.size > 0 && selected.size === visibleEntries().length;
    return;
  }
  const checked = selectAllEl.checked;
  await updateListRows(() => {
    if (!checked) return selected.clear();
    const visible = visibleEntries();
    selectRange(visible, 0, visible.length - 1, true);
  }, syncRowSelection);
});
contentEl.addEventListener("mousemove", event => {
  document.body.classList.remove("keyboard-navigation");
  if (ps5Shortcuts) {
    listX = event.clientX;
    listY = event.clientY;
  }
  if (!hoverPaused || squareChecked !== null) hoverRow(event.target);
});
contentEl.addEventListener("mouseleave", () => {
  listX = -1;
  clearHoverPath();
});
contentEl.addEventListener("scroll", () => {
  updateListWindow();
  if (squareChecked !== null && listX >= 0) {
    // Scrolling under a stationary pointer does not reliably fire mousemove.
    hoverRow(document.elementFromPoint(listX, listY));
    return;
  }
  hoverPaused = true;
  clearHoverPath();
  clearTimeout(hoverResumeTimer);
  hoverResumeTimer = setTimeout(() => {
    hoverPaused = false;
  }, 160);
});

async function init() {
  await loadLanguage();
  initFileTypes();
  applyStaticText();
  setupWorkspace();
  readSavedSort();
  updateSortHeaders();
  cwd = historyPath() || readSavedPath();
  await refreshSpaces(false, "initial");
  seedHistoryPath(cwd);
  if (initLoadingEl) initLoadingEl.hidden = true;
  await pollTasks();
  if (busy) {
    setStatus(t("activeTask"));
    return;
  }
  if (!initialListPending || await load(cwd) || cwd === "/") return;
  if (cwd !== "/data" && await load("/data", undefined, false, false, "seed")) return;
  await load("/", undefined, false, false, "seed");
}

init();
setInterval(pollTasks, 1000);
