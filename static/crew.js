"use strict";
// Cộng sự, Quy trình, Team và Kỹ năng. Bố cục theo Javis OS: danh sách bên trái, vùng làm việc của mục đang chọn bên phải.
Object.assign(state, { jobTab: "board", crewTab: "roles", job: null, crewPick: {}, skillView: { find: "", show: "all", sort: "used", group: "", open: null } });

// Tab giờ do khung vẽ (PAGES trong shell.js); hàm này chỉ còn giữ chỗ cho mã cũ.
const tabs = () => el("div", { hidden: true });
function check(text, on, onchange) {
  const box = el("input", { type: "checkbox", checked: !!on });
  if (onchange) box.onchange = () => onchange(box.checked ? 1 : 0);
  return Object.assign(el("label", { className: "check" }, box, text), { box });
}
const tick = (text, row, path, key) => check(text, row[key], v => put(path, { [key]: v }));
async function workers() {
  const [roles, flows, teams] = await Promise.all(["roles", "flows", "teams"].map(get));
  return [["", "Tèo tự làm"], ...roles.map(r => ["role:" + r.id, "Cộng sự: " + r.name]), ...flows.map(f => ["flow:" + f.id, "Quy trình: " + f.name]), ...teams.map(t => ["team:" + t.id, "Team: " + t.name])];
}
const nameOf = (list, id) => list.find(([v]) => v === id)?.[1] || "người làm đã bị xoá";
const del = (path, what, view) => btn("Xoá", async () => { if (await remove(path, what)) show(view); }, "bad");
const time = t => t ? t.replace("T", " ") : "";
// Bỏ dấu tiếng Việt để tìm không cần gõ dấu.
const crewFold = s => String(s || "").toLowerCase().replace(/đ/g, "d").normalize("NFD").replace(/[\u0300-\u036f]/g, "");
const slug = s => crewFold(s).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const ROLE_FACES = ["🎬", "✍️", "🎨", "🎧", "📊", "🔍", "📣", "🧠"];
// Ảnh đại diện là một biểu tượng người dùng chọn; chưa chọn thì lấy chữ cái đầu của tên.
const crewLetter = item => item.avatar || [...(item.name || "").trim()][0]?.toUpperCase() || "?";
const crewFace = (item, size = 40) => el("span", { className: "wk-av", style: `--s:${size}px` }, crewLetter(item));
const crewMark = (name, size = 40) => el("span", { className: "wk-av", style: `--s:${size}px` }, icon(name, size * .45));
const crewIds = text => JSON.parse(text || "[]");
// Ô chọn nhiều, lưu thành danh sách id.
function picks(items, chosen, path, key, empty, after) {
  const on = new Set(crewIds(chosen));
  return el("div", { className: "row" }, items.length ? items.map(i => check(i.name, on.has(i.id), async v => { v ? on.add(i.id) : on.delete(i.id); await put(path, { [key]: [...on] }); if (after) after([...on]); })) : el("span", { className: "dim" }, empty));
}
// File .md kiểu SKILL.md: phần đầu có name và description, còn lại là nội dung.
function crewMd(text, fileName) {
  const head = text.match(/^---\n([\s\S]*?)\n---\n?/), pick = k => head?.[1].match(new RegExp(`^${k}: *["']?(.*?)["']?$`, "m"))?.[1];
  return { name: pick("name") || fileName.replace(/\.md$/i, ""), description: (pick("description") || "").slice(0, 1024), body: text.slice(head?.[0].length || 0).trim() };
}
// Ô chọn file ẩn: đọc từng file thành chữ rồi giao cho `take`. File hỏng thì báo lỗi, các file trước đó vẫn được nhận.
function crewFile(accept, take, after) {
  const file = el("input", { type: "file", accept, multiple: true, hidden: true });
  file.onchange = async () => {
    let n = 0;
    try {
      for (const f of file.files) { await take((await f.text()).replace(/\r/g, ""), f.name); n++; }
    } catch (e) { toast(e.message); }
    file.value = "";
    after(n);
  };
  return file;
}

// ---------- Khung chung ----------
async function viewCrew() {
  const [roles, skills, flows, teams, s, board] = await Promise.all(["roles", "skills", "flows", "teams", "settings", "board"].map(get));
  ({ roles: rolePage, flows: flowPage, teams: teamPage, skills: skillPage })[state.crewTab]({ roles, skills, flows, teams, brains: s.brains, jobs: board.jobs });
}
// Cột danh sách bên trái, vùng làm việc của mục đang chọn bên phải. Dùng cho Cộng sự, Quy trình, Team.
function crewPage(o) {
  const list = el("div", { className: "wk-list" }), body = el("section", { className: "wk-main" });
  const find = el("input", { type: "search", placeholder: o.find, ariaLabel: o.find, oninput: () => drawList() });
  const picked = () => state.crewPick[o.tab] === "new" ? "new" : o.items.find(i => i.id === state.crewPick[o.tab]) || o.items[0];
  function drawList() {
    const now = picked(), q = crewFold(find.value).trim(), shown = o.items.filter(i => crewFold(i.name).includes(q) && (!o.keep || o.keep(i)));
    list.replaceChildren(...shown.map(i => el("button", { type: "button", className: "wk-item" + (i === now ? " on" : ""), ariaCurrent: i === now ? "true" : null, onclick: () => pick(i.id) }, o.row(i))),
      ...(shown.length ? [] : [el("p", { className: "wk-empty" }, o.items.length ? "Không có mục nào khớp." : o.empty)]));
  }
  function pick(id) {
    state.crewPick[o.tab] = id;
    drawList();
    const now = picked();
    body.replaceChildren(...(now === "new" ? o.fresh() : now ? o.pane(now, drawList) : [el("p", { className: "wk-empty wk-mid" }, o.none)]).filter(Boolean));
    body.scrollTop = 0;
    if (id !== undefined && innerWidth <= 760) body.scrollIntoView();  // điện thoại: vùng làm việc nằm dưới danh sách
  }
  main.replaceChildren(el("div", { className: "wk-page" }, el("aside", { className: "wk-side" }, o.head(find, drawList), list, o.foot(pick)), body));
  pick(state.crewPick[o.tab]);
}
const crewTabs = () => el("div", { className: "wk-pair" }, PAGES.crew.tabs.map((t, i) => btn([icon(i ? "workflow" : "bot", 15), t[0]], () => goPage("crew", i), t[2].crewTab === state.crewTab ? "on" : "")));
const crewHead = (pic, name, sub, ...acts) => el("div", { className: "wk-id" }, pic, el("div", { className: "grow" }, name, sub), acts);
const crewFoot = (pick, file, hint) => el("div", { className: "wk-foot" }, btn([icon("plus", 14), "Tạo"], () => pick("new"), "wk-btn"), btn([icon("upload-cloud", 14), "Tải lên"], () => file.click(), "wk-btn", hint), file);
// Mẫu tạo mới ở vùng làm việc: vài ô nhập rồi một nút chính.
function crewNew(table, title, hint, fields, button) {
  return [el("form", { className: "card", onsubmit: async e => {
    e.preventDefault();
    state.crewPick[table] = (await post(table, Object.fromEntries(fields.map(([key, , input]) => [key, input.value])))).id;
    show("crew");
  } }, el("div", { className: "wk-cap" }, title), el("p", { className: "dim" }, hint), fields.map(([, label, input]) => field(label, input)), el("button", { className: "go" }, button))];
}
const crewOpenJob = id => { state.job = id; state.jobTab = "board"; show("jobs"); };
// Ô giao việc ngay trong vùng làm việc. Giao xong thì mở việc đó ở trang Nhiệm vụ.
function crewGive(run_by, placeholder, button) {
  const title = el("input", { className: "grow", placeholder, ariaLabel: placeholder, required: true });
  return el("form", { className: "card row", onsubmit: async e => { e.preventDefault(); crewOpenJob((await post("jobs", { title: title.value, run_by })).id); } },
    title, el("button", { className: "go" }, icon("send", 15), " " + button));
}
function crewJobs(jobs, run_by) {
  const mine = jobs.filter(j => j.run_by === run_by).slice(0, 6);
  return mine.length > 0 && el("div", { className: "card" }, el("div", { className: "wk-cap" }, "Việc đã giao"),
    mine.map(j => btn([el("span", { className: "grow" }, j.title), el("span", { className: "tag" }, STATE[j.status] || j.status)], () => crewOpenJob(j.id), "wk-jobline")));
}
const crewLive = (jobs, run_by) => jobs.filter(j => j.run_by === run_by && !["done", "failed", "cancelled"].includes(j.status)).length;
const crewBadge = n => n > 0 && el("span", { className: "tag" }, n + " việc");
const crewText = (name, sub) => el("span", { className: "wk-it" }, el("strong", {}, name), el("small", {}, sub));

// ---------- Cộng sự ----------
function rolePage(d) {
  const brain = r => d.brains.find(b => b.id === r.brain)?.name.split(" (")[0] || "Bộ não của Tèo";
  const only = options([["", "Tất cả cộng sự"], ["busy", "Đang có việc"], ["brain", "Có bộ não riêng"]], "");
  only.ariaLabel = "Lọc cộng sự";
  const file = crewFile(".md", (text, name) => { const m = crewMd(text, name); return post("roles", { name: m.name, prompt: [m.description, m.body].filter(Boolean).join("\n\n") }); },
    n => { if (n) toast(`Đã nhận ${n} cộng sự. Đọc lại lời dặn trước khi giao việc.`); show("crew"); });
  crewPage({ tab: "roles", items: d.roles, find: "Tìm cộng sự...", empty: "Chưa có cộng sự nào. Bấm Tạo để có người đầu tiên.", none: "Chọn một cộng sự ở cột trái, hoặc bấm Tạo.",
    keep: r => !only.value || (only.value === "busy" ? crewLive(d.jobs, "role:" + r.id) : r.brain),
    head: (find, redraw) => { only.onchange = redraw; return [crewTabs(), el("div", { className: "wk-filters" }, only, find)]; },
    row: r => [crewFace(r), crewText(r.name, brain(r)), crewBadge(crewLive(d.jobs, "role:" + r.id))],
    foot: pick => crewFoot(pick, file, "Nhận cộng sự từ file .md: tên lấy ở phần đầu file, nội dung thành lời dặn"),
    fresh: () => crewNew("roles", "Cộng sự mới", "Mỗi cộng sự có lời dặn, bộ não và trí nhớ nghề riêng. Chat riêng, giao việc nền, hoặc cho vào quy trình và team.",
      [["name", "Tên", el("input", { placeholder: "Ví dụ: Biên kịch khó tính", required: true })], ["avatar", "Ảnh đại diện (một biểu tượng, có thể để trống)", el("input", { placeholder: "Ví dụ 🎬" })],
        ["prompt", "Lời dặn", el("textarea", { rows: 5, placeholder: "Bạn là biên kịch khó tính, luôn hỏi: nhân vật muốn gì?" })]], "Tạo cộng sự"),
    pane: (r, redraw) => {
      const path = "roles/" + r.id, pic = crewFace(r, 48), name = el("strong", {}, r.name), sub = el("small", {}, brain(r));
      const set = (key, input) => auto(input, path, key, v => { r[key] = v; pic.textContent = crewLetter(r); name.textContent = r.name; sub.textContent = brain(r); redraw(); });
      const avatar = set("avatar", el("input", { value: r.avatar || "", placeholder: "Ví dụ 🎬" }));
      const brainPick = set("brain", options([["", "Như Tèo"], ...d.brains.map(b => [b.id, b.name + (b.ready ? "" : " (chưa có key)")])], r.brain)), modelInput = auto(el("input", { value: r.model }), path, "model");
      const model = modelBox(modelInput, () => brainPick.value, "Như ở trang Models");
      brainPick.addEventListener("change", () => { modelInput.value = ""; modelInput.dispatchEvent(new Event("change")); model.load().catch(() => {}); });
      return [crewHead(pic, name, sub, btn([icon("message-circle", 15), "Chat riêng"], async () => { state.chat = (await post("chats", { title: r.name, role_id: r.id })).id; show("chat"); }), del(path, `cộng sự "${r.name}"`, "crew")),
        crewGive("role:" + r.id, "Bạn muốn cộng sự này làm điều gì?", "Giao việc"), crewJobs(d.jobs, "role:" + r.id),
        el("div", { className: "card" }, el("div", { className: "wk-cap" }, "Cài đặt cộng sự"),
          el("div", { className: "grid" }, field("Tên", set("name", el("input", { value: r.name }))), field("Ảnh đại diện (một biểu tượng)", avatar)),
          el("div", { className: "wk-faces" }, ROLE_FACES.map(f => btn(f, () => { avatar.value = f; avatar.dispatchEvent(new Event("change")); }, "", "Dùng hình " + f))),
          field("Lời dặn", auto(el("textarea", { value: r.prompt, rows: 5, placeholder: "Bạn là biên kịch khó tính, luôn hỏi: nhân vật muốn gì?" }), path, "prompt")),
          el("div", { className: "grid" }, field("Bộ não riêng", brainPick),
            field("Model riêng (trống = model đã chọn ở trang Models)", model)),
          el("div", { className: "row" }, btn([icon("lightbulb", 15), " Rút kinh nghiệm ngay"], async e => {
            const out = await busy(e.currentTarget, "Đang xem lại việc...", () => post("grow", { role_id: r.id }));
            toast(out.count ? `Rút được ${out.count} điều, xem ở trang Tự học.` : "Chưa có góp ý nào để rút kinh nghiệm.");
            if (out.count && state.view === "crew") show("crew");
          }, "", "Đọc lại các cuộc chat và việc gần đây của cộng sự này, tốn một lượt AI")),
          field("Bài học tự rút ra, sửa hoặc xoá được", auto(el("textarea", { value: r.memory, rows: 3, placeholder: "Cộng sự tự ghi khi bạn góp ý lúc chat hoặc làm việc." }), path, "memory")),
          el("p", { className: "dim" }, "Kỹ năng được dùng (không chọn gì là dùng được tất cả)"), picks(d.skills, r.skill_ids, path, "skill_ids", "Chưa có kỹ năng nào."))];
    } });
}

// ---------- Quy trình ----------
// File xuất gồm định nghĩa quy trình và các cộng sự nó dùng, ghi theo tên vì id mỗi máy một khác.
function flowExport(f, roles) {
  const steps = crewIds(f.steps), nameById = id => roles.find(r => r.id === id)?.name || "";
  saveText(slug(f.name) + ".json", JSON.stringify({ teo: "flow", name: f.name, description: f.description,
    roles: roles.filter(r => steps.some(s => s.role_id === r.id || s.judge_id === r.id)).map(({ name, avatar, prompt, brain, model }) => ({ name, avatar, prompt, brain, model })),
    steps: steps.map(s => ({ role: nameById(s.role_id), judge: nameById(s.judge_id), task: s.task || "", check: s.check || "" })) }, null, 2));
}
// Nhập file đã xuất. Cộng sự trùng tên thì dùng lại, thiếu thì tạo mới. Nhập xong không chạy gì.
async function flowImport(text, d) {
  const bad = new Error("File này không phải file quy trình xuất từ Tèo"), str = v => typeof v === "string" ? v : "", key = v => crewFold(str(v)).trim();
  let data;
  try { data = JSON.parse(text); } catch { throw bad; }
  if (data?.teo !== "flow" || !str(data.name).trim() || !Array.isArray(data.steps)) throw bad;
  const defs = new Map((Array.isArray(data.roles) ? data.roles : []).map(r => [key(r?.name), r])), have = new Map(d.roles.map(r => [key(r.name), r.id])), reused = new Set(), fresh = new Set();
  const idOf = async name => {
    const k = key(name);
    if (!k) return null;
    if (have.has(k)) { if (!fresh.has(k)) reused.add(k); return have.get(k); }
    const def = defs.get(k) || {}, brain = d.brains.some(b => b.id === def.brain) ? def.brain : "";  // máy này không có bộ não đó thì để như Tèo
    const id = (await post("roles", { name: str(name).trim(), avatar: [...str(def.avatar)].slice(0, 4).join("").slice(0, 12), prompt: str(def.prompt), brain, model: brain ? str(def.model) : "" })).id;
    have.set(k, id);
    fresh.add(k);
    return id;
  };
  const steps = [];
  for (const s of data.steps) steps.push({ role_id: await idOf(s?.role), judge_id: await idOf(s?.judge), task: str(s?.task), check: str(s?.check) });
  state.crewPick.flows = (await post("flows", { name: data.name.trim(), description: str(data.description), steps })).id;
  toast(`Đã nhập quy trình "${data.name.trim()}": tạo mới ${fresh.size} cộng sự, dùng lại ${reused.size} cộng sự đã có. Chưa chạy gì.`);
}
function flowPage(d) {
  const who = [["", "Tèo"], ...d.roles.map(r => [r.id, r.name])], count = f => crewIds(f.steps).length;
  const file = crewFile(".json", text => flowImport(text, d), () => show("crew"));
  crewPage({ tab: "flows", items: d.flows, find: "Tìm quy trình...", empty: "Chưa có quy trình nào. Bấm Tạo, hoặc Tải lên file quy trình đã xuất.", none: "Chọn một quy trình ở cột trái, hoặc bấm Tạo.",
    head: find => [crewTabs(), el("div", { className: "wk-filters" }, find)],
    row: f => [crewMark("workflow"), crewText(f.name, `Quy trình · ${count(f)} bước`), crewBadge(crewLive(d.jobs, "flow:" + f.id))],
    foot: pick => crewFoot(pick, file, "Nhập quy trình từ file JSON đã xuất. Cộng sự trùng tên được dùng lại, không tự chạy gì"),
    fresh: () => crewNew("flows", "Quy trình mới", "Quy trình nối nhiều cộng sự thành chuỗi bước chạy một lượt, bước sau nhận kết quả bước trước.",
      [["name", "Tên", el("input", { placeholder: "Ví dụ: Ý tưởng thành kịch bản", required: true })], ["description", "Mô tả", el("input", { placeholder: "Quy trình này cho ra kết quả gì" })]], "Tạo quy trình"),
    pane: (f, redraw) => {
      const path = "flows/" + f.id, steps = crewIds(f.steps), box = el("div"), name = el("strong", {}, f.name), sub = el("small", {}, `Quy trình · ${steps.length} bước`);
      const save = async () => { await put(path, { steps }); f.steps = JSON.stringify(steps); sub.textContent = `Quy trình · ${steps.length} bước`; redraw(); };
      const move = async (i, by) => { [steps[i], steps[i + by]] = [steps[i + by], steps[i]]; await save(); draw(); };
      function draw() {
        box.replaceChildren(...steps.map((s, i) => {
          const role = options(who, s.role_id), judge = options(who, s.judge_id), task = el("textarea", { rows: 3, value: s.task || "" }), test = el("input", { value: s.check || "", placeholder: "Để trống thì không kiểm tra" });
          role.onchange = () => { s.role_id = Number(role.value) || null; return save(); };
          judge.onchange = () => { s.judge_id = Number(judge.value) || null; return save(); };
          task.onchange = () => { s.task = task.value; return save(); };
          test.onchange = () => { s.check = test.value; return save(); };
          return el("div", { className: "step" }, el("div", { className: "row" }, el("b", { className: "grow" }, "Bước " + (i + 1)), i > 0 && btn(icon("arrow-up", 15), () => move(i, -1), "sq", "Đưa lên"), i < steps.length - 1 && btn(icon("arrow-down", 15), () => move(i, 1), "sq", "Đưa xuống"),
            btn(icon("x", 15), async () => { if (confirm(`Bỏ bước ${i + 1}?`)) { steps.splice(i, 1); await save(); draw(); } }, "sq bad", "Bỏ bước")),
          field("Việc của bước này", task), el("div", { className: "grid" }, field("Người làm", role), field("Điều kiện phải đạt", test), field("Bộ não kiểm tra", judge)));
        }), btn([icon("plus", 15), " Thêm bước"], async () => { steps.push({ role_id: null, task: "", check: "", judge_id: null }); await save(); draw(); }));
      }
      draw();
      return [crewHead(crewMark("workflow", 48), name, sub, btn([icon("download", 15), "Xuất"], () => flowExport(f, d.roles), "", "Tải quy trình này về thành file JSON, kèm các cộng sự nó dùng"), del(path, `quy trình "${f.name}"`, "crew")),
        crewGive("flow:" + f.id, "Đầu bài cho lần chạy này", "Chạy quy trình"), crewJobs(d.jobs, "flow:" + f.id),
        el("div", { className: "card" }, el("div", { className: "wk-cap" }, "Các bước"),
          field("Tên", auto(el("input", { value: f.name }), path, "name", v => { f.name = name.textContent = v; redraw(); })), field("Mô tả", auto(el("input", { value: f.description }), path, "description")),
          el("p", { className: "dim" }, "Các bước chạy lần lượt, bước sau nhận kết quả bước trước. {{input}} là đầu bài, {{prev}} là kết quả bước trước; không ghi thì Tèo tự nối vào cuối."), box)];
    } });
}

// ---------- Team ----------
function teamPage(d) {
  const fresh = el("input", { placeholder: "Tên team mới", ariaLabel: "Tên team mới", required: true });
  const members = t => crewIds(t.member_ids).filter(id => d.roles.some(r => r.id === id)), lead = t => d.roles.find(r => r.id === t.lead_id)?.name || "Tèo";
  const about = t => `${members(t).length} thành viên · trưởng nhóm ${lead(t)}`;
  crewPage({ tab: "teams", items: d.teams, find: "Tìm team...", empty: "Chưa có team nào.", none: "Đặt tên ở cột trái rồi bấm Tạo team để bắt đầu.",
    head: () => el("div", { className: "wk-bar" }, el("strong", {}, "Team"), el("span", { className: "wk-n" }, d.teams.length || "")),
    row: t => [crewMark("users"), crewText(t.name, about(t)), crewBadge(crewLive(d.jobs, "team:" + t.id))],
    foot: () => el("form", { className: "wk-guide", onsubmit: async e => { e.preventDefault(); state.crewPick.teams = (await post("teams", { name: fresh.value })).id; show("crew"); } },
      fresh, el("div", { className: "wk-steps" }, el("strong", {}, "Team là nơi nhiều cộng sự cùng làm một việc"),
        el("ol", {}, ["Chọn vài cộng sự và một trưởng nhóm.", "Ghi mục tiêu chung để cả team bám theo.", "Giao một việc: trưởng nhóm chia phần, từng người làm, rồi gộp thành một kết quả."].map(s => el("li", {}, s)))),
      el("button", { className: "go" }, icon("plus", 16), " Tạo team")),
    pane: (t, redraw) => {
      const path = "teams/" + t.id, name = el("strong", {}, t.name), sub = el("small", {}, about(t)), again = () => { sub.textContent = about(t); redraw(); };
      const boss = options([["", "Tèo"], ...d.roles.map(r => [r.id, r.name])], t.lead_id);
      boss.onchange = async () => { await put(path, { lead_id: Number(boss.value) || null }); t.lead_id = Number(boss.value) || null; again(); };
      return [crewHead(crewMark("users", 48), name, sub, del(path, `team "${t.name}"`, "crew")),
        crewGive("team:" + t.id, "Việc cần cả team cùng làm", "Giao việc"), crewJobs(d.jobs, "team:" + t.id),
        el("div", { className: "card" }, el("div", { className: "wk-cap" }, "Cài đặt team"),
          field("Tên", auto(el("input", { value: t.name }), path, "name", v => { t.name = name.textContent = v; redraw(); })), field("Mục tiêu chung", auto(el("textarea", { value: t.goal, rows: 2 }), path, "goal")), field("Trưởng nhóm", boss),
          el("p", { className: "dim" }, "Thành viên"), picks(d.roles, t.member_ids, path, "member_ids", "Chưa có cộng sự nào, sang trang Cộng sự để tạo.", ids => { t.member_ids = JSON.stringify(ids); again(); }),
          el("p", { className: "dim" }, "Trưởng nhóm chia việc cho thành viên, từng người làm, rồi trưởng nhóm gộp thành một kết quả. Mỗi việc tốn nhiều lượt AI hơn một cộng sự."))];
    } });
}

// ---------- Kỹ năng ----------
function skillPage(d) {
  const v = state.skillView, skills = d.skills, sum = el("h3", { className: "wk-sum grow" }), groups = el("div", { className: "wk-groups" }), list = el("div", { className: "wk-sklist" }), detail = el("aside", { className: "wk-skdetail" });
  // Tèo chưa có nhóm kỹ năng riêng: nhóm ở đây là "cộng sự nào được dùng". Cộng sự không chọn gì thì dùng được tất cả.
  const allowed = (r, s) => !crewIds(r.skill_ids).length || crewIds(r.skill_ids).includes(s.id), named = s => d.roles.filter(r => crewIds(r.skill_ids).includes(s.id));
  const file = crewFile(".md", (text, name) => post("skills", { ...crewMd(text, name), active: 0 }), n => { if (n) toast("Đã nhận, đang tắt. Đọc kỹ hướng dẫn bên trong rồi hãy bật."); show("crew"); });
  const order = { used: (a, b) => b.used - a.used, name: () => 0, off: (a, b) => a.active - b.active };
  const openIt = id => { v.open = id; paintList(); paintDetail(); };
  function paintList() {
    const q = crewFold(v.find).trim(), role = d.roles.find(r => r.id === v.group);
    const shown = skills.filter(s => (v.show === "all" || (v.show === "on") === !!s.active) && (!role || allowed(role, s)) && crewFold(s.name + " " + s.description).includes(q))
      .sort((a, b) => order[v.sort](a, b) || a.name.localeCompare(b.name, "vi"));
    sum.textContent = `${skills.length} kỹ năng · ${skills.filter(s => s.active).length} đang bật`;
    const group = (id, name, n, pic) => el("button", { type: "button", className: "wk-li" + ((role?.id || "") === id ? " on" : ""), onclick: () => { v.group = id; paintList(); } }, pic, el("span", { className: "wk-lbl" }, name), el("span", { className: "wk-n" }, n));
    groups.replaceChildren(el("div", { className: "wk-sec" }, "Nhóm"), group("", "Tất cả", skills.length, icon("layers", 18)), ...d.roles.map(r => group(r.id, r.name, skills.filter(s => allowed(r, s)).length, crewFace(r, 22))));
    list.replaceChildren(...shown.map(s => {
      const sw = check("", s.active, async on => { await put("skills/" + s.id, { active: on }); s.active = on; paintList(); });
      sw.title = sw.box.ariaLabel = "Bật hoặc tắt " + s.name;
      return el("div", { className: "wk-sk" + (s.active ? "" : " off") + (v.open === s.id ? " open" : "") },
        el("button", { type: "button", className: "wk-skbody", onclick: () => openIt(v.open === s.id ? null : s.id) },
          el("span", { className: "wk-sknm" }, s.name, el("span", { className: "tag" }, "/" + slug(s.name))), el("span", { className: "wk-skds" }, s.description || "Chưa có mô tả"),
          el("span", { className: "wk-skmeta" }, (named(s).length ? named(s).map(r => r.name) : ["Dùng chung"]).map(n => el("span", { className: "wk-chip" }, n)), s.used > 0 ? `Đã dùng ${s.used} lần, lần cuối ${time(s.used_at)}` : "Chưa dùng lần nào")), sw);
    }), ...(shown.length ? [] : [el("p", { className: "wk-empty" }, skills.length ? "Không có kỹ năng khớp." : "Chưa có kỹ năng nào. Bấm Kỹ năng mới để tạo, hoặc Nhập gói để nhận file SKILL.md.")]));
  }
  function paintDetail() {
    const s = skills.find(x => x.id === v.open), close = btn(icon("x", 16), () => openIt(null), "sq", "Đóng khung chi tiết");
    detail.hidden = !s && v.open !== "new";
    if (v.open === "new") {
      const name = el("input", { placeholder: "Ví dụ: Viết hook", required: true }), about = el("input", { maxLength: 1024, placeholder: "Làm được gì, dùng khi nào" }), body = el("textarea", { rows: 10 });
      return detail.replaceChildren(el("form", { onsubmit: async e => { e.preventDefault(); v.open = (await post("skills", { name: name.value, description: about.value, body: body.value })).id; show("crew"); } },
        el("div", { className: "row" }, el("b", { className: "grow" }, "Kỹ năng mới"), close), el("p", { className: "dim" }, "Kỹ năng là bài hướng dẫn Tèo mở ra khi gặp đúng việc. Tèo chọn theo ô mô tả, hoặc bạn gọi thẳng bằng /tên trong chat."),
        field("Tên", name), field("Mô tả: làm được gì, dùng khi nào", about), field("Hướng dẫn chi tiết", body), el("button", { className: "go" }, "Tạo kỹ năng")));
    }
    if (!s) return;
    const path = "skills/" + s.id, title = el("b", { className: "grow" }, s.name), call = el("code", {}, "/" + slug(s.name));
    const set = (key, input) => auto(input, path, key, val => { s[key] = val; title.textContent = s.name; call.textContent = "/" + slug(s.name); paintList(); });
    detail.replaceChildren(el("div", { className: "row" }, title, close),
      field("Tên", set("name", el("input", { value: s.name }))), field("Mô tả: làm được gì, dùng khi nào", set("description", el("input", { value: s.description, maxLength: 1024 }))),
      field("Hướng dẫn chi tiết", set("body", el("textarea", { value: s.body, rows: 12 }))),
      el("div", { className: "row" }, check("Khoá: Tèo không được tự sửa hay tự tắt kỹ năng này", s.locked, async on => { await put(path, { locked: on }); s.locked = on; })),
      el("div", { className: "wk-cap" }, "Hoạt động"), el("p", { className: "dim" }, s.used > 0 ? `Đã dùng ${s.used} lần, lần cuối ${time(s.used_at)}.` : "Chưa dùng lần nào.", " Gọi trong chat bằng ", call),
      el("div", { className: "row" }, btn([icon("download", 15), "Tải về"], () => saveText(slug(s.name) + ".md", `---\nname: ${s.name}\ndescription: ${s.description}\n---\n\n${s.body}`)), del(path, `kỹ năng "${s.name}"`, "crew")));
  }
  const find = el("input", { type: "search", value: v.find, placeholder: "Tìm theo tên hoặc mô tả...", ariaLabel: "Tìm kỹ năng", oninput: () => { v.find = find.value; paintList(); } });
  const seg = el("div", { className: "seg", role: "group", ariaLabel: "Lọc theo trạng thái" }), sort = options([["used", "Hay dùng nhất"], ["name", "Tên A-Z"], ["off", "Đang tắt lên đầu"]], v.sort);
  const paintSeg = () => seg.replaceChildren(...[["all", "Tất cả"], ["on", "Đang bật"], ["off", "Đang tắt"]].map(([k, name]) => btn(name, () => { v.show = k; paintSeg(); paintList(); }, v.show === k ? "on" : "")));
  sort.onchange = () => { v.sort = sort.value; paintList(); };
  paintSeg();
  paintList();
  paintDetail();
  main.replaceChildren(el("div", { className: "wk-sktop" }, sum, btn([icon("package", 15), "Nhập gói"], () => file.click(), "", "Nhận kỹ năng từ file SKILL.md, chọn được nhiều file"), file, btn([icon("plus", 15), "Kỹ năng mới"], () => openIt("new"), "go")),
    el("div", { className: "wk-skwrap" }, groups, el("div", { className: "wk-skright" }, el("div", { className: "wk-skbar" }, find, seg, el("label", { className: "wk-sort" }, "Sắp theo", sort)), el("div", { className: "wk-skcols" }, list, detail))));
}

VIEWS.crew = viewCrew;
