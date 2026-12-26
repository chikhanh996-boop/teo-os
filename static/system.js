"use strict";
// Các trang nhóm Hệ thống: Cài đặt chung, Giọng nói, Tài nguyên máy, Bảo mật, Thùng rác. Khối dựng chung cho cả power.js và phone.js.
const setCard = (title, sub, ...kids) => el("section", { className: "card set" }, el("div", { className: "set-h" }, el("b", {}, title), sub && el("p", { className: "dim" }, sub)), ...kids);
const sysPill = (text, kind = "") => el("span", { className: "pill " + kind }, text);
const statBox = (label, value) => el("div", { className: "stat" }, el("b", {}, String(value)), el("span", {}, label));
const infoCell = (label, value) => el("div", {}, el("small", {}, label), el("b", { title: value }, value));
const lineList = (rows, none) => rows.length ? el("div", { className: "lines" }, rows) : el("p", { className: "none" }, none);
const pageBox = (cls, ...kids) => el("div", { className: "pg " + cls }, ...kids);

VIEWS.general = async () => {
  const mode = localStorage.getItem("teo-theme") || "auto";
  const [s, g, soul] = await Promise.all([get("settings"), get("gate"), get("soul")]);
  if (state.view !== "general") return;
  const again = () => show("general"), brain = s.brains.find(b => b.id === s.brain), onOff = v => v ? "Đang bật" : "Đang tắt";
  const system = setCard("Hệ thống", "Trạng thái hiện tại của Tèo trên máy này.",
    el("div", { className: "cells" }, infoCell("Bộ não", brain ? brain.name.split(" (")[0] : "Chưa chọn"), infoCell("Model", brain?.model || "Chưa chọn"),
      g.remote ? [infoCell("Mã 2 lớp", onOff(g.twofa)), infoCell("Thiết bị đã đăng nhập", String(g.devices.length))]
        : [infoCell("Truy cập từ xa", onOff(g.link.url)), infoCell("Khởi động cùng Windows", onOff(g.autostart))]),
    el("div", { className: "row", style: "margin-top:12px" }, btn([icon("cpu"), " Đổi bộ não"], () => goPage("models")), btn([icon("circle-user"), " Tài khoản"], () => goPage("account"))));
  const look = setCard("Giao diện", "Màu nền của Tèo trên thiết bị này.",
    el("div", { className: "seg" }, [["dark", "Tối"], ["light", "Sáng"], ["auto", "Tự động"]].map(([id, name]) => btn(name, () => { setTheme(id); again(); }, mode === id ? "on" : ""))));
  main.replaceChildren(pageBox("", system, soulCard(soul, again), look, petCard(again), ...(g.remote
    ? [pushCard(g), el("p", { className: "dim" }, "Truy cập từ xa và khởi động cùng Windows chỉ chỉnh được khi ngồi trước máy tính.")]
    : [linkCard(g, again), startCard(g, again)])));
};
VIEWS.voice = async () => {
  const card = await voiceCard();
  if (state.view === "voice") main.replaceChildren(card);
};

// ---------- Tài nguyên máy ----------
const percentUsed = (free, total) => total ? 100 - Math.round(100 * free / total) : 0;
VIEWS.machine = async () => {
  const tab = state.machineTab || "all";
  const m = await get("machine");
  if (state.view !== "machine" || (state.machineTab || "all") !== tab) return;
  const gb = n => (n / 2 ** 30).toFixed(1) + " GB";
  const bar = percent => el("div", { className: "meter" }, el("i", { className: percent > 85 ? "hot" : "", style: `width:${percent}%` }));
  const tile = (pic, tone, label, percent, note) => el("div", { className: "res " + tone }, el("div", { className: "res-h" }, el("span", { className: "res-ic" }, icon(pic, 18)), el("small", {}, label)),
    el("b", {}, percent + "%"), bar(percent), el("div", { className: "dim" }, note));
  const kv = (k, v) => el("div", { className: "kv" }, el("span", {}, k), el("b", {}, v));
  const note = el("p", { className: "dim" }, "Số liệu của máy tính đang chạy Tèo. Đo lại mỗi 5 giây khi bạn mở trang này.");
  const total = m.disks.reduce((t, d) => t + d.total, 0), free = m.disks.reduce((t, d) => t + d.free, 0);
  if (tab === "disks") main.replaceChildren(m.disks.length ? el("div", { className: "disks" }, m.disks.map(d => {
    const p = percentUsed(d.free, d.total);
    return el("div", { className: "card disk" }, el("div", { className: "ring" + (p > 90 ? " hot" : ""), style: `--pct:${p}%`, role: "img", ariaLabel: `Đã dùng ${p}%` }, el("span", {}, p + "%")),
      el("div", { className: "grow" }, el("b", {}, "Ổ " + d.name), kv("Đã dùng", gb(d.total - d.free)), kv("Còn trống", gb(d.free)), kv("Tổng", gb(d.total))));
  })) : el("p", { className: "none" }, "Không đọc được ổ nào."), note);
  else main.replaceChildren(el("div", { className: "res-grid" }, tile("cpu", "t1", "CPU", m.cpu, m.cores + " luồng xử lý"),
    tile("layers", "t2", "RAM", percentUsed(m.ram.free, m.ram.total), `${gb(m.ram.total - m.ram.free)} / ${gb(m.ram.total)}`),
    tile("database", "t3", "Ổ lưu trữ", percentUsed(free, total), "Còn trống " + gb(free)),
    m.gpus.map(g => tile("monitor", "t4", "Card đồ hoạ", g.load, g.name))),
  ...m.gpus.map(g => setCard(g.name, "Card đồ hoạ đang gánh việc dựng hình và AI chạy trên máy.",
    kv("Đang tải", g.load + "%"), bar(g.load), kv("Bộ nhớ", `${g.used} / ${g.total} MB`), bar(percentUsed(g.total - g.used, g.total)), kv("Nhiệt độ", g.heat + "°C"))),
  setCard("Ổ lưu trữ", "", m.disks.map(d => el("div", { className: "kv wide" }, el("span", {}, "Ổ " + d.name), bar(percentUsed(d.free, d.total)), el("b", {}, "Còn " + gb(d.free)))),
    el("div", { className: "row", style: "margin-top:12px" }, btn("Xem từng ổ", () => goPage("machine", 1)))), note);
  clearTimeout(state.machineTimer);
  state.machineTimer = setTimeout(() => state.view === "machine" && VIEWS.machine().catch(() => {}), 5000);
};

// ---------- Nhật ký bảo mật ----------
VIEWS.security = async () => {
  const [rows, g] = await Promise.all([get("security"), get("gate")]);
  if (state.view !== "security") return;
  const row = (k, v, ok) => el("div", { className: "kv" }, el("span", {}, k), sysPill(v, ok ? "ok" : "warn"));
  main.replaceChildren(pageBox("slim", setCard("Tổng quan", "", row("Mật khẩu", g.password ? "Đã đặt" : "Chưa đặt", g.password), row("Mã 2 lớp", g.twofa ? "Đang bật" : "Chưa bật", g.twofa),
    el("div", { className: "kv" }, el("span", {}, "Thiết bị đang đăng nhập"), el("b", {}, String(g.devices.length)))),
  setCard("Nhật ký bảo mật", "200 việc gần nhất liên quan tới đăng nhập, mật khẩu, key, kết nối và quyền dùng máy. Thấy dòng lạ thì đổi mật khẩu và đăng xuất thiết bị ở tab Tài khoản.",
    rows.length ? el("div", { className: "scroll" }, el("table", { className: "log" }, el("tr", {}, ["Lúc", "Việc", "Chi tiết", "Từ đâu"].map(h => el("th", {}, h))),
      rows.map(r => el("tr", {}, [r.created.replace("T", " ").slice(0, 16), r.what, r.detail, r.place].map(v => el("td", {}, v || ""))))))
      : el("p", { className: "none" }, "Chưa có sự kiện nào."))));
};

// ---------- Thùng rác ----------
const BIN_KINDS = { notes: "Ghi chú", chats: "Cuộc chat", projects: "Phim", episodes: "Tập phim", shots: "Cảnh", skills: "Kỹ năng", roles: "Trợ lý", flows: "Quy trình", teams: "Nhóm trợ lý", loops: "Việc lặp", watches: "Theo dõi web", memories: "Trí nhớ", tasks: "Nhắc hẹn", chat_groups: "Thư mục chat" };
VIEWS.bin = async () => {
  const items = await get("bin"), act = (id, action) => post("bin", { id, action }).then(() => show("bin"));
  if (state.view !== "bin") return;
  main.replaceChildren(pageBox("", el("div", { className: "bar-h" }, el("h2", {}, "Thùng rác", el("small", {}, String(items.length))),
    el("p", { className: "dim" }, "Thứ bạn xoá trong Tèo nằm ở đây 30 ngày. File xoá ở trang Tệp tin thì nằm trong Thùng rác của Windows.")),
  lineList(items.map(i => el("div", { className: "line" }, el("span", { className: "line-ic" }, icon("trash-2", 18)),
    el("div", { className: "grow" }, el("b", {}, i.title), el("div", { className: "meta" }, sysPill(BIN_KINDS[i.kind] || i.kind), "Xoá lúc " + time(i.created))),
    btn([icon("undo-2"), " Khôi phục"], async () => { await act(i.id, "restore"); toast("Đã khôi phục"); }), btn("Xoá hẳn", () => confirm(`Xoá hẳn "${i.title}"? Không lấy lại được.`) && act(i.id, "delete"), "bad"))), "Thùng rác trống.")));
};
