"use strict";
const main = document.getElementById("main");
const state = { view: "chat", chat: null, note: null, folder: "", draft: "", project: null, episode: null, abort: null };

const LOCAL = ["127.0.0.1", "localhost"].includes(location.hostname);

// ---------- Tiện ích ----------
function el(tag, props = {}, ...kids) {
  const { data, ...rest } = props;
  const node = Object.assign(document.createElement(tag), rest);
  Object.assign(node.dataset, data || {});
  node.append(...kids.flat().filter(k => k !== null && k !== undefined && k !== false));
  return node;
}
const btn = (text, onclick, className = "", title = "") => el("button", { type: "button", className, title, ariaLabel: title || null, onclick }, text);
const field = (label, input) => el("label", {}, label, input);
function options(list, value) {
  const s = el("select", {}, list.map(([v, t]) => el("option", { value: v }, t)));
  s.value = value ?? "";
  return s;
}

// Ô model thành danh sách bấm chọn. brain là hàm trả về id bộ não đang chọn, "" thì giữ ô gõ tay.
function modelBox(input, brain, empty) {
  const box = el("span", { className: "model-box" }, input);
  box.load = async () => {
    const id = brain(), models = id ? await get("models/" + id) : [];
    if (brain() !== id) return 0;
    if (!models.length) { box.replaceChildren(input); return 0; }
    const now = input.value, names = models.map(m => [m, id === "claude" && !m.includes("-") ? m + " (bản mới nhất)" : m]);
    if (now && !models.includes(now)) names.unshift([now, now]);
    if (empty || !now) names.unshift(["", empty || "Chọn model"]);
    const pick = options([...names, ["?", "Tự gõ tên khác..."]], now);
    pick.ariaLabel = input.ariaLabel || "Model";
    pick.onchange = () => {
      if (pick.value === "?") { box.replaceChildren(input); return input.focus(); }
      input.value = pick.value;
      input.dispatchEvent(new Event("change"));
    };
    box.replaceChildren(pick);
    return models.length;
  };
  // Claude có sẵn danh sách trong Tèo. Nhà khác phải hỏi qua mạng nên chờ bấm Tải danh sách.
  if (brain() === "claude") box.load().catch(() => {});
  return box;
}

function toast(text) {
  const t = document.getElementById("toast");
  t.textContent = text;
  t.classList.add("show");
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => t.classList.remove("show"), 6000);
}
window.addEventListener("unhandledrejection", e => toast(e.reason?.message || "Có lỗi, thử lại"));

async function call(method, path, body) {
  let r;
  try {
    r = await fetch("/api/" + path, { method, headers: { "X-Teo": "1" }, body: body && JSON.stringify(body) });
  } catch {
    throw new Error("Mất kết nối với Tèo. " + (LOCAL ? "Mở lại app từ biểu tượng trên desktop." : "Kiểm tra máy tính đang bật và app Tailscale trên điện thoại đang bật."));
  }
  if (r.status === 401) viewLogin();
  const data = await r.json();
  if (!r.ok) throw new Error(data.error);
  return data;
}
const get = p => call("GET", p), post = (p, b = {}) => call("POST", p, b), put = (p, b) => call("PUT", p, b);
async function remove(path, what) {
  const kept = !/^(inbox|customers|bots|people|connections|vaults)/.test(path);
  if (!confirm(`Xoá ${what}? ${kept ? "Khôi phục được trong Thùng rác 30 ngày." : "Không khôi phục được."}`)) return false;
  await call("DELETE", path);
  return true;
}
// Nút bận: khoá trong lúc AI chạy, mở lại kể cả khi lỗi.
async function busy(button, text, work) {
  const old = [...button.childNodes];
  button.disabled = true;
  button.textContent = text;
  try { return await work(); } finally { button.disabled = false; button.replaceChildren(...old); }
}
// Ô tự lưu khi sửa xong.
function auto(input, path, key, after) {
  input.addEventListener("change", async () => {
    await put(path, { [key]: input.type === "number" ? Number(input.value) : input.value });
    if (after) after(input.value);
  });
  return input;
}

const FENCE = /(```[\s\S]*?(?:```|$))/, CHECKBOX = /^(\s*)[-*] \[([ xX])\] (.*)$/;
// Markdown gọn: thoát HTML trước rồi mới thêm thẻ, nên chữ của AI không chèn được mã.
function md(text) {
  const esc = s => s.replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const src = p => "/api/media?path=" + encodeURIComponent(p.replace(/&amp;/g, "&"));
  const embed = s => s.replace(/!\[([^\]\n]*)\]\(([^\n]+?\.(png|jpe?g|webp|gif|mp3|m4a|ogg|oga|wav))\)|\[file: ([^\n]+?\.(?:png|jpe?g|webp|gif))\]/gi, (_, alt, path, kind, sent) =>
    /mp3|m4a|og[ga]|wav/i.test(kind || "") ? `<audio controls preload="none" src="${src(path)}"></audio>` : `<a href="${src(path || sent)}" target="_blank"><img class="thumb" alt="${alt || sent}" src="${src(path || sent)}"></a>`);
  const link = (u, t) => `<a href="${u}" target="_blank" rel="noopener noreferrer">${t}</a>`;
  const format = s => s.replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)<]+)\)|https?:\/\/[^\s<]*[^\s<.,;:!?)\]*]/g, (all, t, u) => u ? link(u, t) : link(all, all))
    .replace(/`([^`]+)`/g, "<code>$1</code>").replace(/\*\*(.+?)\*\*/g, "<b>$1</b>");
  // Chỉ định dạng phần chữ, không đụng vào bên trong thẻ ảnh hay âm thanh vừa tạo.
  const inline = s => embed(s).split(/(<[^>]+>)/).map((x, i) => i % 2 ? x : format(x)).join("").replace(/^_(.+)_$/g, "<i>$1</i>");
  const cells = l => l.trim().replace(/^\||\|$/g, "").split("|").map(c => inline(c.trim()));
  const row = (l, tag) => "<tr>" + cells(l).map(c => `<${tag}>${c}</${tag}>`).join("") + "</tr>";
  const block = lines => {
    const t = lines.findIndex((l, i) => l.includes("|") && /^[\s|:-]*-[\s|:-]*\|[\s|:-]*$/.test(lines[i + 1] || ""));
    if (t < 0) return "<p>" + lines.map(line => {
      const h = line.match(/^#{1,4} (.*)/), box = line.match(CHECKBOX);
      return h ? "<b>" + inline(h[1]) + "</b>" : box ? `${box[1]}<input type="checkbox" class="box" disabled${box[2] === " " ? "" : " checked"}> ${inline(box[3])}` : inline(line.replace(/^(\s*)[-*] /, "$1• "));
    }).join("<br>") + "</p>";
    let end = t + 2;
    while (end < lines.length && lines[end].includes("|")) end++;
    return (t ? block(lines.slice(0, t)) : "") + `<div class="scroll"><table>${row(lines[t], "th")}${lines.slice(t + 2, end).map(l => row(l, "td")).join("")}</table></div>` + (end < lines.length ? block(lines.slice(end)) : "");
  };
  return text.split(FENCE).map(part => {
    if (part.startsWith("```")) return "<pre>" + esc(part.replace(/^```\w*\n?|```$/g, "")) + "</pre>";
    return esc(part).split(/\n{2,}/).filter(p => p.trim()).map(p => block(p.replace(/^\n+|\s+$/g, "").split("\n"))).join("");
  }).join("");
}

async function uploadFile(f, more = "") {
  const r = await fetch("/api/upload?name=" + encodeURIComponent(f.name) + more, { method: "POST", headers: { "X-Teo": "1" }, body: f });
  const data = await r.json();
  if (!r.ok) throw new Error(data.error);
  return data.path;
}

// ---------- Trò chuyện ----------

// ---------- Phim ----------
const STATUS = [["todo", "Chưa làm"], ["image", "Có ảnh"], ["video", "Có video"], ["done", "Duyệt"]];
// Nút có biểu tượng đứng trước chữ.
const ibtn = (pic, text, onclick, className = "", title = "") => btn([icon(pic), text], onclick, className, title);

async function viewFilm() {
  const projects = await get("projects");
  const project = projects.find(p => p.id === state.project) || projects[0];
  state.project = project?.id;
  const episodes = project ? await get("episodes?project_id=" + project.id) : [];
  const ep = episodes.find(e => e.id === state.episode) || episodes[0];
  state.episode = ep?.id;
  const pick = (p, e) => { state.project = p; state.episode = e; show("film"); };
  const addEpisode = async () => pick(project.id, (await post("episodes", { project_id: project.id, num: Math.max(0, ...episodes.map(e => e.num)) + 1 })).id);

  // Cột trái: danh sách phim, phim đang mở xổ ra các tập.
  const title = el("input", { placeholder: "Tên phim mới", ariaLabel: "Tên phim mới" });
  const create = el("form", { className: "fm-new", onsubmit: async e => { e.preventDefault(); pick((await post("projects", { title: title.value })).id, null); } },
    title, el("button", { className: "go" }, icon("plus"), "Tạo phim"));
  const filmName = el("span", { className: "fm-name" }, project?.title), epName = el("span", { className: "fm-name dim" }, ep?.title);
  const side = el("aside", { className: "fm-side" }, el("div", { className: "fm-title" }, "Phim"), create,
    projects.length > 0 && el("div", { className: "fm-label" }, `Phim của bạn · ${projects.length}`),
    projects.flatMap(p => p !== project ? [btn([icon("chevron-right", 14), el("span", { className: "fm-name" }, p.title)], () => pick(p.id, null), "fm-item")] : [
      el("div", { className: "fm-item open" }, icon("chevron-down", 14), filmName, el("span", { className: "fm-count" }, episodes.length + " tập")),
      el("div", { className: "fm-eps" },
        episodes.map(e => btn([el("b", {}, "Tập " + e.num), e === ep ? epName : el("span", { className: "fm-name dim" }, e.title)], () => pick(p.id, e.id), "fm-item" + (e === ep ? " on" : ""))),
        ibtn("plus", "Thêm tập", addEpisode, "fm-item fm-add"))]));

  // Bên phải: phim đang mở và tập đang chọn.
  const body = el("section", { className: "fm-body", data: { ep: ep?.id || 0 } });
  if (!project) body.append(el("div", { className: "fm-empty" }, icon("play", 40), el("b", {}, "Chưa có phim nào"),
    el("p", { className: "dim" }, "Gõ tên phim ở cột bên trái rồi bấm Tạo phim. Mỗi phim có hồ sơ nhân vật riêng, chia thành các tập và từng cảnh quay.")));
  else {
    const path = "projects/" + project.id;
    const name = el("h2", {}, project.title), logline = el("p", { className: "dim" }, project.logline || "Chưa có logline. Mở Hồ sơ phim để viết một câu tóm tắt.");
    const samples = sampleCard(project);
    samples.querySelector("button")?.replaceChildren(icon("plus"), "Ảnh mẫu nhân vật");
    body.append(el("div", { className: "fm-head" }, el("div", { className: "grow" }, name, logline), el("span", { className: "fm-pill" }, episodes.length + " tập")),
      el("details", { className: "card fm-fold", open: !project.bible }, el("summary", {}, icon("book-open", 18), el("b", { className: "grow" }, "Hồ sơ phim"),
        el("span", { className: "dim" }, "nhân vật, bối cảnh, phong cách"), icon("chevron-down")),
      el("div", { className: "grid" }, field("Tên phim", auto(el("input", { value: project.title }), path, "title", v => { name.textContent = filmName.textContent = v; })),
        field("Logline (một câu tóm tắt)", auto(el("input", { value: project.logline }), path, "logline", v => { logline.textContent = v; }))),
      field("Nhân vật, trang phục, bối cảnh, phong cách. AI luôn đọc phần này để giữ nhất quán", auto(el("textarea", { value: project.bible, rows: 8 }), path, "bible")),
      samples,
      el("div", { className: "fm-acts" }, el("span", { className: "grow" }), ibtn("trash-2", "Xoá phim", async () => { if (await remove(path, `phim "${project.title}" cùng mọi tập và cảnh`)) show("film"); }, "bad"))));
    if (ep) body.append(...await episodeView(ep, v => { epName.textContent = v; }));
    else body.append(el("div", { className: "fm-empty" }, icon("layers", 40), el("b", {}, "Phim này chưa có tập nào"),
      el("p", { className: "dim" }, "Thêm tập đầu tiên, dán kịch bản vào rồi để AI chia thành từng cảnh quay."), ibtn("plus", "Thêm tập", addEpisode, "go")));
  }
  if (state.view !== "film") return;
  // Vẽ lại cùng một tập thì giữ nguyên chỗ đang cuộn.
  const was = main.querySelector(".fm-body"), keep = was?.dataset.ep === body.dataset.ep ? [was.scrollTop, was.parentNode.scrollTop] : [0, 0];
  main.replaceChildren(el("div", { className: "fm" }, side, body));
  [body.scrollTop, body.parentNode.scrollTop] = keep;
}

async function episodeView(ep, renamed) {
  const path = "episodes/" + ep.id, shots = await get("shots?episode_id=" + ep.id);
  const script = auto(el("textarea", { value: ep.script, rows: 8, placeholder: "Dán hoặc viết kịch bản của tập này, rồi bấm AI phân cảnh" }), path, "script");
  const split = ibtn("sparkles", "AI phân cảnh", () => busy(split, "Đang phân cảnh...", async () => {
    if (shots.length && !confirm(`Tập này đã có ${shots.length} cảnh. AI sẽ thêm cảnh mới vào cuối, tiếp tục?`)) return;
    await put(path, { script: script.value });
    toast(`Đã thêm ${(await post("breakdown/" + ep.id)).added} cảnh`);
    if (state.view === "film" && state.episode === ep.id) show("film");
  }), "go");
  const count = s => shots.filter(x => x.status === s).length;
  const total = shots.reduce((t, s) => t + (s.seconds || 0), 0);
  const addShot = () => ibtn("plus", "Thêm cảnh", async () => {
    await post("shots", { episode_id: ep.id, num: Math.max(0, ...shots.map(s => s.num)) + 1 });
    show("film");
  });
  return [
    el("div", { className: "card fm-ep" },
      el("div", { className: "fm-ephead" }, el("span", { className: "fm-pill on" }, "Tập " + ep.num),
        auto(el("input", { value: ep.title, placeholder: "Tên tập", ariaLabel: "Tên tập" }), path, "title", renamed)),
      field("Kịch bản", script),
      el("div", { className: "fm-acts" }, split,
        ibtn("message-circle", "Hỏi Tèo về tập này", async () => {
          state.chat = (await post("chats", { title: `Tập ${ep.num} ${ep.title}`.trim(), episode_id: ep.id })).id;
          show("chat");
        }),
        shots.length > 0 && ibtn("download", "Xuất Excel (CSV)", () => exportCsv(ep, shots)),
        el("span", { className: "grow" }),
        ibtn("trash-2", "Xoá tập", async () => { if (await remove(path, `tập ${ep.num} cùng mọi cảnh`)) show("film"); }, "bad"))),
    el("div", { className: "fm-sec" }, el("h3", {}, "Cảnh quay"),
      STATUS.map(([id, label]) => count(id) > 0 && el("span", { className: "fm-pill", data: { s: id } }, `${label} ${count(id)}`)),
      el("span", { className: "grow dim" }, shots.length ? `${count("done")}/${shots.length} đã duyệt, dài ${Math.round(total)} giây` : ""), addShot()),
    !shots.length && el("p", { className: "dim" }, "Tập này chưa có cảnh nào. Viết kịch bản rồi bấm AI phân cảnh, hoặc tự thêm từng cảnh."),
    ...shots.map(shotView),
    shots.length > 2 && el("div", { className: "fm-acts" }, addShot())].filter(Boolean);
}

function shotView(s) {
  const path = "shots/" + s.id;
  const area = (key, rows = 3) => auto(el("textarea", { value: s[key], rows }), path, key);
  const line = (key, type = "text") => auto(el("input", { value: s[key], type, min: 0, step: "any" }), path, key);
  const image = area("image_prompt", 5), video = area("video_prompt", 5);
  const status = auto(options(STATUS, s.status), path, "status");
  const tint = () => { status.dataset.s = status.value; };
  status.className = "fm-pill";
  status.ariaLabel = "Trạng thái cảnh " + s.num;
  status.onclick = e => e.stopPropagation();
  status.addEventListener("change", tint);
  tint();
  const copy = input => ibtn("copy", "Chép", async () => { await navigator.clipboard.writeText(input.value); toast("Đã chép prompt"); });
  const [draw, drawn] = shotImage(s, image, status);
  draw.replaceChildren(icon("palette"), "Vẽ ảnh");
  new MutationObserver(tint).observe(drawn, { childList: true });  // vẽ xong thì trạng thái tự đổi mà không phát sự kiện change
  const name = el("span", { className: "grow" }, s.scene || "(chưa có mô tả)");
  const scene = area("scene");
  scene.addEventListener("change", () => { name.textContent = scene.value; });
  const write = ibtn("sparkles", "AI viết prompt", () => busy(write, "Đang viết...", async () => {
    if ((image.value || video.value) && !confirm("Cảnh này đã có prompt. Viết lại và thay bản cũ?")) return;
    const p = await post("prompts/" + s.id);
    image.value = p.image_prompt;
    video.value = p.video_prompt;
  }), "go");
  return el("details", { className: "card fm-fold fm-shot" },
    el("summary", {}, el("span", { className: "fm-n", title: "Cảnh " + s.num }, s.num), name, el("span", { className: "dim" }, s.size), status, icon("chevron-down")),
    el("div", { className: "grid" }, field("Hành động", scene), field("Thoại", area("dialogue"))),
    el("div", { className: "grid" }, field("Cỡ cảnh", line("size")), field("Máy quay", line("camera")), field("Số giây", line("seconds", "number")), field("Thứ tự", line("num", "number"))),
    el("div", { className: "grid" }, el("div", {}, field("Prompt ảnh", image), el("div", { className: "fm-acts" }, copy(image), draw), drawn), el("div", {}, field("Prompt video", video), el("div", { className: "fm-acts" }, copy(video)))),
    el("div", { className: "fm-acts" }, write, el("span", { className: "grow" }),
      ibtn("trash-2", "Xoá cảnh", async () => { if (await remove(path, "cảnh " + s.num)) show("film"); }, "bad")));
}

function exportCsv(ep, shots) {
  const cols = ["num", "status", "scene", "size", "camera", "dialogue", "seconds", "image_prompt", "video_prompt"];
  // Dấu ' ở đầu: Excel coi ô bắt đầu bằng = + - @ là công thức và chạy nó.
  const cell = v => `"${String(v ?? "").replace(/^[=+\-@]/, "'$&").replace(/"/g, '""')}"`;
  const csv = "\ufeff" + [cols, ...shots.map(s => cols.map(c => s[c]))].map(r => r.map(cell).join(",")).join("\r\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
  el("a", { href: url, download: `tap-${ep.num}-canh-quay.csv` }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ---------- Trí nhớ ----------
async function viewMind() {
  const [memories, k] = await Promise.all([get("memories"), get("knowledge")]);
  if (state.view !== "mind") return;
  const kho = name => /^kho/i.test(name) ? name : "Kho " + name;
  const vaultName = id => kho(k.vaults.find(v => v.id === id)?.name || "đã xoá");
  const where = (value, label) => Object.assign(options([["", "Dùng chung mọi kho"], ...k.vaults.filter(v => !v.trashed || v.id === value).map(v => [v.id, kho(v.name)])], value), { ariaLabel: label });
  // Lọc: undefined là tất cả, 0 là điều dùng chung, còn lại là mã kho.
  const at = state.mindVault, shown = memories.filter(m => at === undefined || (m.vault_id || 0) === at).reverse();
  const chip = (label, value, n) => btn([label, el("i", {}, n)], () => { state.mindVault = value; show("mind"); }, "mm-chip" + (at === value ? " on" : ""));
  const used = [...new Set(memories.map(m => m.vault_id).filter(Boolean))];
  const text = el("input", { placeholder: "Ví dụ: Mình làm phim AI dọc 9:16", ariaLabel: "Điều cần nhớ" }), into = where(at || "", "Nhớ ở kho nào");
  const row = m => {
    const edit = () => {
      const input = el("input", { value: m.text, ariaLabel: "Điều đã nhớ" }), vault = where(m.vault_id, "Nhớ ở kho nào");
      line.replaceChildren(el("form", { className: "mm-edit", onsubmit: async e => {
        e.preventDefault();
        await put("memories/" + m.id, { text: input.value, vault_id: Number(vault.value) || null });
        show("mind");
      } }, input, vault, el("button", { className: "go" }, "Lưu"), btn("Huỷ", () => show("mind"))));
      input.focus();
    };
    const line = el("div", { className: "mm-row" }, el("span", { className: "mm-pill" + (m.vault_id ? " v" : "") }, m.vault_id ? vaultName(m.vault_id) : "Dùng chung"),
      el("div", { className: "grow" }, m.text), ibtn("pencil", "", edit, "sq", "Sửa"),
      ibtn("trash-2", "", async () => { if (await remove("memories/" + m.id, "điều này khỏi trí nhớ")) show("mind"); }, "sq bad", "Quên điều này"));
    return line;
  };
  main.replaceChildren(el("h1", {}, "Tèo nhớ gì về bạn"), el("div", { className: "mm" },
    el("div", { className: "card" }, el("b", {}, "Thêm điều cần nhớ"),
      el("form", { className: "mm-add", onsubmit: async e => { e.preventDefault(); await post("memories", { text: text.value, ...(into.value && { vault_id: Number(into.value) }) }); show("mind"); } },
        text, into, el("button", { className: "go" }, icon("plus"), "Ghi nhớ")),
      el("p", { className: "dim" }, "Tèo đọc những điều này trước mỗi câu trả lời. Điều chỉ đúng cho một phim thì gắn vào kho của phim đó, mở kho khác Tèo sẽ không đọc.")),
    el("div", { className: "mm-bar" }, el("h3", {}, "Đã nhớ"), chip("Tất cả", undefined, memories.length),
      chip("Dùng chung", 0, memories.filter(m => !m.vault_id).length), used.map(id => chip(vaultName(id), id, memories.filter(m => m.vault_id === id).length))),
    shown.length ? shown.map(row) : el("p", { className: "dim" }, memories.length ? "Không có điều nào trong mục này." : "Tèo chưa nhớ gì. Gõ một điều ở trên rồi bấm Ghi nhớ.")));
}

// ---------- Models ----------
const brainLogo = (b, mini) => el("span", { className: "mo-logo" + (mini ? " mini" : "") }, b.id === "custom" ? icon("plug", 20) : b.id === "local" ? icon("cpu", 20) : b.name[0],
  !mini && el("i", { className: "mo-dot" + (b.ready ? " on" : "") }));
const modelsHead = (text, sub) => el("h3", { className: "mo-h" }, "◆ " + text, sub && el("span", {}, sub));
const modelsNote = (pic, text, warn) => el("div", { className: "mo-note" + (warn ? " warn" : "") }, icon(pic, 18), el("span", {}, text));

// Thẻ của một bộ não: trạng thái, chọn dùng, model, key. s là dữ liệu của get("settings").
function brainCard(b, s) {
  const using = s.brain === b.id, again = () => show("settings");
  const save = body => post("settings", { brain: b.id, ...body });
  const [name, plan] = b.name.replace(/\)$/, "").split(" (");
  const why = b.ready ? "Sẵn sàng" : b.keys ? "Chưa có key" : b.id === "custom" ? "Chưa điền địa chỉ máy chủ" : b.id === "local" ? "Chưa thấy Ollama chạy trên máy" : "Chưa cài trên máy";
  const app = { claude: "Claude Code", codex: "Codex" }[b.id];
  const guide = b.id === "custom" ? "Máy chủ AI bất kỳ nhận kiểu gọi của OpenAI, ví dụ LM Studio hay máy chủ của công ty. Địa chỉ bắt đầu bằng https://, hoặc http:// nếu là máy trong nhà. Đổi địa chỉ thì key và model cũ được xoá, cần nhập lại."
    : b.ready ? "" : b.keys ? "Bấm Lấy key để mở trang của nhà cung cấp, tạo key rồi dán vào ô dưới. Key được mã hoá và chỉ nằm trên máy tính chạy Tèo."
    : app ? `Cần cài ${app} trên máy tính chạy Tèo và đăng nhập một lần bằng tài khoản có gói trả phí. Không cần API key.` : "";

  const model = el("input", { value: b.model, placeholder: "Bấm Tải danh sách rồi chọn", ariaLabel: "Model của " + b.name });
  model.onchange = () => save({ model: model.value }).then(brainLabel);
  const box = modelBox(model, () => b.id);
  const load = ibtn("refresh-cw", "Tải danh sách", () => busy(load, "Đang tải...", async () => {
    toast(`Có ${await box.load()} model, bấm vào ô để chọn.`);
  }));
  const rows = [el("div", { className: "mo-action" }, el("label", { className: "mo-model", title: "Model đang chọn" }, icon("cpu"), box), b.id !== "claude" && load)];

  const key = el("input", { type: "password", autocomplete: "off", ariaLabel: "API key của " + b.name,
    placeholder: b.has_key ? "Đã lưu key. Dán key mới để thay" : b.keys ? "Dán API key" : "API key, bỏ trống nếu máy chủ không cần" });
  const dropKey = b.has_key && ibtn("unplug", "Xoá key", async () => { if (confirm("Xoá key đã lưu của " + b.name + "?")) { await save({ key: "" }); again(); } }, "bad");
  if (b.keys) rows.push(el("form", { className: "mo-action", onsubmit: async e => {
    e.preventDefault();
    if (!key.value.trim()) return toast("Chưa dán key");
    await save({ key: key.value });
    toast("Đã lưu và mã hoá key");
    again();
  } }, key, el("button", { className: b.ready ? "" : "go" }, "Lưu key"), dropKey,
    el("a", { className: "mo-doc", href: b.keys, target: "_blank", rel: "noopener" }, icon("external-link"), "Lấy key")));
  if (b.id === "custom") {
    // Địa chỉ chỉ đổi được khi ngồi trước máy, máy chủ từ chối nếu gửi từ xa.
    const url = el("input", { value: b.url || "", placeholder: "http://127.0.0.1:1234/v1", ariaLabel: "Địa chỉ máy chủ", disabled: !LOCAL, inputMode: "url" });
    rows.push(el("form", { className: "mo-form", onsubmit: async e => {
      e.preventDefault();
      await save({ ...(LOCAL && { url: url.value }), ...(key.value.trim() && { key: key.value }) });
      toast("Đã lưu");
      again();
    } }, el("div", { className: "grid" }, field(LOCAL ? "Địa chỉ máy chủ" : "Địa chỉ máy chủ (chỉ đổi được khi ngồi trước máy tính)", url), field("API key", key)),
      el("div", { className: "mo-action" }, el("button", { className: "go" }, "Lưu"), dropKey)));
  }
  if (!b.ready) rows.reverse();  // chưa nối thì việc đầu tiên là điền key hoặc địa chỉ

  return el("div", { className: "mo-card" + (using ? " main" : "") },
    el("div", { className: "mo-head" }, brainLogo(b),
      el("div", { className: "mo-info" }, el("div", { className: "mo-name", title: b.name }, name, el("span", { className: "tag" }, b.keys ? "API key" : plan || "Địa chỉ riêng")),
        el("div", { className: "mo-status" + (b.ready ? " on" : "") }, icon(b.ready ? "circle-check" : "circle", 16), why)),
      el("div", { className: "mo-badges" },
        s.bg === b.id && el("span", { className: "mo-badge bg" }, icon("workflow", 14), "Việc nền"),
        s.fallback.split(",").includes(b.id) && el("span", { className: "mo-badge fb" }, "Dự phòng"),
        using ? el("span", { className: "mo-badge" }, icon("star", 14), "Đang dùng") : btn("Dùng bộ não này", async () => { await save({ use: true }); again(); }, b.ready ? "go" : ""))),
    guide && modelsNote("info", guide), ...rows);
}

// Tab Local Model: Ollama chạy ngay trên máy tính chạy Tèo.
async function localModels(s) {
  const b = s.brains.find(x => x.id === "local"), again = () => show("settings");
  if (!b) return [modelsNote("info", "Bản Tèo này chưa có bộ não chạy trên máy.")];
  const command = text => el("div", { className: "mo-cmd" }, el("code", {}, text), ibtn("copy", "Chép", async () => { await navigator.clipboard.writeText(text); toast("Đã chép lệnh"); }));
  if (!b.ready) return [brainCard(b, s), el("div", { className: "mo-card mo-empty" }, icon("cpu", 40), el("b", {}, "Chạy model AI ngay trên máy bạn"),
    el("p", { className: "dim" }, "Ollama chạy model mã nguồn mở (Qwen, Llama, DeepSeek...) ngay trên máy tính chạy Tèo: miễn phí, không giới hạn lượt, dữ liệu không rời khỏi máy."),
    el("div", { className: "mo-step" }, "1. Cài Ollama. Mở PowerShell trên máy tính rồi dán lệnh:"), command("winget install Ollama.Ollama"),
    el("div", { className: "mo-step" }, "2. Tải một model về, ví dụ:"), command("ollama pull llama3.2"),
    el("div", { className: "mo-step" }, "3. Để Ollama chạy rồi bấm Kiểm tra lại."),
    el("div", { className: "mo-action" }, ibtn("refresh-cw", "Kiểm tra lại", again, "go")))];
  const models = await get("models/local").catch(() => []);
  const choose = m => btn("Chọn model này", async () => { await post("settings", { brain: "local", model: m }); again(); });
  return [brainCard(b, s), modelsHead("Model đã cài", models.length + " model trên máy"),
    models.length ? models.map(m => el("div", { className: "mo-row" + (m === b.model ? " on" : "") }, icon("cpu", 18), el("b", { className: "grow" }, m),
      m === b.model ? el("span", { className: "mo-status on" }, icon("circle-check", 16), "Đang chọn") : choose(m)))
      : modelsNote("info", "Ollama chưa có model nào. Mở PowerShell và chạy: ollama pull llama3.2, rồi bấm Kiểm tra lại."),
    el("div", { className: "mo-action" }, ibtn("refresh-cw", "Kiểm tra lại", again))];
}

async function viewSettings() {
  const s = await get("settings"), again = () => show("settings");
  let kids;
  if (state.modelTab === "local") kids = await localModels(s);
  else {
    const cloud = s.brains.filter(b => b.id !== "local"), used = s.brains.find(b => b.id === s.brain), bg = s.brains.find(b => b.id === s.bg);
    // Thẻ đã nối đứng trên, bộ não đang dùng trên cùng. Chưa nối thì gom vào mục Kết nối thêm.
    const on = cloud.filter(b => b.ready || b === used).sort((a, b) => (b === used) - (a === used)), off = cloud.filter(b => !on.includes(b));
    const open = state.moreBrains ?? !on.length;
    const names = s.brains.filter(b => b.ready).map(b => [b.id, b.name]);
    const saved = (input, key) => { input.onchange = () => post("background", { [key]: input.value }).then(() => { toast("Đã lưu"); again(); }); return input; };
    kids = [
      modelsNote("triangle-alert", "Gói Claude cá nhân dành cho dùng thông thường. Chạy nền liên tục có thể khiến tài khoản bị giới hạn hoặc khoá, nên việc lặp dày hãy chọn bộ não có API key.", true),
      on.length > 0 && modelsHead("Bộ não đã kết nối", "thẻ trên cùng là bộ não đang dùng"),
      on.length > 0 && el("p", { className: "dim" }, "Đổi qua lại lúc nào cũng được, trí nhớ và dữ liệu giữ nguyên. Tin nhắn cùng dữ liệu liên quan sẽ được gửi tới nhà AI bạn chọn."),
      on.map(b => brainCard(b, s)),
      modelsHead("Model việc nền", "bảng việc · việc lặp lại · theo dõi web · tự học · chatbot"),
      el("div", { className: "mo-card mo-aux" },
        el("div", { className: "mo-now" }, el("span", { className: "mo-logo" }, icon("cpu", 20)),
          el("div", { className: "mo-info" }, el("b", {}, (bg ? s.bg_model || bg.model : used.model) || "chưa chọn model"), el("small", {}, bg ? bg.name : "Như bộ não đang dùng: " + used.name))),
        el("div", { className: "grid" },
          field("Bộ não cho việc nền", saved(options([["", "Như bộ não đang dùng"], ...names], s.bg), "bg")),
          field("Model việc nền (trống = model đã chọn ở thẻ của bộ não đó)", modelBox(saved(el("input", { value: s.bg_model }), "bg_model"), () => s.bg, "Như ở thẻ của bộ não đó")),
          field("Khi bộ não chính lỗi hoặc hết lượt thì chuyển sang", saved(options([["", "Không chuyển"], ...names], s.fallback), "fallback")),
          field("Mức suy nghĩ (Claude và ChatGPT qua Codex)", saved(options([["", "Mặc định"], ["low", "Nhanh"], ["medium", "Vừa"], ["high", "Kỹ, chậm và tốn lượt hơn"]], s.effort), "effort")))),
      off.length > 0 && el("button", { type: "button", className: "mo-more", ariaExpanded: String(open), onclick: () => { state.moreBrains = !open; again(); } },
        el("span", { className: "mo-stack" }, off.slice(0, 3).map(b => brainLogo(b, true))),
        el("span", { className: "mo-info" }, el("b", {}, "Kết nối thêm nhà cung cấp"), el("small", {}, off.slice(0, 4).map(b => b.name.split(" (")[0]).join(", ") + (off.length > 4 ? ` và ${off.length - 4} nhà khác` : ""))),
        icon(open ? "chevron-up" : "chevron-down", 18)),
      open && off.map(b => brainCard(b, s))];
  }
  if (state.view !== "settings") return;
  main.replaceChildren(el("h1", {}, "Bộ não AI"), el("div", { className: "mo" }, ...kids));
}

// ---------- Khung ----------
const VIEWS = { film: viewFilm, mind: viewMind, settings: viewSettings };
