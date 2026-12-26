"use strict";
// Khung trang: menu theo nhóm, thanh trên, tab của từng trang. Bố cục theo Javis OS.
// Mỗi tab: [tên, view trong VIEWS, các khoá state cần đặt, biểu tượng].
const PAGES = {
  chat: { name: "Trò chuyện", icon: "message-circle", bare: true, tabs: [["Trò chuyện", "chat"]] },
  tasks: { name: "Nhiệm vụ", icon: "list-checks", bare: true, tabs: [["Nhiệm vụ", "tasks"]] },
  film: { name: "Phim", icon: "play", bare: true, tabs: [["Phim", "film"]] },
  crew: { name: "Cộng sự", icon: "bot", bare: true, tabs: [["Cộng sự", "crew", { crewTab: "roles" }], ["Quy trình", "crew", { crewTab: "flows" }]] },
  team: { name: "Team", icon: "users", bare: true, tabs: [["Team", "crew", { crewTab: "teams" }]] },
  customers: { name: "Chatbot", icon: "messages-square", tabs: [["Hội thoại", "customers", { botTab: "inbox" }], ["Bot", "customers", { botTab: "bots" }], ["Thống kê", "customers", { botTab: "stats" }]] },
  notes: { name: "Nơ-ron", icon: "brain-cog", bare: true, tabs: [["Đồ thị", "notes", { noteTab: "graph" }], ["Ghi chú", "notes", { noteTab: "list" }], ["Việc trong ghi chú", "notes", { noteTab: "todo" }], ["Các kho", "notes", { noteTab: "vaults" }]] },
  files: { name: "Tệp tin", icon: "folder", tabs: [["Tệp tin", "files"]] },
  learn: { name: "Tự học", icon: "lightbulb", tabs: [["Tự học", "notes", { noteTab: "learn" }], ["Trí nhớ", "mind"], ["GitHub", "notes", { noteTab: "github" }]] },
  skills: { name: "Kỹ năng", icon: "puzzle", tabs: [["Kỹ năng", "crew", { crewTab: "skills" }]] },
  tools: { name: "Công cụ", icon: "toolbox", tabs: [["Công cụ", "power", { powerTab: "tools" }]] },
  term: { name: "Terminal", icon: "terminal", tabs: [["Terminal", "power", { powerTab: "term" }]] },
  browser: { name: "Trình duyệt", icon: "globe", tabs: [["Trình duyệt", "power", { powerTab: "browser" }]] },
  apps: { name: "Ứng dụng", icon: "layout-grid", tabs: [["Ứng dụng", "connect"]] },
  store: { name: "Store", icon: "package", tabs: [["Store", "store"]] },
  channels: { name: "Kênh Admin", icon: "send", tabs: [["Kênh Admin", "channels"]] },
  api: { name: "Webhook & API", icon: "webhook", tabs: [["Webhook", "power", { powerTab: "api", apiKind: "hook" }], ["Token API", "power", { powerTab: "api", apiKind: "api" }]] },
  models: { name: "Models", icon: "cpu", tabs: [["Cloud Model", "settings", { modelTab: "cloud" }, "globe"], ["Local Model", "settings", { modelTab: "local" }, "cpu"]] },
  machine: { name: "Tài nguyên máy", icon: "gauge", tabs: [["Tổng quan", "machine", { machineTab: "all" }], ["Ổ lưu trữ", "machine", { machineTab: "disks" }]] },
  settings: { name: "Cài đặt", icon: "settings", tabs: [["Chung", "general"], ["Giọng nói", "voice"], ["Mức dùng", "power", { powerTab: "usage" }], ["Sao lưu", "power", { powerTab: "backup" }], ["Cập nhật", "power", { powerTab: "update" }], ["Thùng rác", "bin"]] },
  account: { name: "Tài khoản", icon: "circle-user", tabs: [["Tài khoản", "phone"], ["Bảo mật", "security"]] },
};
const MENU = [["Làm việc", "square-kanban", ["tasks", "film", "crew", "team", "customers"]], ["Bộ não", "brain", ["notes", "files", "learn"]],
  ["Năng lực", "zap", ["skills", "tools", "term", "browser"]], ["Kết nối", "plug", ["apps", "store", "channels", "api"]]];
const FOOT = ["Hệ thống", "settings", ["models", "machine", "settings", "account"]];
Object.assign(state, { page: "chat", tabAt: {}, powerTab: "tools" });

function icon(name, size = 16) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  const set = { viewBox: "0 0 24 24", width: size, height: size, fill: "none", stroke: "currentColor", "stroke-width": 2, "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true", class: "ic" };
  for (const k in set) svg.setAttribute(k, set[k]);
  svg.innerHTML = LucideIcons[name] || "";  // icons.js là file của app, không phải chữ người dùng
  return svg;
}
const tabOf = page => PAGES[page].tabs[state.tabAt[page] || 0];

// Tìm trang và tab ứng với view sắp vẽ, để mã cũ gọi show("crew") vẫn sáng đúng mục menu.
function place(view) {
  const fits = t => t[1] === view && Object.entries(t[2] || {}).every(([k, v]) => state[k] === v);
  if (fits(tabOf(state.page))) return;
  for (const exact of [true, false]) for (const p of [state.page, ...Object.keys(PAGES)]) {
    const i = PAGES[p].tabs.findIndex(t => exact ? fits(t) : t[1] === view);
    if (i < 0) continue;
    state.page = p;
    state.tabAt[p] = i;
    if (!exact) Object.assign(state, PAGES[p].tabs[i][2]);
    return;
  }
}
function drawHead() {
  const p = PAGES[state.page], at = state.tabAt[state.page] || 0;
  document.getElementById("content").className = p.bare ? "bare" : p.side ? "side" : "";
  document.getElementById("pagehead").replaceChildren(el("h1", {}, p.name), p.tabs.length > 1 ? el("div", { className: "tabs" },
    p.tabs.map((t, i) => el("button", { type: "button", className: i === at ? "on" : "", ariaCurrent: i === at ? "page" : null, onclick: () => goPage(state.page, i) }, t[3] ? icon(t[3], 18) : "", t[0]))) : "");
  document.querySelectorAll("#rail button[data-page]").forEach(b => b.classList.toggle("on", b.dataset.page === state.page));
  const group = [...MENU, FOOT].find(g => g[2].includes(state.page));
  if (group) openGroup(group[0]);
}
async function render(view) {
  if (state.view === "chat" && view !== "chat") state.abort?.abort();
  const keep = state.view === view ? main.scrollTop : 0;
  state.view = view;
  drawHead();
  await VIEWS[view]();
  main.scrollTop = keep;
  if (view === "notes") drawVaults().catch(() => {});
  brainLabel();
}
async function show(view) {
  if (state.dirty && !leave()) return;
  place(view);
  await render(view);
}
async function goPage(page, tab) {
  if (state.dirty && !leave()) return;
  state.page = page;
  if (tab !== undefined) state.tabAt[page] = tab;
  Object.assign(state, tabOf(page)[2]);
  document.body.classList.remove("drawer");
  await render(tabOf(page)[1]);
}

// ---------- Cột menu ----------
function openGroup(name) {
  document.querySelectorAll("#nav .group").forEach(g => g.classList.toggle("open", g.dataset.group === name));
}
function navButton(id) {
  const p = PAGES[id];
  return el("button", { type: "button", title: p.name, data: { page: id }, onclick: () => goPage(id) }, icon(p.icon), el("span", { className: "name" }, p.name),
    id === "customers" && el("i", { id: "waiting", hidden: true }));
}
function navGroup([name, pic, ids], foot) {
  const head = el("button", { type: "button", className: "group" + (foot ? " open" : ""), data: { group: name }, onclick: () => foot || openGroup(head.classList.contains("open") ? "" : name) },
    icon(pic, 14), el("span", { className: "name" }, name));
  if (!foot) head.prepend(icon("chevron-right", 12)), head.firstChild.classList.add("caret");
  return [head, el("div", { className: "items" }, ids.map(navButton))];
}
function drawRail() {
  document.getElementById("nav").replaceChildren(navButton("chat"), ...MENU.flatMap(g => navGroup(g)));
  const slim = el("button", { type: "button", title: "Thu gọn hoặc mở rộng menu", ariaLabel: "Thu gọn hoặc mở rộng menu", onclick: () => localStorage.setItem("teo-slim", document.body.classList.toggle("slim") ? "1" : "") }, icon("panel-left"));
  document.getElementById("railfoot").replaceChildren(...navGroup(FOOT, true), el("div", { className: "ver" }, el("span", {}, "Tèo OS · bản riêng"), slim));
  document.body.classList.toggle("slim", !!localStorage.getItem("teo-slim"));
}

// ---------- Thanh trên ----------
function setTheme(mode) {
  localStorage.setItem("teo-theme", mode);
  applyTheme(mode);
  document.getElementById("themeBtn").replaceChildren(icon(document.documentElement.dataset.theme === "dark" ? "moon" : "sun", 18));
}
async function drawVaults() {
  const k = await get("knowledge"), pick = document.getElementById("vault");
  pick.replaceChildren(...k.vaults.filter(v => !v.trashed).map(v => el("option", { value: v.id }, `${v.name} (${v.notes})`)));
  pick.value = k.vault;
}
async function brainLabel() {
  const s = await get("settings"), b = s.brains.find(x => x.id === s.brain);
  document.getElementById("brain").textContent = `${b.name.split(" (")[0]} · ${b.model || "chưa chọn model"}`;
}
async function poll() {
  const n = (await get("inbox?read=0")).length, badge = document.getElementById("unread");
  if (n > (poll.last ?? n) && !state.abort) pet("happy", 8000, "Có thư mới trong Hộp thư nè!");
  poll.last = n;
  badge.hidden = !n;
  badge.textContent = n;
  // Kết quả việc nền vừa về cuộc chat đang mở thì vẽ lại, giữ nguyên chữ đang gõ.
  if (state.view === "chat" && state.chat && !state.call && !state.abort && (await get("messages?chat_id=" + state.chat)).some(m => m.id > state.seen && m.brain === "Việc nền") && !state.abort) {
    state.draft = document.getElementById("say").value;
    show("chat");
  }
}

// ---------- Khởi động ----------
drawRail();
document.getElementById("menu").append(icon("menu", 18));
document.getElementById("bell").prepend(icon("bell", 18));
document.getElementById("vaultbox").prepend(icon("brain", 18));
document.getElementById("menu").onclick = () => document.body.classList.toggle("drawer");
document.getElementById("scrim").onclick = () => document.body.classList.remove("drawer");
document.getElementById("bell").onclick = () => show("inbox");
document.getElementById("brain").onclick = () => goPage("models");
document.getElementById("themeBtn").onclick = () => { setTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark"); if (state.view === "general") show("general"); };
document.getElementById("vault").onchange = async e => { await post("vault", { action: "use", id: Number(e.target.value) }); state.note = null; show(state.view); };
setTheme(localStorage.getItem("teo-theme") || "auto");
// Mở thẳng một trang bằng địa chỉ: #inbox (thông báo đẩy), hoặc #p=models&t=0.
addEventListener("DOMContentLoaded", async () => {
  const me = await get("gate").catch(() => null);
  if (!me && document.body.classList.contains("locked")) return;
  if (me?.staff) return staffMode(me.staff);
  setInterval(() => poll().catch(() => {}), 15000);
  poll().catch(() => {});
  drawVaults().catch(() => {});
  const want = new URLSearchParams(location.hash.slice(1));
  if (location.hash === "#inbox") return show("inbox");
  const page = PAGES[want.get("p")] ? want.get("p") : "chat";
  goPage(page, Math.min(Number(want.get("t")) || 0, PAGES[page].tabs.length - 1));
});
