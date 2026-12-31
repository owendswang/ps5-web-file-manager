"use strict";
const workspaceIcons = {
  disk:"M5 4h14l3 11v4a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1v-4L5 4Zm-3 11h20M6 17.5h1m3 0h1",
  network:"M3 4h18v12H3zM8 20h8m-4-4v4",
  star:"m12 2 3 6.5 7 1-5 5 1 7-6-3.5-6 3.5 1-7-5-5 7-1Z",
  folder:"M2 7V5a1 1 0 0 1 1-1h6l3 3h9a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1Z",
  manageSmb:"M3 7h5m4 0h9M3 17h10m4 0h4M8 4h4v6H8zM13 14h4v6h-4z",
  parent:"m14 5-7 7 7 7", search:"M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0Zm-2 5 6 6",
  copy:"M9 8h11v13H9zM5 16H3V3h11v2",
  move:"M2 12h18m-6-6 6 6-6 6M4 7V4h5M4 17v3h5",
  rename:"m4 15 12-12 5 5L9 20l-6 1Zm9-9 5 5",
  delete:"M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15m-8 4v7m4-7v7",
  download:"M12 3v12m-5-5 5 5 5-5M3 15v5h18v-5",
  upload:"M12 16V3m-5 5 5-5 5 5M3 15v5h18v-5",
  newText:"M14 3H5v18h14V8Zm0 0v6h5M9 13h6m-6 4h4",
  mkdir:"M2 7V4h7l3 3h10v13H2ZM9 14h6m-3-3v6",
  refresh:"M20 10a8 8 0 1 0-1 7m1-13v6h-6",
  uploadFolder:"M3 5h6l3 3h9v12H3zM12 18v-7m-3 3 3-3 3 3",
  paste:"M8 5H4v16h16V5h-4M8 3h8v5H8zM8 13h8m-8 4h6"
};
function wsIcon(key) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg","svg");
  svg.setAttribute("viewBox","0 0 24 24");
  svg.setAttribute("aria-hidden","true");
  svg.setAttribute("class","wsIcon");
  const line = document.createElementNS(svg.namespaceURI,"path");
  line.setAttribute("d",workspaceIcons[key] || workspaceIcons.folder);
  svg.appendChild(line);
  return svg;
}
function folderSymbol(classes) {
  const icon = document.createElement("span");
  icon.className = classes + " blueFolder";
  icon.setAttribute("aria-hidden","true");
  return icon;
}
const wsId = id => document.getElementById(id);
const wsText = (zh,en) => document.documentElement.lang === "zh-CN" ? zh : en;

function wsButton(key,label,action) {
  const b = document.createElement("button");
  b.type = "button";
  b.title = label;
  b.appendChild(wsIcon(key));
  const span = document.createElement("span");
  span.textContent = label;
  b.appendChild(span);
  b.addEventListener("click",action);
  return b;
}
function setupWorkspace() {
  if (isPlayStationBrowser()) {
    const tvLogo = folderSymbol("icon");
    document.querySelector(".top-left").insertBefore(tvLogo,pathEl);
    return;
  }
  wsId("mark").appendChild(folderSymbol("icon"));
  wsId("railBottom").appendChild(wsButton("manageSmb",t("manageSmb"),()=>manageSmbBtn.click()));
  wsId("navigation").appendChild(wsButton("parent",t("parent"),()=>parentBtn.click()));
  const find = wsId("quickFind"), input = find.querySelector("input");
  find.insertBefore(wsIcon("search"),input);
  input.placeholder = wsText("搜索当前目录","Search folder");
  input.setAttribute("aria-label",input.placeholder);
  input.addEventListener("input",()=>{
    if (backgroundInteractionLocked()) return;
    nameFilter = input.value;
    resetSelection(false);
    updateNameFilterButton();
    render(true);
    resetScrollTop();
  });
  for (const key of ["copy","move","rename","delete","download","upload","refresh","newText","mkdir"]) {
    const button = wsId(key+"Btn");
    button.title = t(key);
    button.setAttribute("aria-label",t(key));
    button.insertBefore(wsIcon(key),button.firstChild);
  }
  setupFileMenu();
}
function updateWorkspaceCount(total,count,locked) {
  if (isPlayStationBrowser()) return;
  const input = wsId("quickFind").querySelector("input");
  input.disabled = locked;
  if (input.value !== nameFilter) input.value = nameFilter;
  wsId("navigation").firstChild.disabled = parentBtn.disabled;
  wsId("railBottom").firstChild.disabled = manageSmbBtn.disabled;
  wsId("countLabel").hidden = !count && !nameFilter;
  wsId("countLabel").textContent = count ? wsText("已选 "+count+" / "+total,count+" of "+total+" selected") :
    wsText(total+" 项",total+(total===1?" item":" items"));
}
function updateWorkspacePath(path) {
  if (isPlayStationBrowser()) return;
  wsId("folderTitle").textContent = path.split("/").filter(Boolean).pop() || wsText("根目录","Root");
  const rows = Array.from(wsId("locations").querySelectorAll("button"));
  let active = null;
  for (const b of rows) {
    b.removeAttribute("aria-current");
    const p = b.dataset.path;
    if ((cwd===p || cwd.startsWith(p.replace(/\/$/,"")+"/")) &&
        (!active || active.dataset.path.length < p.length)) active = b;
  }
  if (active) active.setAttribute("aria-current","location");
}
function updateLocations(select) {
  if (isPlayStationBrowser()) return;
  const rail = wsId("locations");
  rail.textContent = "";
  function heading(text) {
    const h = document.createElement("h3");
    h.textContent = text;
    rail.appendChild(h);
  }
  heading(wsText("位置","Locations"));
  const root = wsButton("folder",wsText("根目录","Root"),()=>{
    if (!spaceNavigationLocked()) load("/",undefined,false,true,"seed");
  });
  root.dataset.path = "/";
  rail.appendChild(root);
  const options = Array.from(select.options);
  for (const custom of [false,true]) {
    const group = options.filter(o=>!!(o.disk.item.custom || isRemotePath(o.value))===custom);
    if (custom && group.length) heading(wsText("快捷路径","Shortcuts"));
    for (const o of group) {
      const {item,label,suffix} = o.disk;
      const b = wsButton(isRemotePath(o.value)?"network":custom?"star":"disk",label,()=>{
        if (spaceNavigationLocked()) return;
        select.selectedIndex = o.index;
        select.dispatchEvent(new Event("change"));
      });
      b.dataset.path = o.value;
      b.title = o.title;
      if (item.available !== false && item.available !== null && item.total>0 && item.free>=0 && !item.custom) {
        const bar = document.createElement("progress");
        bar.max = item.total;
        bar.value = Math.max(0,item.total-item.free);
        b.lastChild.appendChild(bar);
      }
      if (suffix) {
        const note = document.createElement("small");
        note.textContent = suffix.replace(/^[（( ]+|[）) ]+$/g,"");
        b.lastChild.appendChild(note);
      }
      rail.appendChild(b);
    }
  }
}
function setupFileMenu() {
  const menu = document.createElement("div");
  menu.id = "fileMenu";
  menu.hidden = true;
  menu.setAttribute("role","menu");
  document.body.appendChild(menu);
  let origin;
  function close() { menu.hidden = true; }
  function add(icon,label,run) {
    const b = wsButton(icon,label,()=>{
      close();
      if (!backgroundInteractionLocked()) run();
    });
    b.setAttribute("role","menuitem");
    if (icon==="delete") b.className = "destructive";
    menu.appendChild(b);
  }
  function action(key) {
    const b = wsId(key+"Btn");
    if (!b || b.hidden || b.disabled) return;
    add(key,key==="paste"?pasteVerbEl.textContent:t(key==="installPkg"?"install":key),()=>b.click());
  }
  function divider() { menu.appendChild(document.createElement("hr")); }
  document.addEventListener("contextmenu",event=>{
    close();
    if (backgroundInteractionLocked() || !initLoadingEl.hidden || isShortcutInput(event.target) ||
        event.target.closest("a,[contenteditable],#rail,.window-actions,#quickFind") ||
        (!event.target.closest(".shell") && event.target!==document.body) || !uploadOptionsEl.hidden) return;
    const row = event.target.closest("#files tr");
    event.preventDefault();
    menu.textContent = "";
    menu.scrollTop = 0;
    origin = document.activeElement;
    if (row && row.fileItem) {
      const item = row.fileItem;
      if (!selected.has(item.path)) {
        resetSelection();
        selectRow(row,true);
        selectionAnchor = item;
      }
      if (selected.size===1) {
        if (item.type==="d" || isEditableText(item) || isPreviewableImage(item) || isPkgPackage(item))
          add("folder",wsText("打开","Open"),()=>row.querySelector(".row-action").click());
        if (item.type==="d") add("star",t("favorite"),()=>actionFavorite(item));
        action("rename");
        divider();
      }
      ["copy","move","download","extract","installPkg"].forEach(action);
      if (!pasteBtn.hidden) action("paste");
      divider();
      action("delete");
    } else {
      ["mkdir","newText","upload","uploadFolder"].forEach(action);
      divider();
      if (!pasteBtn.hidden) action("paste");
      if (visibleEntries().length) add("copy",selectAllEl.checked?wsText("取消全选","Deselect all"):wsText("全选","Select all"),()=>selectAllEl.click());
      action("refresh");
    }
    menu.hidden = false;
    menu.style.left = Math.max(6,Math.min(event.clientX,innerWidth-menu.offsetWidth-6))+"px";
    menu.style.top = Math.max(6,Math.min(event.clientY,innerHeight-menu.offsetHeight-6))+"px";
    menu.querySelector("button").focus({preventScroll:true});
  });
  document.addEventListener("focusin",e=>{ if (!menu.contains(e.target)) close(); });
  document.addEventListener("mousedown",e=>{if (!menu.contains(e.target)) close();},true);
  document.addEventListener("scroll",e=>{if (e.target!==menu) close();},true);
  window.addEventListener("blur",close);
  window.addEventListener("resize",close);
  document.addEventListener("keydown",e=>{
    if (menu.hidden) return;
    if (e.key==="Tab") return close();
    if (!["Escape","ArrowUp","ArrowDown","Backspace"].includes(e.key)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.key==="Escape" || e.key==="Backspace") {
      close();
      if (origin) origin.focus({preventScroll:true});
      return;
    }
    const list = Array.from(menu.querySelectorAll("button"));
    list[(list.indexOf(document.activeElement)+(e.key==="ArrowUp"?-1:1)+list.length)%list.length].focus();
  },true);
}
