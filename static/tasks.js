"use strict";
// Trang Nhiệm vụ, bố cục theo Javis OS: cột bộ lọc bên trái, danh sách bên phải, nút tròn thêm việc.
// "Của tôi" = việc và nhắc hẹn. "Của Tèo" = việc nền, việc lặp, theo dõi web. "Nhật ký" = hộp thư thông báo.
Object.assign(state, { taskWho: "teo", taskList: "all", taskFind: "", taskOpen: {} });

const STATE = { queued: "Chờ", running: "Đang làm", review: "Chờ duyệt", blocked: "Cần bạn", done: "Xong", failed: "Hỏng", cancelled: "Đã dừng" };
const JOB_ICON = { queued: ["clock", "--text3"], running: ["loader", "--accent"], review: ["eye", "--yellow"], blocked: ["hand", "--red"], done: ["circle-check", "--green"], failed: ["triangle-alert", "--red"], cancelled: ["ban", "--text3"] };
const JOB_GROUP = [[["review", "blocked"], "Cần bạn"], [["running"], "Đang làm"], [["queued"], "Chờ"]];
const WATCH = [["change", "Nội dung trang thay đổi"], ["text", "Xuất hiện cụm chữ"], ["price", "Có giá thấp hơn mức"]];
// [mã, tên, biểu tượng, màu, chỉ có ở tab nào]. Tèo không có hạn chót cho việc nền nên "Quá hạn" chỉ có ở Của tôi.
const TASK_LISTS = [["all", "Tất cả việc", "list", "--accent"], ["today", "Hôm nay", "sun", "--yellow"], ["week", "Sắp tới", "calendar", "--accent2"], ["need", "Cần bạn", "hand", "--red", "teo"],
  ["over", "Quá hạn", "clock-alert", "--red", "me"], ["rep", "Lặp lại", "repeat", "--green"], ["err", "Chạy lỗi", "triangle-alert", "--red", "teo"], ["done", "Đã xong", "circle-check", "--green"],
  ["log", "Nhật ký", "scroll-text", "--text2"], ["stats", "Thống kê", "chart-column", "--accent2"]];
const TASK_EMPTY = { all: "Chưa có việc nào đang chờ. Bấm nút + để thêm.", today: "Hôm nay chưa có việc nào.", week: "Không có việc nào sắp tới.", need: "Không có việc nào đang chờ bạn.", over: "Không có việc nào quá hạn.",
  rep: "Chưa có việc lặp lại nào. Bấm nút + để thêm.", err: "Không có việc nào chạy lỗi.", done: "Chưa có việc nào xong.", log: "Chưa có thông báo nào." };
const taskTint = (pic, tone, size = 20) => el("span", { className: "wk-ic", style: `color:var(${tone})` }, icon(pic, size));
function taskNow() {
  const d = new Date(), pad = n => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
let taskTick = null;  // hàm tự làm mới của trang Nhiệm vụ đang mở

async function viewTasks() {
  if (!viewTasks.linked) {  // mở thẳng một bộ lọc bằng địa chỉ: #p=tasks&who=me&list=today
    const want = new URLSearchParams(location.hash.slice(1));
    viewTasks.linked = true;
    if (["teo", "me"].includes(want.get("who"))) state.taskWho = want.get("who");
    if (TASK_LISTS.some(l => l[0] === want.get("list"))) state.taskList = want.get("list");
  }
  const nav = el("aside", { className: "wk-side wk-tk" }), seg = el("div", { className: "seg wk-who", role: "group", ariaLabel: "Việc của ai" }), head = el("h2", { className: "wk-h" }), rows = el("div", { className: "wk-rows" });
  const find = el("input", { type: "search", value: state.taskFind, placeholder: "Tìm việc...", ariaLabel: "Tìm việc", oninput: () => { state.taskFind = find.value; paint(); } });
  let D, seen = "";
  async function load() {
    const [tasks, board, loops, watches, inbox, who] = await Promise.all([...["tasks", "board", "loops", "watches", "inbox"].map(get), workers()]);
    const [job] = state.job ? await get("jobs?id=" + state.job) : [];
    D = { tasks, jobs: board.jobs, paused: board.paused, loops, watches, inbox: inbox.reverse(), who, job };
    seen = JSON.stringify([board, job]);
  }
  const refresh = async () => { await load(); paint(); };
  const go = (who, list) => { Object.assign(state, { taskWho: who, taskList: list, job: null }); return refresh(); };

  // Mỗi mục trong danh sách là [loại, dữ liệu]: job, loop, watch, task, mail.
  function listOf(id) {
    const now = taskNow(), day = now.slice(0, 10), q = crewFold(state.taskFind).trim(), hit = (...s) => crewFold(s.join(" ")).includes(q);
    if (id === "log") return D.inbox.filter(m => hit(m.title, m.body)).map(m => ["mail", m]);
    if (state.taskWho === "me") {
      const mine = D.tasks.filter(t => hit(t.title)).sort((a, b) => (a.due || "9").localeCompare(b.due || "9")), todo = mine.filter(t => !t.done);
      return ({ all: todo, today: todo.filter(t => t.due.startsWith(day)), week: todo.filter(t => t.due.slice(0, 10) > day), over: todo.filter(t => t.due && t.due < now), rep: mine.filter(t => t.repeat), done: mine.filter(t => t.done) }[id] || []).map(t => ["task", t]);
    }
    const jobs = D.jobs.filter(j => hit(j.title)).map(j => ["job", j]), st = (...s) => jobs.filter(([, j]) => s.includes(j.status));
    const rep = [...D.loops.map(l => ["loop", l]), ...D.watches.map(w => ["watch", w])].filter(([, x]) => hit(x.name));
    if (id.startsWith("who:")) return [...jobs, ...rep.filter(([k]) => k === "loop")].filter(([, x]) => x.run_by === id.slice(4));
    return { all: JOB_GROUP.flatMap(([s]) => st(...s)), today: jobs.filter(([, j]) => (j.changed || j.created || "").startsWith(day)),
      week: [...st("queued"), ...rep.filter(([, x]) => x.active).sort((a, b) => (a[1].next_at || "").localeCompare(b[1].next_at || ""))],
      need: st("review", "blocked"), rep, err: [...st("failed"), ...rep.filter(([, x]) => x.fails > 0)], done: st("done", "cancelled") }[id] || [];
  }

  function paintNav() {
    const teo = state.taskWho === "teo";
    const item = (id, name, pic, n, warn) => el("button", { type: "button", className: "wk-li" + (state.taskList === id ? " on" : ""), ariaCurrent: state.taskList === id ? "true" : null, onclick: () => go(state.taskWho, id) },
      pic, el("span", { className: "wk-lbl" }, name), n > 0 && el("span", { className: "wk-n" + (warn ? " warn" : "") }, n));
    const live = D.jobs.filter(j => !["done", "failed", "cancelled"].includes(j.status));
    nav.replaceChildren(...[el("div", { className: "wk-title" }, "Nhiệm vụ"),
      el("div", { className: "wk-nav" }, TASK_LISTS.filter(l => !l[4] || l[4] === state.taskWho).map(([id, name, pic, tone]) =>
        item(id, name, taskTint(pic, tone), id === "stats" ? 0 : id === "log" ? D.inbox.filter(m => !m.read).length : listOf(id).length, ["over", "err", "need"].includes(id)))),
      teo && el("div", { className: "wk-sec" }, "Trợ lý"),
      teo && el("div", { className: "wk-nav" }, D.who.map(([v, name]) => item("who:" + v, v ? name.replace(/^[^:]+: /, "") : "Tèo", taskTint(v.startsWith("flow") ? "workflow" : v.startsWith("team") ? "users" : "bot", "--text3"), live.filter(j => j.run_by === v).length))),
      teo && el("div", { className: "wk-orch", title: "Tắt thì việc đang chờ đứng yên, việc đang làm dở vẫn chạy nốt. Tèo làm tối đa 2 việc cùng lúc." },
        check("AI tự vận hành", !D.paused, async on => { await post("pause", { on: !on }); await refresh(); }))].filter(Boolean));
    seg.replaceChildren(...[["teo", "Của Tèo", live.length], ["me", "Của tôi", D.tasks.filter(t => !t.done).length]].map(([who, name, n]) =>
      btn([name, " ", el("span", { className: "wk-n" }, n)], () => go(who, TASK_LISTS.some(l => l[0] === state.taskList && (!l[4] || l[4] === who)) ? state.taskList : "all"), state.taskWho === who ? "on" : "")));
  }

  // ----- Từng loại dòng -----
  function jobDetail(job) {
    const act = async (action, text) => { await post("act/" + job.id, { action, text }); await refresh(); };
    const answer = el("textarea", { rows: 2, placeholder: "Trả lời hoặc dặn thêm, Tèo sẽ làm lại", ariaLabel: "Trả lời Tèo" }), live = ["queued", "running"].includes(job.status);
    return el("div", { className: "card wk-detail" },
      el("div", { className: "row" }, el("b", { className: "grow" }, `#${job.id} ${job.title}`), el("span", { className: "dim" }, `${STATE[job.status]} · ${nameOf(D.who, job.run_by)}`), btn(icon("x", 16), () => { state.job = null; return refresh(); }, "sq", "Đóng")),
      job.note && el("p", { className: job.status === "blocked" ? "late" : "dim" }, job.note),
      job.detail && el("details", {}, el("summary", {}, "Yêu cầu"), el("div", { innerHTML: md(job.detail) })),
      job.result && el("div", { className: "wk-result", innerHTML: md(job.result) }),
      job.status === "blocked" && el("div", { className: "wk-answer" }, answer, btn("Gửi và làm lại", () => answer.value.trim() ? act("answer", answer.value) : toast("Chưa nhập câu trả lời"), "go")),
      job.log && el("details", { open: live }, el("summary", {}, "Nhật ký"), el("pre", {}, job.log)),
      el("div", { className: "row" },
        job.draft && ["review", "blocked"].includes(job.status) && btn(job.status === "review" ? [icon("circle-check", 15), "Duyệt"] : "Vẫn nhận bản này", () => act("approve"), "go"),
        !["done", "cancelled", "failed"].includes(job.status) && btn([icon("ban", 15), "Dừng"], () => act("cancel")),
        !live && btn([icon("refresh-cw", 15), "Làm lại từ đầu"], () => act("rerun")),
        !live && btn("Xoá", async () => { if (await remove("jobs/" + job.id, `việc "${job.title}"`)) { state.job = null; await refresh(); } }, "bad")));
  }
  const draw = {
    job: j => {
      const [pic, tone] = JOB_ICON[j.status] || JOB_ICON.queued, on = state.job === j.id;
      return [el("button", { type: "button", className: "wk-row" + (on ? " on" : ""), ariaExpanded: String(on), onclick: () => { state.job = on ? null : j.id; return refresh(); } }, taskTint(pic, tone),
        el("span", { className: "wk-it" }, el("strong", {}, j.loop_id ? icon("repeat", 14) : j.priority === 1 ? icon("flame", 14) : "", j.title),
          el("small", {}, [STATE[j.status], nameOf(D.who, j.run_by), time(j.changed)].join(" · ")), j.note && el("small", { className: j.status === "blocked" ? "late" : "" }, j.note.slice(0, 120)))),
      on && D.job && jobDetail(D.job)];
    },
    loop: l => {
      const path = "loops/" + l.id, input = (key, type = "text", extra = {}) => auto(el("input", { type, value: l[key], ...extra }), path, key);
      const sw = check("", l.active, async on => { await put(path, { active: on }); await refresh(); });
      sw.title = sw.box.ariaLabel = "Bật hoặc tắt " + l.name;
      const box = el("details", { className: "card wk-rep", open: !!state.taskOpen["loop" + l.id] }, el("summary", {}, taskTint("repeat", "--green"),
        el("span", { className: "wk-it" }, el("strong", {}, l.name), el("small", { className: l.fails >= 3 ? "late" : "" }, l.active ? `Việc lặp · mỗi ${l.minutes} phút · vòng tới ${time(l.next_at)}` : l.fails >= 3 ? "Việc lặp · tự dừng vì hỏng 3 lần" : "Việc lặp · đang tắt")), sw),
      field("Tên", input("name")), field("Việc mỗi vòng", auto(el("textarea", { value: l.prompt, rows: 4 }), path, "prompt")),
      field("Điều kiện phải đạt (có thể để trống)", auto(el("textarea", { value: l.criteria, rows: 2 }), path, "criteria")),
      el("div", { className: "grid" }, field("Người làm", auto(options(D.who, l.run_by), path, "run_by")), field("Cách nhau (phút, ít nhất 5)", input("minutes", "number", { min: 5 })),
        field('Giờ im lặng, ví dụ "23-07"', input("quiet")), field("Tối đa mỗi ngày (0 = không giới hạn)", input("max_day", "number", { min: 0 }))),
      tick("Cho phép ghi vào app (ghi chú, việc, file). Không bật thì chỉ đọc và báo cáo", l, path, "can_write"), tick("Báo vào Nhật ký sau mỗi vòng", l, path, "notify"),
      el("div", { className: "row" }, btn([icon("play", 15), "Chạy thử ngay"], async () => { await post("run-loop/" + l.id); await go("teo", "all"); }),
        btn("Xoá", async () => { if (await remove(path, `việc lặp "${l.name}" cùng nhật ký`)) await refresh(); }, "bad")));
      box.ontoggle = () => { state.taskOpen["loop" + l.id] = box.open; };
      return box;
    },
    watch: w => {
      const path = "watches/" + w.id, now = btn("Kiểm tra ngay", () => busy(now, "Đang xem...", async () => {
        const before = w.checked + w.note;
        await post("run-watch/" + w.id);
        for (let i = 0; i < 25; i++) {
          await new Promise(r => setTimeout(r, 1000));
          const [n] = await get("watches?id=" + w.id);
          if (!n || n.checked + n.note !== before) break;
        }
        if (state.view === "tasks" && now.isConnected) await refresh();
      }));
      const sw = check("", w.active, async on => { await put(path, { active: on }); await refresh(); });
      sw.title = sw.box.ariaLabel = "Theo dõi hoặc tạm dừng " + w.name;
      return el("div", { className: "card wk-rep" }, el("div", { className: "wk-sumrow" }, taskTint("eye", "--accent2"),
        el("span", { className: "wk-it" }, el("strong", {}, w.name), el("small", { className: w.fails ? "late" : "" }, ["Theo dõi web", nameOf(WATCH, w.kind) + (w.value ? `: ${w.value}` : ""), `mỗi ${w.minutes} phút`, w.checked ? `xem lúc ${time(w.checked)}: ${w.note}` : "chưa xem lần nào"].join(" · "))), sw),
      el("a", { href: w.url, target: "_blank", rel: "noopener noreferrer" }, w.url),
      el("div", { className: "row" }, tick("Nhờ AI tóm tắt khi có thay đổi (tốn 1 lượt AI)", w, path, "summary"), tick("Xem bằng trình duyệt của Tèo (trang cần đăng nhập)", w, path, "login"), el("span", { className: "grow" }), now,
        btn("Xoá", async () => { if (await remove(path, `theo dõi "${w.name}"`)) await refresh(); }, "bad")));
    },
    task: t => {
      const box = el("input", { type: "checkbox", className: "wk-done", checked: !!t.done, ariaLabel: "Xong: " + t.title, onchange: async () => { await put("tasks/" + t.id, { done: box.checked ? 1 : 0 }); await refresh(); } });
      const when = [time(t.due), { daily: "mỗi ngày", weekly: "mỗi tuần" }[t.repeat], t.kind === "ai" && "Tèo tự làm: " + nameOf(D.who, t.run_by)].filter(Boolean).join(" · ");
      return el("div", { className: "wk-row" }, box, el("span", { className: "wk-it" }, el("strong", { className: t.done ? "done" : "" }, t.title), when && el("small", { className: !t.done && t.due && t.due < taskNow() ? "late" : "" }, when)),
        btn(icon("trash-2", 15), async () => { if (await remove("tasks/" + t.id, `việc "${t.title}"`)) await refresh(); }, "sq", "Xoá việc"));
    },
    mail: m => el("div", { className: "card" }, el("div", { className: "row" }, el("b", { className: "grow" }, m.title), el("span", { className: "dim" }, time(m.created)),
      btn(icon("trash-2", 15), async () => { if (await remove("inbox/" + m.id, "thông báo này")) await refresh(); }, "sq", "Xoá thông báo")), el("div", { innerHTML: md(m.body) })),
  };
  function stats() {
    const n = (...s) => D.jobs.filter(j => s.includes(j.status)).length, now = taskNow(), todo = D.tasks.filter(t => !t.done);
    const tile = ([name, value]) => el("div", { className: "tile" }, el("small", {}, name), el("b", {}, value));
    return [el("div", { className: "wk-sec" }, "Của Tèo (việc đang mở và 30 việc xong gần nhất)"),
      el("div", { className: "tiles" }, [["Đang chờ", n("queued")], ["Đang làm", n("running")], ["Cần bạn", n("review", "blocked")], ["Đã xong", n("done")], ["Hỏng", n("failed")], ["Đã dừng", n("cancelled")],
        ["Việc lặp đang bật", `${D.loops.filter(l => l.active).length}/${D.loops.length}`], ["Trang đang theo dõi", `${D.watches.filter(w => w.active).length}/${D.watches.length}`]].map(tile)),
      el("div", { className: "wk-sec" }, "Của tôi"),
      el("div", { className: "tiles" }, [["Chưa xong", todo.length], ["Hôm nay", todo.filter(t => t.due.startsWith(now.slice(0, 10))).length], ["Quá hạn", todo.filter(t => t.due && t.due < now).length],
        ["Lặp lại", D.tasks.filter(t => t.repeat).length], ["Đã xong", D.tasks.length - todo.length], ["Thông báo chưa đọc", D.inbox.filter(m => !m.read).length]].map(tile))];
  }

  function paint() {
    const id = TASK_LISTS.some(l => l[0] === state.taskList && (!l[4] || l[4] === state.taskWho)) || state.taskWho === "teo" && D.who.some(([v]) => "who:" + v === state.taskList) ? state.taskList : (state.taskList = "all");
    paintNav();
    head.textContent = TASK_LISTS.find(l => l[0] === id)?.[1] || "Việc giao cho " + nameOf(D.who, id.slice(4)).replace(/^[^:]+: /, "");
    if (id === "stats") return rows.replaceChildren(...stats());
    const items = listOf(id), groupOf = j => JOB_GROUP.find(([s]) => s.includes(j.status))[1];
    // Việc vừa mở từ trang khác có thể không nằm trong bộ lọc đang xem: hiện khung chi tiết lên đầu.
    const loose = state.taskWho === "teo" && D.job && !items.some(([k, x]) => k === "job" && x.id === D.job.id) && jobDetail(D.job);
    rows.replaceChildren(...[loose, ...items.flatMap(([kind, x], i) => [
      id === "all" && kind === "job" && (i === 0 || groupOf(items[i - 1][1]) !== groupOf(x)) && el("div", { className: "wk-sec" }, groupOf(x)), draw[kind](x)].flat()),
      !items.length && !loose && el("p", { className: "wk-empty" }, state.taskFind.trim() ? "Không có việc nào khớp." : TASK_EMPTY[id] || "Chưa giao việc nào cho người này.")].filter(Boolean));
    if (id === "log" && D.inbox.some(m => !m.read)) Promise.all(D.inbox.filter(m => !m.read).map(m => put("inbox/" + m.id, { read: 1 }))).then(poll).catch(() => {});
  }

  // ----- Thêm việc -----
  function addSheet() {
    const teo = state.taskWho === "teo", kinds = teo ? [["job", "Việc cho Tèo"], ["loop", "Việc lặp lại"], ["watch", "Theo dõi web"]] : [["task", "Việc của tôi"]];
    const kind = options(kinds, teo && state.taskList === "rep" ? "loop" : kinds[0][0]), slot = el("div"), sheet = lkSheet(el("b", { className: "grow" }, "Thêm việc"), teo && field("Loại việc", kind), slot);
    const done = async list => { sheet.close(); await go(state.taskWho, list); };
    const make = {
      task: () => {
        const title = el("input", { placeholder: "Việc cần làm", required: true }), due = el("input", { type: "datetime-local" }), repeat = options([["", "Một lần"], ["daily", "Mỗi ngày"], ["weekly", "Mỗi tuần"]]);
        const how = options([["remind", "Chỉ nhắc"], ["ai", "Tèo tự làm rồi báo"]], "remind"), by = options(D.who, ""), byField = field("Người làm", by);
        how.onchange = () => { byField.hidden = how.value !== "ai"; };
        how.onchange();
        return [[field("Việc", title), el("div", { className: "grid" }, field("Ngày giờ", due), field("Lặp lại", repeat), field("Loại việc", how), byField),
          el("p", { className: "dim" }, "Tới giờ, Tèo báo bằng thông báo Windows và ghi vào Nhật ký. Máy tắt thì lúc mở lại Tèo sẽ nhắc bù.")], "Thêm",
        async () => { await post("tasks", { title: title.value, due: due.value, repeat: repeat.value, kind: how.value, run_by: how.value === "ai" ? by.value : "" }); await done("all"); }];
      },
      job: () => {
        const title = el("input", { placeholder: "Ví dụ: Viết 10 tiêu đề cho tập 3", required: true }), detail = el("textarea", { rows: 3, placeholder: "Bối cảnh, yêu cầu, tên file cần đọc..." });
        const criteria = el("textarea", { rows: 2, placeholder: "Ví dụ: đủ 10 tiêu đề, mỗi cái dưới 60 ký tự. Để trống thì không kiểm tra." });
        const by = options(D.who, state.taskList.startsWith("who:") ? state.taskList.slice(4) : ""), rank = options([[1, "Gấp"], [2, "Bình thường"], [3, "Khi rảnh"]], 2), review = check("Cho mình duyệt trước khi ghi vào app", 0);
        const after = options([["", "Làm ngay khi tới lượt"], ...D.jobs.filter(j => !j.loop_id && !["done", "failed", "cancelled"].includes(j.status)).map(j => [j.id, "Sau khi xong: " + j.title])], "");
        return [[field("Việc", title), field("Chi tiết", detail), field("Điều kiện phải đạt (Tèo tự kiểm tra, chưa đạt thì sửa)", criteria),
          el("div", { className: "grid" }, field("Người làm", by), field("Mức ưu tiên", rank), field("Thứ tự", after)), review], "Giao việc",
        async () => { const id = (await post("jobs", { title: title.value, detail: detail.value, criteria: criteria.value, run_by: by.value, priority: Number(rank.value), needs_review: review.box.checked ? 1 : 0, after_id: Number(after.value) || null })).id; await done("all"); state.job = id; await refresh(); }];
      },
      loop: () => {
        const name = el("input", { placeholder: "Ví dụ: Săn ý tưởng phim", required: true }), prompt = el("textarea", { rows: 3, placeholder: "Mỗi vòng làm gì? Một vòng nên là một việc nhỏ." });
        return [[el("p", { className: "dim" }, "Tèo làm đi làm lại một việc sau mỗi khoảng thời gian, mỗi vòng dùng một phần hạn mức AI của bạn. Việc mới tạo ở trạng thái tắt. Hỏng 3 lần liền thì tự dừng."),
          field("Tên việc lặp", name), field("Việc mỗi vòng", prompt)], "Tạo",
        async () => { state.taskOpen["loop" + (await post("loops", { name: name.value, prompt: prompt.value })).id] = true; await done("rep"); }];
      },
      watch: () => {
        const name = el("input", { placeholder: "Ví dụ: Giá màn hình", required: true }), url = el("input", { type: "url", placeholder: "https://...", required: true }), on = options(WATCH, "change");
        const value = el("input"), minutes = el("input", { type: "number", min: 5, value: 60 }), valueField = field("", value);
        const signed = check("Xem bằng trình duyệt của Tèo, nơi bạn đã đăng nhập trang này", false, () => {});
        on.onchange = () => {
          valueField.hidden = on.value === "change";
          valueField.firstChild.textContent = on.value === "price" ? "Báo khi giá dưới" : "Cụm chữ cần chờ";
          value.placeholder = on.value === "price" ? "900k, 1,2 triệu, $20" : "Còn hàng";
        };
        on.onchange();
        return [[el("p", { className: "dim" }, "Tèo tự mở trang và so sánh, không tốn lượt AI. Trang cần đăng nhập, hoặc chỉ hiện chữ sau khi chạy mã, thì bật ô bên dưới."),
          el("div", { className: "grid" }, field("Tên", name), field("Link trang", url), field("Báo khi", on), valueField, field("Xem lại sau mỗi (phút)", minutes)), signed], "Theo dõi",
        async () => { await post("watches", { name: name.value, url: url.value, kind: on.value, value: on.value === "change" ? "" : value.value, minutes: Number(minutes.value), login: signed.box.checked ? 1 : 0 }); await done("rep"); }];
      },
    };
    kind.onchange = () => {
      const [kids, button, save] = make[kind.value]();
      slot.replaceChildren(el("form", { onsubmit: async e => { e.preventDefault(); await save(); } }, kids, el("button", { className: "go wk-save" }, button)));
    };
    kind.onchange();
  }

  await load();
  paint();
  // Tự làm mới việc của Tèo khi có thay đổi, trừ lúc đang gõ hoặc đang mở hộp thêm việc.
  taskTick = async () => {
    if (!rows.isConnected || state.taskWho !== "teo" || main.querySelector("dialog") || main.contains(document.activeElement) && document.activeElement.matches("input:not([type=checkbox]),textarea,select")) return;
    const old = seen;
    await load();
    if (seen !== old) paint();
  };
  main.replaceChildren(el("div", { className: "wk-page" }, nav, el("section", { className: "wk-main" }, el("div", { className: "wk-top" }, seg, el("label", { className: "wk-find" }, icon("search", 18), find)), head, rows),
    btn(icon("plus", 26), addSheet, "go wk-fab", "Thêm việc")));
}
setInterval(() => { if (state.view === "tasks" && taskTick) taskTick().catch(() => {}); }, 4000);

// Mã cũ ở trang khác vẫn gọi show("jobs") và show("inbox"): đưa về trang Nhiệm vụ với bộ lọc tương ứng.
VIEWS.tasks = viewTasks;
VIEWS.jobs = () => { Object.assign(state, { taskWho: "teo", taskList: state.jobTab === "board" ? "all" : "rep", jobTab: "board" }); return show("tasks"); };
VIEWS.inbox = () => { state.taskList = "log"; return show("tasks"); };
