"use strict";
// Trang Store: kho gói công khai của Javis OS, cài kỹ năng, trợ lý, quy trình, thẻ kết nối vào Tèo. Bố cục theo Javis Store.
// Dùng chung tiện ích trong app.js, icon và goPage trong shell.js, lkSheet trong channels.js.
Object.assign(state, { shelf: "all", shelfGroup: "", shelfFind: "", shelfPage: 0 });
const SHELF = [["all", "Tất cả"], ["best", "Khuyên dùng"], ["agent", "Trợ lý"], ["skill", "Kỹ năng"], ["workflow", "Quy trình"], ["tool", "Công cụ"], ["connector", "Kết nối"], ["bundle", "Trọn bộ"]];
const PACK_ICON = { agent: "bot", skill: "puzzle", workflow: "workflow", tool: "toolbox", connector: "plug", bundle: "package" };
const SHELF_SIZE = 24;
const packDay = t => (t || "").slice(0, 10).split("-").reverse().join("/");
// So chữ không cần gõ dấu.
const flat = t => t.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replaceAll("đ", "d");

function packIcon(p) {
  // Mỗi gói một màu cố định, tính từ mã gói.
  const hue = [...p.id].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 360, 7);
  const box = el("span", { className: "st-ico" }, icon(PACK_ICON[p.kind] || "package", 24));
  box.style.setProperty("--hue", hue);
  if (p.icon) {
    const img = el("img", { src: "/api/store-icon/" + p.id, alt: "", loading: "lazy", onload: () => { box.replaceChildren(img); box.classList.add("img"); } });
    img.onerror = () => img.remove();
    box.append(img);
  }
  return box;
}

async function viewStore(renew) {
  if (renew !== true && !viewStore.data) main.replaceChildren(el("p", { className: "dim" }, "Đang mở kho..."));
  const data = renew === true ? await post("store-refresh") : await get("store");
  viewStore.data = data;
  if (state.view === "store") drawStore();
}

function drawStore() {
  const all = viewStore.data.packs;
  const onTab = p => state.shelf === "all" || (state.shelf === "best" ? !!p.repo : p.kind === state.shelf);
  const tab = all.filter(onTab), groups = {};
  tab.forEach(p => { groups[p.group] = (groups[p.group] || 0) + 1; });
  const again = change => { Object.assign(state, { shelfPage: 0 }, change); drawStore(); };
  const words = flat(state.shelfFind).split(/\s+/).filter(Boolean);
  const list = tab.filter(p => (!state.shelfGroup || (state.shelfGroup === "have" ? p.have : p.group === state.shelfGroup)) && words.every(w => flat(`${p.name} ${p.about} ${p.id} ${p.author}`).includes(w)))
    .sort((a, b) => !!a.no - !!b.no);  // gói không cài được xếp cuối
  const pages = Math.max(1, Math.ceil(list.length / SHELF_SIZE)), at = Math.min(state.shelfPage, pages - 1);
  const find = el("input", { type: "search", value: state.shelfFind, placeholder: "Tìm trong Store...", ariaLabel: "Tìm trong Store" });
  find.oninput = () => { clearTimeout(drawStore.timer); drawStore.timer = setTimeout(() => { again({ shelfFind: find.value }); const f = main.querySelector(".st-find input"); f.focus(); f.setSelectionRange(f.value.length, f.value.length); }, 250); };
  const zip = el("input", { type: "file", accept: ".zip", hidden: true, onchange: () => zip.files[0] && busy(fromZip, "Đang đọc...", async () => {
    const file = zip.files[0];
    zip.value = "";
    const r = await fetch("/api/store-zip", { method: "POST", headers: { "X-Teo": "1" }, body: file }), seen = await r.json();
    if (!r.ok) throw new Error(seen.error || "Không đọc được gói này");
    packSheet(seen);
  }) });
  const fromZip = btn([icon("upload-cloud"), "Cài từ tệp .zip"], () => zip.click());
  const renew = btn([icon("refresh-cw"), "Làm mới"], () => busy(renew, "Đang lấy...", () => viewStore(true)));
  const nav = (id, name, n) => el("button", { type: "button", className: state.shelfGroup === id ? "on" : "", ariaPressed: String(state.shelfGroup === id), onclick: () => again({ shelfGroup: id }) }, el("span", {}, name), el("small", {}, n));
  const names = Object.keys(groups).sort((a, b) => a.localeCompare(b, "vi"));
  const pick = options([["", "Tất cả nhóm"], ["have", "Đã cài"], ...names.map(g => [g, `${g} (${groups[g]})`])], state.shelfGroup);
  pick.ariaLabel = "Nhóm";
  pick.onchange = () => again({ shelfGroup: pick.value });
  const turn = n => { state.shelfPage = n; drawStore(); main.scrollTop = 0; };
  main.replaceChildren(el("div", { className: "st" },
    el("div", { className: "st-bar" }, el("div", { className: "st-tabs" }, SHELF.map(([id, name]) => el("button", { type: "button", className: id === state.shelf ? "on" : "", ariaPressed: String(id === state.shelf), onclick: () => again({ shelf: id, shelfGroup: "" }) },
      name, id !== "all" && el("small", {}, all.filter(p => id === "best" ? p.repo : p.kind === id).length)))), LOCAL && el("div", { className: "st-do" }, renew, fromZip, zip)),
    el("div", { className: "st-body" },
      el("div", { className: "st-main" },
        el("div", { className: "st-find" }, find, pick, el("span", { className: "dim" }, list.length + " gói")),
        el("div", { className: "st-grid" }, list.slice(at * SHELF_SIZE, (at + 1) * SHELF_SIZE).map(packCard)),
        !list.length && lkBlank("search", "Không thấy gói nào", "Thử từ khác hoặc chọn Tất cả."),
        pages > 1 && el("div", { className: "st-pages" }, el("button", { type: "button", disabled: !at, onclick: () => turn(at - 1) }, "Trước"), el("span", {}, `Trang ${at + 1}/${pages}`), el("button", { type: "button", disabled: at === pages - 1, onclick: () => turn(at + 1) }, "Sau")),
        el("p", { className: "dim" }, "Gói do cộng đồng Javis OS viết. Tèo tải về, cho bạn xem bên trong rồi mới cài.")),
      el("nav", { className: "st-side", ariaLabel: "Nhóm" }, el("b", {}, "Nhóm"), nav("", "Tất cả", tab.length), nav("have", "Đã cài", tab.filter(p => p.have).length), names.map(g => nav(g, g, groups[g]))))));
}

function packCard(p) {
  const act = p.no ? el("p", { className: "st-no" }, icon("info", 14), p.no)
    : !LOCAL ? p.have && el("p", { className: "st-have" }, icon("check", 14), "Đã cài")
    : el("div", { className: "st-act" }, !p.gone && (p.have !== p.version) && openPack(p.id, p.have ? "Cập nhật" : "Cài đặt"),
      p.have && el("span", { className: "st-have grow" }, icon("check", 14), "Đã cài " + "v" + p.have), p.have && btn([icon("trash-2", 14), "Gỡ"], async () => {
        if (!confirm(`Gỡ gói ${p.name}? Kỹ năng, trợ lý, quy trình nó thêm sẽ vào Thùng rác 30 ngày.`)) return;
        await post("store-remove", { id: p.id });
        toast("Đã gỡ " + p.name);
        viewStore();
      }, "bad"));
  return el("article", { className: "st-card" + (p.no ? " no" : "") },
    el("div", { className: "st-head" }, packIcon(p), el("div", { className: "st-tags" }, p.code && el("span", { className: "st-code", title: "Gói có kèm chương trình" }, "Có chạy mã"), el("span", {}, p.group))),
    el("h3", {}, p.name, btn(icon("info", 15), () => packAbout(p), "st-info", "Xem chi tiết " + p.name)),
    el("p", { className: "st-about" }, p.about),
    el("small", {}, [p.id, "v" + p.version, p.author].filter(Boolean).join(" · ")),
    p.repo && el("small", {}, "Cập nhật từ tác giả ", el("a", { href: "https://github.com/" + p.repo, target: "_blank", rel: "noopener" }, p.repo), p.synced && ` · bản mới nhất lấy ngày ${packDay(p.synced)}`),
    act);
}

function packAbout(p) {
  lkSheet([packIcon(p), el("b", { className: "grow" }, p.name)], el("p", {}, p.about),
    el("dl", { className: "st-facts" }, [["Mã gói", p.id], ["Bản", p.version], ["Tác giả", p.author], ["Cập nhật", packDay(p.updated)], ["Giấy phép", p.license || "Tác giả chưa ghi. Dùng riêng thì được, muốn bán hay phát lại thì hỏi tác giả."]].filter(r => r[1]).flatMap(([a, b]) => [el("dt", {}, a), el("dd", {}, b)])),
    p.source && el("p", {}, el("a", { href: p.source, target: "_blank", rel: "noopener" }, "Trang của tác giả", icon("external-link", 13))),
    p.no ? el("p", { className: "lk-risk" }, icon("info", 15), el("span", {}, p.no)) : LOCAL && !p.gone && p.have !== p.version && el("div", { className: "lk-foot" }, openPack(p.id, p.have ? "Cập nhật" : "Cài đặt")));
}

// Nút tải gói về xem. done: việc làm sau khi cài, mặc định vẽ lại Store.
function openPack(id, text, className = "go", done) {
  const b = btn([icon("download"), text], e => { e.stopPropagation(); return busy(b, "Đang tải...", async () => { const seen = await post("store-look", { id }); main.querySelectorAll("dialog").forEach(d => d.close()); packSheet(seen, done); }); }, className);
  return b;
}

// Những gì có trong gói, xem xong mới cài.
function packSheet(p, done) {
  const go = btn([icon("download"), p.have ? "Cập nhật" : "Cài"], () => busy(go, "Đang cài...", async () => {
    const r = await post("store-install", { id: p.id });
    sheet.close();
    toast("Đã cài " + p.name + (r.kept.length ? `. Giữ nguyên bản bạn đang có: ${r.kept.join(", ")}` : ""));
    done ? done() : viewStore();
  }), "go");
  const names = list => el("ul", { className: "st-list" }, list.slice(0, 40).map(n => el("li", {}, n)), list.length > 40 && el("li", {}, `và ${list.length - 40} mục nữa`));
  const sheet = lkSheet([icon("package", 20), el("b", { className: "grow" }, p.name)],
    el("p", { className: "dim" }, `Bản ${p.version}${p.license ? " · giấy phép " + p.license : " · tác giả chưa ghi giấy phép"}. Cài xong Tèo sẽ có thêm:`),
    p.items.map(([label, list]) => [el("h4", {}, `${label} (${list.length})`), names(list)]).flat(),
    p.notes.map(n => el("p", { className: "lk-risk" }, icon("info", 15), el("span", {}, n))),
    p.scripts.length > 0 && el("div", { className: "lk-risk" }, icon("triangle-alert", 15), el("span", {}, `Gói kèm ${p.scripts.length} file chương trình. Tèo không tự chạy, chỉ chạy khi bạn bật Terminal và bấm Cho phép.`, names(p.scripts))),
    p.runs.length > 0 && el("div", { className: "lk-risk" }, icon("triangle-alert", 15), el("span", {}, "Khi bạn kết nối, thẻ này chạy chương trình tải từ internet trên máy bạn, có quyền như bạn. Chỉ cài nếu tin tác giả.", names(p.runs))),
    el("p", { className: "dim" }, "Kỹ năng và trợ lý là lời dặn cho AI do người khác viết. Tèo vẫn làm trong mức quyền bạn đã chọn."),
    el("div", { className: "lk-foot" }, btn("Huỷ", () => sheet.close()), go));
}

VIEWS.store = () => viewStore();
