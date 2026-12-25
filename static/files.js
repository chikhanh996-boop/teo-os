"use strict";
// Trang Tệp tin: tìm, đi giữa các thư mục, xem, sửa, tạo, đổi tên, xoá, tải file. Bố cục theo trang Tệp tin của Javis.
const enc = encodeURIComponent, base = path => path.split("/").pop();
const FILE = { image: /\.(png|jpe?g|webp|gif)$/i, sound: /\.(mp3|m4a|og[ga]|wav)$/i, video: /\.(mp4|mov|webm)$/i, pdf: /\.pdf$/i };
const leave = () => !state.dirty || confirm("Phần vừa sửa chưa lưu. Bỏ luôn?") && !(state.dirty = false);
addEventListener("beforeunload", e => { if (state.dirty) e.preventDefault(); });
const fileIcon = path => FILE.image.test(path) ? "image" : FILE.sound.test(path) ? "file-audio" : FILE.video.test(path) ? "play" : /\.(csv|xlsx?)$/i.test(path) ? "file-spreadsheet"
  : /\.json$/i.test(path) ? "file-code" : /\.(pdf|docx)$/i.test(path) ? "file-type" : /\.(md|txt|srt)$/i.test(path) ? "file-text" : "file";
const mini = (pic, title, onclick, on) => btn(icon(pic, 14), onclick, "br-mini" + (on ? " on" : ""), title);
const fileSize = n => n < 1024 ? n + " B" : n < 1048576 ? (n / 1024).toFixed(1) + " KB" : (n / 1048576).toFixed(1) + " MB";

// Ô tìm có kính lúp và hai chip "Tên / Nội dung", dùng chung cho trang Tệp tin và cột ghi chú của Nơ-ron.
// run(chữ, kiểu) chạy khi bấm Enter, đổi chip, xoá trắng ô; live thì chạy theo từng chữ gõ.
function findBox(hint, run, live, mode = "name", q = "") {
  const input = el("input", { type: "search", value: q, placeholder: hint[mode], ariaLabel: "Tìm", spellcheck: false, autocomplete: "off" });
  const go = () => run(input.value.trim(), mode);
  const chips = el("div", { className: "br-modes" }, [["name", "Tên"], ["content", "Nội dung"]].map(([m, text]) => btn(text, () => {
    mode = m;
    input.placeholder = hint[m];
    [...chips.children].forEach((c, i) => c.classList.toggle("on", i === (m === "name" ? 0 : 1)));
    go();
  }, "br-chip" + (m === mode ? " on" : ""))));
  input.oninput = () => { if (live || !input.value) go(); };
  return { input, chips, box: el("form", { className: "br-find", onsubmit: e => { e.preventDefault(); go(); } }, icon("search", 14), input) };
}

async function viewFiles() {
  const { folder } = await get("settings");
  const send = async files => { for (const f of files) await uploadFile(f, "&dir=" + enc(state.folder)); toast(`Đã gửi ${files.length} file`); openDir(state.folder); };
  const list = el("div", { className: "tt-list", ondragover: e => e.preventDefault(), ondrop: e => { e.preventDefault(); send([...e.dataTransfer.files]); } });
  const shown = el("div", { className: "tt-open" }), crumbs = el("div", { className: "tt-crumb" }), meta = el("span", { className: "tt-meta" }), zip = el("span");
  const act = async (what, path, more = {}) => { const r = await post("file-do", { do: what, path, ...more }); await openDir(state.folder); return r; };
  const save = (kind, path, text) => el("a", { href: `/api/${kind}?dl=1&path=${enc(path)}`, download: "" }, icon("download", 14), " " + text);
  // Một dòng: biểu tượng loại file, tên, dung lượng, các nút nhỏ. Dòng kết quả tìm (có f.line) thêm đường dẫn và nút Vị trí.
  const row = f => {
    const name = base(f.path), found = f.line !== undefined, open = () => f.dir ? openDir(f.path) : openFile(f.path);
    return el("div", { className: "tt-row" },
      el("button", { type: "button", className: "tt-name", title: f.path, onclick: open }, icon(f.dir ? "folder" : fileIcon(f.path), 18),
        el("span", {}, name, found && el("small", {}, f.path + (f.line ? ": " + f.line : "")))),
      el("span", { className: "tt-size" }, f.dir || found ? "" : fileSize(f.size)),
      el("span", { className: "tt-acts" },
        !f.dir && btn(/\.(md|txt|csv|json|srt)$/i.test(f.path) ? "Sửa" : "Xem", open, "", "Mở " + name),
        found && btn("Vị trí", () => openDir(f.path.split("/").slice(0, -1).join("/")), "", "Mở thư mục chứa " + name),
        btn("Đổi tên", async () => { const to = prompt("Tên mới", name); if (to?.trim() && to !== name) await act("rename", f.path, { name: to }); }, "", "Đổi tên " + name),
        save(f.dir ? "zip" : "raw", f.path, f.dir ? "Zip" : "Tải"),
        btn("Xoá", async () => { if (confirm(`Bỏ "${name}"${f.dir ? " và mọi thứ bên trong" : ""} vào Thùng rác của Windows?`)) await act("delete", f.path); }, "bad", "Xoá " + name)));
  };
  const draw = (items, none = "Thư mục trống.") => list.replaceChildren(...items.map(row), ...(items.length ? [] : [el("p", { className: "tt-none" }, none)]));
  const up = btn([icon("arrow-up", 15), " Lên"]);
  async function openDir(path) {
    draw(await get("files?path=" + enc(path)));
    state.folder = path;
    const parts = path ? path.split("/") : [];
    crumbs.replaceChildren(btn([icon("house", 15), " Thư mục làm việc"], () => openDir("")), ...parts.flatMap((p, i) => [" / ", btn(p, () => openDir(parts.slice(0, i + 1).join("/")))]));
    up.hidden = !path;
    up.onclick = () => openDir(parts.slice(0, -1).join("/"));
    zip.replaceChildren(save("zip", path, "Tải thư mục"));
    find.input.value = "";
    meta.textContent = "Tìm trong cả thư mục làm việc";
  }
  // Backend tìm tên và nội dung trong một lượt; kết quả khớp tên thì không kèm dòng chữ, nên chip "Tên" chỉ giữ các kết quả đó.
  const seek = async (q, mode) => {
    if (!q) return openDir(state.folder);
    meta.textContent = "Đang tìm...";
    const found = (await get("files?q=" + enc(q))).filter(f => mode === "content" || !f.line);
    draw(found, `Không thấy file nào hợp với "${q}".`);
    meta.textContent = `${found.length} kết quả · ${mode === "content" ? "tên và nội dung" : "tên file"}`;
  };
  const find = findBox({ name: "Tìm theo tên file, Enter để tìm", content: "Tìm trong tên và nội dung file, Enter để tìm" }, seek);
  const shut = () => { if (leave()) { page.classList.remove("open"); shown.replaceChildren(); } };
  // Mở file thì trang đổi sang khung xem, sửa; bấm mũi tên hoặc dấu X để về danh sách.
  async function openFile(path) {
    if (!leave()) return;
    const url = "/api/raw?path=" + enc(path), kind = Object.keys(FILE).find(k => FILE[k].test(path));
    const tools = [btn([icon("message-circle"), " Hỏi Tèo về file này"], async () => { if (!leave()) return; state.pin = path; state.chat = (await post("chats", { title: base(path), group_id: state.group })).id; show("chat"); }, "go"),
      save("raw", path, "Tải về")];
    const fill = (...body) => {
      shown.replaceChildren(el("div", { className: "br-bar" }, mini("arrow-left", "Về danh sách", shut), icon(fileIcon(path)), el("b", { className: "grow" }, path), tools, mini("x", "Đóng file", shut)),
        el("div", { className: "tt-file" }, ...body));
      page.classList.add("open");
    };
    if (kind === "image") return fill(el("img", { src: url, alt: path, className: "preview" }));
    if (kind === "sound") return fill(el("audio", { src: url, controls: true, style: "width:100%" }));
    if (kind === "video") return fill(el("video", { src: url, controls: true, className: "preview" }));
    if (kind === "pdf") tools.push(el("a", { href: url, target: "_blank" }, icon("external-link", 14), " Mở bản gốc"));
    fill(el("p", { className: "dim" }, "Đang mở..."));
    let file;
    try { file = await get("file?path=" + enc(path)); } catch (e) { return fill(el("p", { className: "dim" }, "Không xem trước được: " + e.message + ". Bạn vẫn tải về được.")); }
    tools.push(wikiButton({ path }));
    if (!file.stamp) return fill(el("pre", { style: "white-space:pre-wrap;max-height:70vh;margin:0" }, file.text));
    const text = el("textarea", { value: file.text, rows: 20, ariaLabel: "Nội dung file", spellcheck: false });
    const count = el("span", { className: "dim grow" }), view = el("div", { className: "page", hidden: true });
    const tally = () => { count.textContent = `${text.value.trim() ? text.value.trim().split(/\s+/).length : 0} chữ${state.dirty ? " · chưa lưu" : ""}`; };
    const store = btn([icon("save"), " Lưu (Ctrl+S)"], () => busy(store, "Đang lưu...", async () => {
      const sent = text.value;
      file.stamp = (await post("file-do", { do: "save", path, text: sent, stamp: file.stamp })).stamp;
      state.dirty = text.value !== sent;
      tally();
      toast("Đã lưu. Bản cũ được cất lại phòng khi cần.");
    }), "go");
    text.oninput = () => { state.dirty = true; tally(); };
    text.onkeydown = e => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") { e.preventDefault(); if (!store.disabled) store.click(); } };
    const flip = btn("Xem", () => { view.hidden = !view.hidden; text.hidden = !view.hidden; flip.textContent = view.hidden ? "Xem" : "Sửa"; if (!view.hidden) view.innerHTML = md(text.value); });
    tally();
    fill(text, view, el("div", { className: "row", style: "margin-top:9px" }, store, /\.md$/i.test(path) && flip, count));
  }
  const make = (what, ask) => async () => { const name = prompt(ask); if (!name?.trim()) return; const r = await act(what, state.folder, { name: name.trim() }); what === "mkdir" ? openDir(r.path) : openFile(r.path); };
  const picker = el("input", { type: "file", multiple: true, hidden: true });
  picker.onchange = () => send([...picker.files]);
  const path = el("input", { value: folder, ariaLabel: "Thư mục làm việc" });
  const page = el("div", { className: "tt" },
    el("div", { className: "tt-browse" },
      el("div", { className: "tt-find" }, find.box, find.chips, meta),
      el("div", { className: "tt-bar" }, crumbs, el("div", { className: "tt-tools" }, up, btn("+ Thư mục", make("mkdir", "Tên thư mục mới")), btn("+ File", make("new", "Tên file mới, ví dụ: kich-ban.md")),
        btn([icon("file-up", 15), " Tải lên"], () => picker.click(), "", "Tải file từ máy lên thư mục đang mở (kéo thả vào danh sách cũng được)"), picker, zip,
        LOCAL && btn([icon("folder-open", 15), " Mở bằng Explorer"], () => post("open-folder")), btn(icon("refresh-cw", 15), () => openDir(state.folder), "", "Tải lại"))),
      list,
      LOCAL && el("details", { className: "card tt-folder" }, el("summary", {}, "Đổi thư mục làm việc"),
        el("p", { className: "dim" }, "Tèo chỉ đọc và viết trong thư mục này. File Tèo đọc sẽ được gửi tới bộ não AI đang dùng, nên đừng để mật khẩu hay giấy tờ riêng ở đây."),
        el("form", { className: "row", onsubmit: async e => { e.preventDefault(); await post("folder", { path: path.value }); state.folder = ""; state.pin = null; toast("Đã đổi thư mục"); show("files"); } }, path, el("button", { className: "go" }, "Lưu")))),
    shown);
  main.replaceChildren(page);
  await openDir(state.folder).catch(() => openDir(""));
}
VIEWS.files = viewFiles;
