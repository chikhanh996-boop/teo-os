"use strict";
// Trang Nơ-ron (ba cột: kho ghi chú, đồ thị hoặc trang ghi chú, hội thoại) và trang Tự học, GitHub. Bố cục theo Javis.
Object.assign(state, { noteTab: "graph", noteFind: "", noteMode: "name" });

const plain = s => s.toLowerCase().replace(/đ/g, "d").normalize("NFD").replace(/\p{M}/gu, "").trim();
const linksIn = text => [...text.matchAll(/\[\[([^\[\]|#\n]+)(?:[|#][^\[\]\n]*)?\]\]/g)].map(m => plain(m[1]));
const openNote = id => { state.note = id; state.noteTab = "list"; state.noteEdit = false; show("notes"); };
const wikiButton = what => {
  const b = btn([icon("book-open"), " Viết thành wiki"], () => busy(b, "Đang đọc...", async () => {
    await post("ingest", what);
    toast("Tèo đang viết wiki, xong sẽ báo trong Hộp thư.");
  }), "", "AI chắt tài liệu này thành các trang wiki trong kho đang mở");
  return b;
};
const noteHome = () => { state.noteTab = "graph"; show("notes"); };
const noteBar = (pic, title, ...tools) => el("div", { className: "br-bar" }, icon(pic), title, tools, mini("x", "Đóng, về đồ thị", noteHome));
// Chat thật nằm ở trang Trò chuyện: mở một cuộc chat mới, điền sẵn câu hỏi, người dùng bấm gửi ở đó.
async function askTeo(text, title = "") {
  state.chat = (await post("chats", { title, group_id: state.group })).id;
  state.draft = text;
  goPage("chat");
}

async function viewNotes() {
  const k = await get("knowledge");
  if (state.noteTab === "learn" || state.noteTab === "github") {
    const body = await (state.noteTab === "learn" ? noteLearn : noteGithub)(k);
    if (state.view === "notes") main.replaceChildren(el("div", { className: "th" }, body));
    return;
  }
  const [list, chats] = await Promise.all([get("notes?vault_id=" + k.vault), get("chats")]), notes = list.reverse();
  if (state.noteTab === "list" && !notes.length) state.noteTab = "graph";
  const note = state.noteTab === "list" ? notes.find(n => n.id === state.note) || notes[0] : null;
  const add = async title => { state.note = (await post("notes", { title })).id; state.noteTab = "list"; state.noteEdit = true; show("notes"); };
  const mid = await { list: () => notePage(note, notes, add), graph: () => noteGraph(add), todo: () => noteTodo(notes), vaults: () => noteVaults(k) }[state.noteTab]();
  if (state.view !== "notes") return;
  const flip = side => () => localStorage.setItem("teo-nr-" + side, page.classList.toggle("no" + side) ? "1" : "");
  const page = el("div", { className: "nr" + ["left", "right"].map(s => localStorage.getItem("teo-nr-" + s) ? " no" + s : "").join("") },
    noteSide(k, notes, note, add, flip("left")), el("section", { className: "nr-mid" }, mid), noteTalk(chats, note, flip("right")));
  main.replaceChildren(page);
  page.querySelector("svg.graph")?.dispatchEvent(new Event("ready"));
}
VIEWS.notes = viewNotes;

// ---------- Cột trái: ghi chú của kho đang mở ----------
function noteSide(k, notes, note, add, flip) {
  const tree = el("div", { className: "nr-tree" }), go = tab => () => { state.noteTab = tab; show("notes"); };
  const node = (n, hit) => el("button", { type: "button", className: "nr-node" + (n.id === note?.id ? " on" : ""), title: n.title, onclick: () => openNote(n.id) },
    icon(n.kind === "wiki" ? "book-open" : "file-text", 14), el("span", {}, n.title, hit && el("small", {}, hit)));
  const group = (name, items) => items.length ? [el("details", { open: true }, el("summary", {}, icon("chevron-right", 12), name, el("i", {}, items.length)), items.map(n => node(n)))] : [];
  const none = text => el("p", { className: "nr-none" }, text);
  const fill = async (q, mode) => {
    Object.assign(state, { noteFind: q, noteMode: mode });
    if (!q) return tree.replaceChildren(...(notes.length ? [...group("Wiki", notes.filter(n => n.kind === "wiki")), ...group("Ghi chú của bạn", notes.filter(n => n.kind !== "wiki"))] : [none("Kho này chưa có ghi chú nào.")]));
    const named = notes.filter(n => plain(n.title).includes(plain(q)));
    if (mode === "name") return tree.replaceChildren(...(named.length ? named.map(n => node(n)) : [none("Không thấy ghi chú nào.")]));
    if (q.length < 3) return tree.replaceChildren(none("Gõ ít nhất 3 chữ để tìm trong nội dung."));
    const found = await get("find-notes?q=" + enc(q)), words = plain(q).split(/\s+/).filter(w => w.length > 2);
    if (q !== state.noteFind || mode !== state.noteMode) return;
    tree.replaceChildren(...found.map(n => node(n, (n.body.split("\n").find(l => words.some(w => plain(l).includes(w))) || "").slice(0, 90))), ...(found.length ? [] : [none("Không thấy ghi chú nào.")]));
  };
  const find = findBox({ name: "Tìm theo tên, gõ không dấu cũng được", content: "Tìm trong nội dung ghi chú" }, fill, true, state.noteMode, state.noteFind);
  fill(state.noteFind, state.noteMode);
  return el("aside", { className: "nr-left" },
    el("div", { className: "nr-head" }, el("span", { className: "nr-label" }, "Kho"), el("span", { className: "nr-tools" },
      mini("plus", "Ghi chú mới", () => add("Ghi chú mới")), mini("folder-plus", "Các kho: thêm, đổi tên, bỏ kho", go("vaults"), state.noteTab === "vaults"),
      mini("list-todo", "Việc trong ghi chú", go("todo"), state.noteTab === "todo"), mini("share-2", "Đồ thị", go("graph"), state.noteTab === "graph"),
      mini("refresh-cw", "Tải lại", () => show("notes")), mini("panel-left", "Ẩn hoặc hiện cột ghi chú", flip))),
    find.box, find.chips, tree,
    k.doing.length > 0 && el("p", { className: "nr-doing" }, icon("book-open", 14), " Đang viết wiki từ: " + k.doing.join(", ")));
}

// ---------- Cột phải: lối sang trang Trò chuyện ----------
function noteTalk(chats, note, flip) {
  const say = el("textarea", { rows: 3, placeholder: note ? `Hỏi Tèo về "${note.title}"` : "Hỏi Tèo về kho ghi chú này", ariaLabel: "Câu hỏi cho Tèo" });
  const send = () => { if (say.value.trim()) askTeo((note ? `Về ghi chú "${note.title}": ` : "") + say.value.trim(), note?.title); };
  say.onkeydown = e => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); } };
  return el("aside", { className: "nr-right" },
    el("div", { className: "nr-head" }, el("span", { className: "nr-label" }, "Hội thoại"), el("span", { className: "nr-tools" },
      mini("maximize", "Mở trang Trò chuyện", () => goPage("chat")), mini("panel-left", "Ẩn hoặc hiện cột hội thoại", flip))),
    el("div", { className: "nr-tree" }, chats.length ? [...chats].reverse().slice(0, 40).map(c => el("button", { type: "button", className: "nr-node", title: "Mở cuộc chat này", onclick: () => { state.chat = c.id; goPage("chat"); } },
      icon("message-circle", 14), el("span", {}, c.title || "Cuộc chat chưa đặt tên"))) : el("p", { className: "nr-none" }, "Chưa có cuộc chat nào.")),
    el("form", { className: "nr-ask", onsubmit: e => { e.preventDefault(); send(); } }, say, el("button", { className: "go" }, icon("send"), " Hỏi ở trang Trò chuyện"),
      el("small", {}, "Câu hỏi được điền sẵn sang trang Trò chuyện. Tèo tự đọc ghi chú liên quan trong kho đang mở.")));
}

// ---------- Cột giữa: trang đọc và sửa một ghi chú ----------
function notePage(note, notes, add) {
  const path = "notes/" + note.id, editing = state.noteEdit || !note.body.trim();
  const byTitle = new Map(notes.map(n => [plain(n.title), n]));
  const back = notes.filter(n => n.id !== note.id && linksIn(n.body).includes(plain(note.title)));
  let content;
  if (editing) {
    content = auto(el("textarea", { value: note.body, ariaLabel: "Nội dung", placeholder: "Viết ở đây. Gõ [[Tên ghi chú]] để nối sang ghi chú khác. Tèo tự đọc ghi chú liên quan khi bạn hỏi." }), path, "body");
  } else {
    // md() đã thoát HTML nên tên trong [[...]] ở đây an toàn để đặt vào thẻ.
    content = el("div", { className: "page", innerHTML: md(note.body).replace(/\[\[([^\[\]|#\n<]+)(?:[|#]([^\[\]\n<]*))?\]\]/g, (_, t, shown) => `<button type="button" class="link" data-to="${t}">${shown || t}</button>`) });
    content.querySelectorAll(".box").forEach((b, i) => { b.disabled = false; b.ariaLabel = "Đánh dấu xong"; b.onchange = () => tickNote(note.id, i, boxes(note.body)[i]?.line).finally(() => show("notes")); });
    const fences = note.body.split(FENCE).filter(p => p.startsWith("```"));
    content.querySelectorAll("pre").forEach((pre, i) => {
      const m = fences[i]?.match(/^```(dataview|tasks)\s*\n([\s\S]*?)(?:```)?$/);
      if (m) pre.replaceWith(queryBlock(m[1], m[2], notes));
    });
    content.querySelectorAll(".link").forEach(b => {
      const to = byTitle.get(plain(b.dataset.to));
      if (!to) b.classList.add("late");
      b.title = to ? "" : "Chưa có trang này, bấm để tạo";
      b.onclick = () => to ? openNote(to.id) : confirm(`Chưa có "${b.dataset.to}". Tạo ghi chú này?`) && add(b.dataset.to);
    });
  }
  return [noteBar(note.kind === "wiki" ? "book-open" : "file-text", auto(el("input", { value: note.title, ariaLabel: "Tiêu đề", className: "nr-title" }), path, "title", () => show("notes")),
    btn(editing ? [icon("eye"), " Xem"] : [icon("pencil"), " Sửa"], () => { state.noteEdit = !editing; show("notes"); }),
    note.kind !== "wiki" && wikiButton({ note: note.id }),
    btn([icon("message-circle"), " Hỏi Tèo"], () => askTeo(`Về ghi chú "${note.title}": `, note.title), "", "Sang trang Trò chuyện để hỏi về ghi chú này"),
    mini("trash-2", "Xoá ghi chú", async () => { if (await remove(path, `ghi chú "${note.title}"`)) { state.note = null; noteHome(); } })),
  el("div", { className: "nr-doc" + (editing ? " edit" : "") }, content,
    editing && el("div", { className: "dim" }, "Tự lưu khi bạn bấm ra ngoài ô."),
    editing && el("details", { className: "dim" }, el("summary", {}, "Chèn danh sách tự cập nhật"), el("p", {}, "Dán một khối như dưới đây, bấm Xem là ra kết quả từ mọi ghi chú trong kho."),
      el("pre", {}, "```tasks\nnot done\nhas due date\nsort by due\nlimit 20\n```\n\n```dataview\nTABLE status AS \"Tình trạng\", tags\nFROM #du-an\nWHERE status != \"xong\"\nSORT file.name ASC\n```"),
      el("p", {}, "Cột lấy từ phần đầu ghi chú, viết giữa hai dòng ---, ví dụ: status: đang quay. Dấu cho việc: 📅 hạn, ⏳ dự định, 🛫 bắt đầu, ⏫ ưu tiên cao, 🔽 ưu tiên thấp.")),
    note.origin && el("div", { className: "dim" }, "Viết từ: " + note.origin),
    back.length > 0 && el("div", { className: "row" }, el("span", { className: "dim" }, "Được nhắc tới trong:"), back.slice(0, 20).map(n => btn(n.title, () => openNote(n.id), "br-chip"))))];
}

// Khối ```dataview hoặc ```tasks: thay chữ bằng kết quả lọc sống.
function queryBlock(lang, text, notes) {
  const jump = n => btn(n.title, () => openNote(n.id), "br-chip");
  let r;
  try { r = Query.run(lang, text, notes); } catch (e) { return el("div", { className: "nq" }, el("p", { className: "late" }, "Khối lọc chưa đúng: " + e.message), el("pre", {}, text)); }
  const task = t => {
    const box = el("input", { type: "checkbox", className: "box", checked: t.completed, ariaLabel: t.text });
    box.onchange = () => tickNote(t.note.id, t.i, t.line).finally(() => show("notes"));
    const late = !t.completed && t.due && t.due < Query.today();
    return el("div", { className: "tt-row" }, el("label", { className: "grow" }, box, el("span", {}, t.text)), late && el("span", { className: "late" }, "Quá hạn"), jump(t.note));
  };
  const cell = v => Array.isArray(v) ? v.join(", ") : v ?? "";
  return el("div", { className: "nq" }, r.odd?.length > 0 && el("p", { className: "late" }, "Bỏ qua dòng chưa hỗ trợ: " + r.odd.join("; ")),
    !r.rows.length ? el("p", { className: "dim" }, "Không có kết quả nào.")
      : r.kind === "TASK" ? el("div", { className: "tt-list" }, r.rows.map(task))
      : r.kind === "LIST" ? el("ul", {}, r.rows.map(p => el("li", {}, jump(p.note))))
      : el("div", { className: "scroll" }, el("table", {}, el("tr", {}, !r.bare && el("th", {}, "Ghi chú"), r.cols.map(c => el("th", {}, c[1]))),
        r.rows.map(p => el("tr", {}, !r.bare && el("td", {}, jump(p.note)), r.cols.map(c => el("td", {}, cell(p[c[0]]))))))));
}

// ---------- Ô đánh dấu trong ghi chú ----------
// Các dòng "- [ ] việc", theo đúng thứ tự md() vẽ ra; bỏ qua dòng nằm trong khối mã.
function boxes(body) {
  const out = [];
  let n = 0;
  body.split(FENCE).forEach(part => {
    const lines = part.split("\n");
    if (!part.startsWith("```")) lines.forEach((line, i) => { const m = line.match(CHECKBOX); if (m) out.push({ line, at: n + i, done: m[2] !== " ", text: m[3] }); });
    n += lines.length - 1;
  });
  return out;
}
async function tickNote(id, i, line) {
  const note = (await get("notes")).find(n => n.id === id), box = note && boxes(note.body)[i];
  if (!box || box.line !== line) return toast("Ghi chú vừa đổi ở chỗ khác, thử lại nhé");
  let to = line.replace(/\[[ xX]\]/, box.done ? "[ ]" : "[x]");
  if (box.done) to = to.replace(/ ✅ \d{4}-\d\d-\d\d/, "");
  else if (/[📅⏳🛫🔁]/u.test(line)) to += " ✅ " + new Date().toLocaleDateString("sv");
  const lines = note.body.split("\n");
  lines[box.at] = to;
  await put("notes/" + id, { body: lines.join("\n") });
}
function noteTodo(notes) {
  const today = new Date().toLocaleDateString("sv");
  const due = b => b.text.match(/📅 ?(\d{4}-\d\d-\d\d)/u)?.[1] || "9999";
  const open = notes.flatMap(n => boxes(n.body).map((b, i) => ({ ...b, i, note: n }))).filter(b => !b.done).sort((a, b) => due(a).localeCompare(due(b)));
  return [noteBar("list-todo", el("b", { className: "grow" }, `Việc trong ghi chú (${open.length})`)),
    el("div", { className: "nr-doc" }, el("p", { className: "dim" }, "Mọi dòng \"- [ ] việc cần làm\" chưa xong trong kho này. Thêm 📅 2026-12-31 vào cuối dòng nếu có hạn."),
      el("div", { className: "tt-list" }, open.length ? open.map(b => {
        const box = el("input", { type: "checkbox", className: "box" });
        box.onchange = () => tickNote(b.note.id, b.i, b.line).finally(() => show("notes"));
        return el("div", { className: "tt-row" }, el("label", { className: "grow" }, box, el("span", { className: due(b) < today ? "late" : "" }, b.text)), btn(b.note.title, () => openNote(b.note.id), "br-chip"));
      }) : el("p", { className: "tt-none" }, "Không còn việc nào.")))];
}

// ---------- Cột giữa: đồ thị trên nền lưới sàn ----------
async function noteGraph(add) {
  const [g, roles, skills, flows] = await Promise.all(["graph", "roles", "skills", "flows"].map(get));
  const stat = (n, label, page, tab) => el("button", { type: "button", title: "Mở trang " + label, onclick: () => goPage(page, tab) }, el("b", {}, String(n)), el("span", {}, label));
  const stats = el("div", { className: "nr-stats" }, stat(roles.length, "Cộng sự", "crew", 0), stat(skills.length, "Kỹ năng", "skills"), stat(flows.length, "Quy trình", "crew", 1));
  const stage = (...kids) => [el("div", { className: "nr-stage" }, el("div", { className: "nr-floor" }), ...kids, stats)];
  if (!g.nodes.length) return stage(el("div", { className: "nr-empty" }, el("p", {}, "Kho này chưa có ghi chú nào. Muốn Tèo tự viết wiki: mở một file ở trang Tệp tin rồi bấm Viết thành wiki."), btn([icon("plus"), " Ghi chú mới"], () => add("Ghi chú mới"), "go")));
  const count = {};
  g.edges.forEach(e => e.forEach(id => { count[id] = (count[id] || 0) + 1; }));
  // shortcut: chỉ vẽ 250 ghi chú nhiều liên kết nhất, đổi sang canvas khi cần nhiều hơn
  const nodes = [...g.nodes].sort((a, b) => (count[b.id] || 0) - (count[a.id] || 0)).slice(0, 250)
    .map((n, i) => ({ ...n, n: count[n.id] || 0, x: Math.cos(i * 2.4) * 16 * Math.sqrt(i), y: Math.sin(i * 2.4) * 16 * Math.sqrt(i) }));
  const at = new Map(nodes.map(n => [n.id, n])), edges = g.edges.map(([a, b]) => [at.get(a), at.get(b)]).filter(([a, b]) => a && b);
  for (let step = 0, heat = 14; step < 220; step++, heat *= 0.98) {
    for (const n of nodes) { n.fx = -n.x * 0.03; n.fy = -n.y * 0.045; }
    for (let i = 0; i < nodes.length; i++) for (let j = i + 1; j < nodes.length; j++) {
      const a = nodes[i], b = nodes[j], dx = a.x - b.x, dy = a.y - b.y, f = 2600 / (dx * dx + dy * dy + 20);
      a.fx += dx * f / 20; a.fy += dy * f / 20; b.fx -= dx * f / 20; b.fy -= dy * f / 20;
    }
    for (const [a, b] of edges) {
      const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 1, f = (d - 85) * 0.06 / d;
      a.fx += dx * f; a.fy += dy * f; b.fx -= dx * f; b.fy -= dy * f;
    }
    for (const n of nodes) { const d = Math.hypot(n.fx, n.fy) || 1, m = Math.min(d, heat) / d; n.x += n.fx * m; n.y += n.fy * m; }
  }
  const svg = (tag, attrs, ...kids) => { const e = document.createElementNS("http://www.w3.org/2000/svg", tag); for (const k in attrs) e.setAttribute(k, attrs[k]); e.append(...kids); return e; };
  // Nhãn nhóm đặt phía trên cụm chấm của từng loại, kiểu chữ hoa giãn chữ.
  const labels = [["wiki", "Wiki"], ["", "Ghi chú của bạn"]].flatMap(([kind, name]) => {
    const own = nodes.filter(n => (n.kind === "wiki") === (kind === "wiki"));
    if (!own.length) return [];
    const x = own.reduce((s, n) => s + n.x, 0) / own.length, y = Math.min(...own.map(n => n.y)) - 44;
    return [svg("g", { class: "tag" }, svg("text", { x, y }, name.toUpperCase()), svg("text", { x, y: y + 16, class: "meta" }, `${own.length} ghi chú · ${Math.round(own.length * 100 / nodes.length)}% kho`.toUpperCase()))];
  });
  const xs = nodes.map(n => n.x), ys = nodes.map(n => n.y), left = Math.min(...xs) - 110, top = Math.min(...ys) - 90;
  const w = Math.max(...xs) - left + 110, h = Math.max(...ys) - top + 60;
  const pic = svg("svg", { viewBox: `${left} ${top} ${w} ${h}`, width: w, height: h, class: "graph" },
    ...edges.map(([a, b]) => svg("line", { x1: a.x, y1: a.y, x2: b.x, y2: b.y })), ...labels,
    ...nodes.map(n => {
      const r = 5 + Math.min(12, 2.2 * Math.sqrt(n.n));
      const dot = svg("g", { class: n.kind || "own", tabindex: 0, role: "link", "aria-label": n.title }, svg("title", {}, `${n.title} (${n.n} liên kết)`), svg("circle", { cx: n.x, cy: n.y, r }),
        svg("text", { x: n.x, y: n.y + r + 12 }, n.title.length > 22 ? n.title.slice(0, 21) + "…" : n.title));
      dot.onclick = () => openNote(n.id);
      dot.onkeydown = e => { if (e.key === "Enter") openNote(n.id); };
      return dot;
    }));
  const box = el("div", { className: "nr-graph" }, pic);
  pic.addEventListener("ready", () => { box.scrollLeft = (box.scrollWidth - box.clientWidth) / 2; box.scrollTop = (box.scrollHeight - box.clientHeight) / 2; });
  let zoom = 1;
  const scale = by => () => { zoom = Math.min(2.5, Math.max(0.4, zoom * by)); pic.setAttribute("width", w * zoom); pic.setAttribute("height", h * zoom); };
  return stage(box,
    el("div", { className: "nr-badge", title: "Chấm đặc là wiki, chấm rỗng là ghi chú của bạn. Chấm càng to càng nhiều liên kết; bấm để mở." }, icon("share-2", 14),
      ` ${g.nodes.length} ghi chú · ${g.edges.length} liên kết` + (g.nodes.length > nodes.length ? ` · đang vẽ ${nodes.length}` : "")),
    el("div", { className: "nr-view" }, btn(icon("type", 18), () => pic.classList.toggle("bare"), "", "Ẩn hoặc hiện tên ghi chú"), btn(icon("plus", 18), scale(1.25), "", "Phóng to"), btn(icon("minus", 18), scale(0.8), "", "Thu nhỏ")));
}

// ---------- Tự học ----------
// Một chip chọn: chấm đặc là đang chọn. Bấm là lưu ngay, nên trang không cần nút lưu riêng.
const pickChip = (text, on, run, title = "") => Object.assign(btn((on ? "● " : "○ ") + text, run, "br-pick" + (on ? " on" : ""), title), { ariaPressed: String(!!on) });
const LEARN_ICON = { memory: "brain", wiki: "book-open", skill: "sparkles", role: "bot", flow: "workflow", job: "list-todo", lesson: "lightbulb", craft: "sparkles", fix: "pencil" };
const LEARN_MODE = { try: "Tèo chỉ cho xem sẽ ghi gì, không ghi thật.", propose: "Tèo đề xuất, bạn duyệt rồi mới ghi.", auto: "Tèo ghi luôn, bạn hoàn tác được. Việc và điều trái với trí nhớ cũ vẫn phải chờ bạn duyệt." };
async function noteLearn(k) {
  const save = body => async () => { await post("learn", body); toast("Đã lưu"); show("notes"); };
  const set = mode => mode === k.learn ? () => {} : save({ mode });
  // Chạy xong hoặc hỏng đều vẽ lại, để nút Dừng và dòng báo lỗi đúng với thực tế.
  const run = (text, body, told) => async e => { const b = e.currentTarget; try { toast(told(await busy(b, text, () => post("learn", body)))); } finally { if (state.noteTab === "learn") show("notes"); } };
  const act = (id, action) => async () => { await post("learned", { id, action }); show("notes"); };
  const kindName = { ...Object.fromEntries(k.kinds), ...k.grown };
  const entry = (i, ...buttons) => el("div", { className: "th-entry" }, el("b", {}, icon(LEARN_ICON[i.kind], 15), " " + kindName[i.kind] + (i.title ? ": " + i.title : "")), el("div", { className: "th-text" }, i.body),
    i.old && el("p", { className: "late" }, "Sẽ thay điều cũ: " + i.old), i.was && el("p", { className: "dim" }, "Đã thay đoạn cũ: " + i.was), el("div", { className: "row" }, el("span", { className: "dim grow" }, `Từ ${i.source} · ${time(i.created)}`), buttons));
  const group = (label, chips, hint) => el("div", { className: "th-field" }, el("span", {}, label), el("div", { className: "th-chips" }, chips), hint && el("small", {}, hint));
  const kinds = k.kinds.filter(x => x[2]).map(x => x[0]), part = (title, list, draw) => [el("h3", {}, title), ...(list.length ? list.map(draw) : [el("p", { className: "dim" }, "Không có gì.")])];
  const s = k.stats, num = n => n.toLocaleString("vi-VN");
  return [el("div", { className: "th-grid" },
    group("Bật tự học", [pickChip("Đang bật", !!k.learn, set(k.learn || "propose")), pickChip("Đang tắt", !k.learn, set(""))], "Tèo tự rút điều đáng nhớ từ các cuộc chat của bạn."),
    group("Chế độ ghi", [["try", "Chạy thử"], ["propose", "Đề xuất"], ["auto", "Tự ghi"]].map(([id, name]) => pickChip(name, k.learn === id, set(id), LEARN_MODE[id])), LEARN_MODE[k.learn] || "Đang tắt. Chọn một chế độ là bật luôn."),
    group("Học cái gì", k.kinds.map(([id, name, on]) => pickChip(name, on, save({ kinds: on ? kinds.filter(x => x !== id) : [...kinds, id] }))),
      "Kỹ năng mới được thêm ở trạng thái tắt. Vai và chuỗi bước mới chỉ nằm sẵn, không tự chạy. Việc luôn chờ bạn duyệt. Kinh nghiệm cộng sự: sau khi chat hoặc làm việc, cộng sự tự ghi bài học, sửa kỹ năng vừa dùng hoặc tạo kỹ năng mới từ chỗ bạn góp ý."),
    group("Curator (bảo trì định kỳ)", [pickChip("Bật", !!k.curator, save({ curator: true })), pickChip("Tắt", !k.curator, save({ curator: false }))], "Mỗi ngày một lần, rà điều trùng, mâu thuẫn, liên kết gãy rồi góp ý, và tắt kỹ năng Tèo tự tạo mà 30 ngày không dùng. Không xoá gì."),
    el("p", { className: "dim" }, "Chỉ học từ lời bạn nói, nhiều nhất 30 phút một lần khi bạn ngừng chat, mỗi lần tốn một lượt AI. Chat với khách không được học. Chọn gì là lưu ngay."),
    el("div", { className: "row" },
      btn([icon("play"), " Học ngay"], run("Đang đọc hội thoại...", {}, r => r.count ? `Tìm được ${r.count} điều.` : "Không có gì mới đáng nhớ."), "go"),
      btn([icon("refresh-cw"), " Curator ngay"], run("Đang rà...", { action: "curate" }, r => r.changed ? "Đã rà xong, xem góp ý bên dưới." : "Không có gì đổi từ lần rà trước.")),
      btn([icon("square"), " Dừng"], async () => { await post("learn", { action: "stop" }); toast("Đang dừng..."); }),
      k.can_undo && btn([icon("undo-2"), " Hoàn tác lần học gần nhất"], run("Đang gỡ...", { action: "undo" }, r => `Đã gỡ ${r.count} mục.` + (r.kept ? ` ${r.kept} mục bạn đã sửa nên để nguyên.` : ""))))),
    el("div", { className: "th-status" }, el("b", {}, "Chỉ số"), ` · Ký ức: ${num(s.memory)} · Wiki: ${num(s.wiki)} · Đã học từ chat: ${num(s.done)} · Lượt AI hôm nay: ${num(s.runs)} · Token hôm nay: ${num(s.tokens)}` + (k.busy ? " · Đang chạy" : ""),
      k.learn_error && el("div", { className: "late" }, "Lần gần nhất bị dừng hoặc lỗi: " + k.learn_error)),
    ...(k.curate_note ? [el("h3", {}, "Góp ý của Curator"), el("div", { className: "th-entry" }, el("div", { className: "th-text" }, k.curate_note), el("span", { className: "dim" }, new Date(k.curate_at * 1000).toLocaleString("vi-VN")))] : []),
    ...(k.tried.length ? part(`Chạy thử: nếu bật Tự ghi thì Tèo sẽ ghi (${k.tried.length})`, k.tried, i => entry(i, btn("Ghi luôn", act(i.id, "accept")))) : []),
    ...part(`Chờ bạn duyệt (${k.waiting.length})`, k.waiting, i => entry(i, btn(i.kind === "job" ? "Cho chạy" : "Ghi nhớ", act(i.id, "accept"), "go"), btn("Bỏ", act(i.id, "reject")))),
    ...part("Nhật ký: Tèo đã ghi gần đây", k.log, i => entry(i, i.kind !== "job" && btn([icon("undo-2"), " Hoàn tác"], act(i.id, "undo")))),
    el("h3", {}, "Đồng bộ ghi chú với GitHub (2 chiều)"), ...noteGithub(k)];
}

// ---------- Các kho ----------
function noteVaults(k) {
  const name = el("input", { placeholder: "Tên kho mới, ví dụ: Phim cổ trang", ariaLabel: "Tên kho mới" });
  const run = async (action, more) => { await post("vault", { action, ...more }); state.note = null; show("notes"); };
  return [noteBar("database", el("b", { className: "grow" }, "Các kho")), el("div", { className: "nr-doc" },
    el("form", { className: "row", onsubmit: async e => { e.preventDefault(); await run("create", { name: name.value }); } }, name, el("button", { className: "go" }, "Tạo kho")),
    el("p", { className: "dim" }, "Mỗi kho có ghi chú và wiki riêng. Khi chat, Tèo chỉ đọc kho đang mở. Trí nhớ về bạn thì dùng chung."),
    el("div", { className: "tt-list" }, k.vaults.map(v => {
      const input = el("input", { value: v.name, disabled: !!v.trashed, ariaLabel: "Tên kho" });
      input.onchange = () => run("rename", { id: v.id, name: input.value });
      return el("div", { className: "tt-row" }, icon("database", 18), input, el("span", { className: "dim" }, `${v.notes} ghi chú` + (v.id === k.vault ? " · đang mở" : "") + (v.trashed ? ` · trong thùng rác từ ${time(v.trashed)}, tự xoá hẳn sau 30 ngày` : "")),
        el("span", { className: "tt-acts" }, v.trashed ? btn("Khôi phục", () => run("restore", { id: v.id })) : [v.id !== k.vault && btn("Mở", () => run("use", { id: v.id })),
          btn("Bỏ vào thùng rác", () => confirm(`Bỏ kho "${v.name}" vào thùng rác? Khôi phục được trong 30 ngày.`) && run("trash", { id: v.id }), "bad")]));
    })))];
}

// ---------- GitHub ----------
function noteGithub(k) {
  const g = k.github;
  const sync = btn([icon("refresh-cw"), " Đồng bộ ngay"], () => busy(sync, "Đang đồng bộ...", async () => { try { await post("sync"); toast("Đã đồng bộ"); } finally { show("notes"); } }), "go");
  const repo = el("input", { value: g.repo, placeholder: "ten-tai-khoan/ten-repo", ariaLabel: "Repo GitHub" });
  const token = el("input", { type: "password", autocomplete: "off", placeholder: g.on ? "Đã lưu, chỉ dán khi muốn đổi" : "Dán token vào đây", ariaLabel: "Token GitHub" });
  const site = (href, text) => el("a", { href, target: "_blank", rel: "noopener" }, text);
  return [el("div", { className: "th-grid" },
    el("div", { className: "th-card" }, el("h3", {}, icon("folder-git", 18), " Đồng bộ ghi chú với GitHub"),
      el("div", { className: "th-chips" }, el("span", { className: "br-pick" + (g.on ? " on" : "") }, g.on ? "● Đã nối " + g.repo : "○ Chưa nối"),
        g.on && LOCAL && pickChip("Tự động mỗi 6 giờ", g.auto, async () => { await post("github", { auto: !g.auto }); toast("Đã lưu"); show("notes"); })),
      g.note && el("p", { className: "dim" }, g.note), g.error && el("p", { className: "late" }, g.error),
      g.on && el("div", { className: "row" }, sync, LOCAL && btn([icon("unplug"), " Ngắt kết nối"], async () => { if (confirm("Ngắt GitHub? Ghi chú ở cả hai bên vẫn còn.")) { await post("github", { off: true }); show("notes"); } }, "bad")),
      el("p", { className: "dim" }, "Mọi ghi chú và wiki của các kho đều được đưa lên, nên đừng ghi mật khẩu trong ghi chú. Trí nhớ, chat và key không được đưa lên. Hai bên cùng sửa một trang thì giữ cả hai bản. Xoá trong Tèo thì xoá trên GitHub, còn xoá trên GitHub không xoá trong Tèo.")),
    LOCAL ? el("form", { className: "th-card", onsubmit: async e => { e.preventDefault(); const go = e.submitter; await busy(go, "Đang kiểm tra...", () => post("github", { repo: repo.value, token: token.value })); toast("Đã nối"); show("notes"); } },
      el("h3", {}, icon("plug", 18), g.on ? " Đổi repo hoặc token" : " Kết nối"),
      el("ol", {}, el("li", {}, "Tạo một repo mới ở ", site("https://github.com/new", "github.com/new"), ", chọn ", el("b", {}, "Private"), "."),
        el("li", {}, "Tạo token ở ", site("https://github.com/settings/personal-access-tokens/new", "trang token của GitHub"), ": mục Repository access chọn Only select repositories rồi chọn repo vừa tạo; mục Permissions thêm Contents, đổi thành Read and write."),
        el("li", {}, "Điền hai ô dưới đây. Token được mã hoá trên máy này.")),
      el("div", { className: "th-field" }, el("span", {}, "Repo"), repo), el("div", { className: "th-field" }, el("span", {}, "Token"), token),
      el("div", { className: "row" }, el("button", { className: "go" }, "Kiểm tra kết nối và lưu")))
      : el("p", { className: "dim" }, "Nối hoặc đổi repo thì làm trên máy tính."))];
}
