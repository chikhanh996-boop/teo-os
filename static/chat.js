"use strict";
// Trang Trò chuyện, bố cục theo trang chat của Javis OS: cột hội thoại và thư mục bên trái, lời chào và khung soạn tin bên phải.
// "Thư mục" ở đây là nhóm chat (chat_groups): gom hội thoại và kèm lời dặn riêng.
Object.assign(state, { group: null, chatMenu: null, pin: null, goal: null, chatTab: "talks", clips: [] });
const CHAT_NAME = "Hội thoại mới", CHAT_IMAGE = /\.(png|jpe?g|webp|gif)$/i;

function saveText(name, text) {
  const a = el("a", { href: URL.createObjectURL(new Blob([text], { type: "text/markdown" })), download: name.replace(/[<>:"/\\|?*\n]/g, " ").trim() });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
async function renameChat(c, done) {
  const title = prompt("Tên hội thoại", c.title);
  if (title?.trim()) { await put("chats/" + c.id, { title: title.trim() }); done(); }
}
function chatMenu(c, groups, done) {
  const path = "chats/" + c.id;
  const move = options([["", "Không thuộc thư mục nào"], ...groups.map(g => [g.id, g.name])], c.group_id);
  move.ariaLabel = "Chuyển vào thư mục";
  move.onchange = async () => { await put(path, { group_id: Number(move.value) || null }); done(); };
  return el("div", { className: "tc-menu" },
    btn([icon(c.pinned ? "pin-off" : "pin", 14), c.pinned ? "Bỏ ghim" : "Ghim"], async () => { await put(path, { pinned: c.pinned ? 0 : 1 }); done(); }),
    btn([icon("pencil", 14), "Đổi tên"], () => renameChat(c, done)),
    btn([icon("trash-2", 14), "Xoá"], async () => { if (await remove(path, "hội thoại này")) done(); }, "bad"), move);
}
// Chip bấm là mở danh sách: ô chọn thật nằm trong suốt phủ lên trên, chữ hiện ra là mục đang chọn.
function chipPick(select, lead, label = t => t) {
  const text = el("span", {});
  select.redraw = () => { text.textContent = label(select.selectedOptions[0]?.textContent || "", select.value); };
  select.addEventListener("change", select.redraw);
  select.redraw();
  return el("span", { className: "tc-chip", title: select.ariaLabel }, lead, text, icon("chevron-down", 14), select);
}
// Thẻ file: trong khung soạn tin thì có nút bỏ, trong tin đã gửi thì không.
function chatClip(path, drop, pinned) {
  return el("span", { className: "tc-clip" + (pinned ? " pin" : ""), title: path }, CHAT_IMAGE.test(path) ? el("img", { src: mediaUrl(path), alt: "" }) : icon(pinned ? "pin" : "file-text", 18),
    el("span", {}, path.split(/[\\/]/).pop()), drop && btn(icon("x", 14), drop, "", "Bỏ file này"));
}

async function viewChat() {
  const [chats, roles, episodes, projects, groups, skills, sets] = await Promise.all(["chats", "roles", "episodes", "projects", "chat_groups", "skills", "settings"].map(get));
  if (state.group && !groups.some(g => g.id === state.group)) state.group = null;
  if (!chats.length) chats.push({ id: (await post("chats", { title: "" })).id, title: "" });
  if (!chats.some(c => c.id === state.chat)) state.chat = chats.at(-1).id;
  const chat = chats.find(c => c.id === state.chat);
  const messages = await get("messages?chat_id=" + state.chat);
  state.seen = messages.at(-1)?.id || 0;
  const open = id => { state.abort?.abort(); if (id !== state.chat) state.clips = []; state.chat = id; show("chat"); };
  const redo = () => { state.draft = input.value; show("chat"); }; // vẽ lại trang, giữ chữ đang gõ
  const menuDone = () => { state.chatMenu = null; redo(); };
  const fresh = async () => open((await post("chats", { title: "", group_id: state.group })).id);

  // ---------- Cột trái ----------
  let hits = null; // kết quả tìm, null là đang xem danh sách thường
  const cap = text => el("div", { className: "tc-cap" }, text);
  const none = (...text) => el("p", { className: "tc-none" }, text);
  const row = c => [el("div", { className: "tc-item" + (c.id === state.chat ? " on" : "") },
    el("button", { type: "button", className: "tc-go", title: c.title || CHAT_NAME, onclick: () => open(c.id) },
      el("span", { className: "tc-name" }, c.pinned ? icon("pin", 13) : null, c.title || CHAT_NAME), c.line ? el("small", {}, c.line) : null),
    !hits && btn(icon("ellipsis", 16), () => { state.chatMenu = state.chatMenu === c.id ? null : c.id; drawSide(); }, "tc-more", "Tuỳ chọn hội thoại")),
    !hits && c.id === state.chatMenu && chatMenu(c, groups, menuDone)].filter(Boolean);
  const items = el("div", { className: "tc-list" }), dirs = el("div", { className: "tc-list" });
  const pick = options([["", "Tất cả hội thoại"], ...groups.map(g => [g.id, g.name])], state.group);
  pick.ariaLabel = "Lọc theo thư mục";
  pick.onchange = () => { state.group = Number(pick.value) || null; drawSide(); };
  const newDir = async () => {
    const name = prompt("Tên thư mục, ví dụ: Phim con khỉ");
    if (name?.trim()) { state.group = (await post("chat_groups", { name: name.trim() })).id; redo(); }
  };
  function drawSide() {
    pick.value = state.group || "";
    const list = hits || [...chats].reverse().filter(c => !state.group || c.group_id === state.group);
    const pinned = hits ? [] : list.filter(c => c.pinned), rest = list.filter(c => !pinned.includes(c));
    items.replaceChildren(...(pinned.length ? [cap("Đã ghim"), ...pinned.flatMap(row)] : []), ...(rest.length ? [cap(hits ? "Kết quả tìm" : "Gần đây"), ...rest.flatMap(row)] : []),
      ...(list.length ? [] : [hits ? none("Không tìm thấy hội thoại nào.") : state.group ? none("Thư mục này chưa có hội thoại nào.") : none("Chưa có hội thoại nào.", el("br"), "Bấm + để bắt đầu.")]).filter(Boolean));
    dirs.replaceChildren(...groups.flatMap(g => {
      const on = g.id === state.group, mine = chats.filter(c => c.group_id === g.id).reverse(), path = "chat_groups/" + g.id;
      return [el("div", { className: "tc-item" + (on ? " open" : "") }, el("button", { type: "button", className: "tc-go", ariaExpanded: String(on), onclick: () => { state.group = on ? null : g.id; drawSide(); } },
        el("span", { className: "tc-name" }, icon(on ? "folder-open" : "folder", 14), g.name), el("small", {}, mine.length ? mine.length + " hội thoại" : "Chưa có hội thoại"))),
      on && el("div", { className: "tc-dir" },
        field("Lời dặn cho Tèo trong thư mục này", auto(el("textarea", { value: g.prompt, rows: 4, maxLength: 8000, placeholder: "Mọi hội thoại trong thư mục đều theo lời dặn này" }), path, "prompt", v => { g.prompt = v; toast("Đã lưu lời dặn"); })),
        el("div", { className: "tc-menu" }, btn([icon("pencil", 14), "Đổi tên"], async () => { const name = prompt("Tên thư mục", g.name); if (name?.trim()) { await put(path, { name: name.trim() }); redo(); } }),
          btn([icon("trash-2", 14), "Xoá thư mục"], async () => { if (await remove(path, `thư mục "${g.name}", các hội thoại vẫn còn`)) { state.group = null; redo(); } }, "bad")),
        mine.flatMap(row))].filter(Boolean);
    }), ...(groups.length ? [] : [none("Chưa có thư mục nào.", el("br"), "Gom các hội thoại cùng một việc vào thư mục, kèm lời dặn riêng cho Tèo.")]));
  }
  const find = el("input", { type: "search", className: "tc-find", placeholder: "Tìm trong mọi hội thoại…", ariaLabel: "Tìm trong mọi hội thoại" });
  find.oninput = () => { clearTimeout(find.timer); find.timer = setTimeout(async () => { const q = find.value.trim(), found = q.length > 1 ? await get("find-chats?q=" + encodeURIComponent(q)) : null; if (q === find.value.trim()) { hits = found; drawSide(); } }, 250); };
  const panes = {
    talks: el("div", { className: "tc-pane" }, btn([icon("plus", 16), "Hội thoại mới"], fresh, "tc-new"),
      el("div", { className: "tc-proj" }, pick, btn(icon("folder-plus", 16), newDir, "", "Tạo thư mục mới")), find, items),
    folders: el("div", { className: "tc-pane" }, btn([icon("folder-plus", 16), "Thư mục mới"], newDir, "tc-new"), dirs),
  };
  const tabs = { talks: btn([icon("message-circle", 15), "Hội thoại"], () => setTab("talks"), "tc-tab"), folders: btn([icon("folder-tree", 15), "Thư mục"], () => setTab("folders"), "tc-tab") };
  const setTab = id => { state.chatTab = id; for (const k in panes) { panes[k].hidden = k !== id; tabs[k].classList.toggle("on", k === id); } };
  const side = el("aside", { className: "tc-side" + (localStorage.getItem("teo-chatside") ? " shut" : "") },
    el("div", { className: "tc-tabs" }, tabs.talks, tabs.folders, btn(icon("panel-left", 16), () => {
      if (side.classList.contains("open")) side.classList.remove("open"); else localStorage.setItem("teo-chatside", side.classList.toggle("shut") ? "1" : "");
    }, "tc-fold", "Thu gọn hoặc mở cột hội thoại")), panes.talks, panes.folders);
  setTab(state.chatTab);
  drawSide();

  // ---------- Tin nhắn ----------
  const log = el("div", { className: "tc-log" });
  // Ảnh tải xong mới có chiều cao, nên cuộn lại một lần nữa.
  log.addEventListener("load", () => { log.scrollTop = log.scrollHeight; }, true);
  // Hàng nút dưới mỗi tin: giờ, bộ não, chép, và nút đọc cho câu của Tèo.
  const acts = (b, m, text) => b.after(el("div", { className: "tc-acts" },
    el("span", { title: time(m.created) }, [(m.created || "").slice(11, 16) || new Date().toTimeString().slice(0, 5), m.brain].filter(Boolean).join(" · ")),
    btn(icon("copy", 14), async () => { await navigator.clipboard.writeText(text()); toast("Đã chép"); }, "", "Chép"), m.who !== "user" && readButton(text)));
  const bubble = m => {
    const b = el("div", { className: "msg " + m.who });
    if (m.who === "user") {
      const sent = [...m.text.matchAll(/\[(file|file đang mở): ([^\]\n]+)\]/g)];
      b.textContent = m.text.replace(/\s*\[file(?: đang mở)?: [^\]\n]+\] ?/g, "").trim();
      if (sent.length) b.append(el("div", { className: "tc-clips" }, sent.map(([, kind, path]) => kind === "file" && CHAT_IMAGE.test(path) ? thumb(path) : chatClip(path, null, kind !== "file"))));
    } else paint(b, m.text);
    log.append(el("div", { className: "tc-turn " + m.who }, b));
    if (m.id || m.who === "user") acts(b, m, () => m.text);
    pane.classList.remove("hello");
    log.scrollTop = log.scrollHeight;
    return b;
  };
  const line = text => bubble({ who: "teo", text }); // Tèo báo tại chỗ, không gửi cho AI
  // Câu trả lời: thay dòng [chọn: ...] bằng nút bấm và dòng [mục tiêu: ...] bằng một câu dễ đọc.
  function paint(b, text) {
    b.innerHTML = md(text.replace(/^\[chọn: .+\]$/gm, "").replace(/^\[mục tiêu: đạt\]$/gm, "**Đã đạt mục tiêu.**").replace(/^\[mục tiêu: (.+)\]$/gm, (_, s) => `**Mục tiêu ${s}**`));
    const choice = [...text.matchAll(/^\[chọn: (.+)\]$/gm)].at(-1);
    if (choice) b.append(el("div", { className: "tc-picks picks" }, choice[1].split(" | ").map(o => btn(o, () => { log.querySelectorAll(".picks").forEach(p => p.remove()); send(null, o); }))));
  }

  const input = el("textarea", { id: "say", placeholder: "Bạn muốn Tèo làm gì?", rows: 1, ariaLabel: "Tin nhắn" });
  const sendBtn = btn(icon("arrow-up", 18), () => send(), "tc-send", "Gửi"), stopBtn = btn(icon("square", 13), () => state.abort?.abort(), "tc-stop", "Dừng câu đang trả lời");
  // Ô gõ tự cao theo chữ; chỗ nút tròn bên phải là Gọi thoại, Gửi hoặc Dừng tuỳ lúc.
  function sync() {
    input.style.height = "auto";
    input.style.height = Math.min(input.scrollHeight, 200) + "px";
    const has = Boolean(input.value.trim() || state.clips.length);
    sendBtn.hidden = !has;
    stopBtn.hidden = !state.abort;
    phone.hidden = has || Boolean(state.abort);
  }
  const fill = text => { input.value = text; sync(); input.focus(); };

  // spoken: câu vừa nói trong cuộc gọi. Trả về câu trả lời để đọc lên, hoặc "" khi hỏng.
  // ready: chữ có sẵn (bấm nút, hàng chờ, vòng mục tiêu), không lấy từ ô nhập.
  async function send(spoken, ready) {
    const typed = !spoken && !ready;
    let text = spoken || ready || input.value.trim();
    if (!text && !(typed && state.clips.length) || spoken && state.abort) return "";
    if (typed) { input.value = ""; menu.hidden = true; sync(); }
    if (!spoken && text && await command(text)) return "";
    if (typed && state.clips.length) { text = [text, ...state.clips.splice(0).map(p => `[file: ${p}]`)].filter(Boolean).join("\n"); drawClips(); }
    if (state.abort) {
      waiting.push(text);
      drawWaiting();
      return "";
    }
    if (state.pin && !spoken && !text.includes(state.pin)) text += `\n\n[file đang mở: ${state.pin}]`;
    log.querySelectorAll(".picks").forEach(p => p.remove());
    bubble({ who: "user", text });
    const out = bubble({ who: "teo", text: "Tèo đang nghĩ..." });
    const abort = state.abort = new AbortController();
    sync();
    pet("think");
    let answer = "", failed = "";
    try {
      const r = await fetch("/api/chat/" + state.chat, { method: "POST", headers: { "X-Teo": "1" }, body: JSON.stringify({ text, call: Boolean(spoken) }), signal: abort.signal });
      if (!r.ok) throw new Error((await r.json()).error);
      const reader = r.body.pipeThrough(new TextDecoderStream()).getReader();
      let buffer = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        const lines = (buffer += value).split("\n");
        buffer = lines.pop();
        for (const line of lines) {
          const ev = JSON.parse(line);
          if (ev.error) failed = ev.error;
          if (ev.ask) out.parentNode.after(askCard(ev.ask));
          if (ev.asked) log.querySelector(`[data-ask="${ev.asked}"]`)?.remove();
          answer = ev.done ?? answer + (ev.text || (ev.step ? `\n\n${ev.step}\n\n` : ""));
        }
        pet(answer ? "talk" : "think");
        paint(out, answer.replace(/```teo[\s\S]*?(```|$)/g, "").trim() || "Tèo đang ghi vào app...");
        log.scrollTop = log.scrollHeight;
      }
    } catch (e) {
      failed = e.name === "AbortError" ? "Đã dừng." : e.message;
    }
    log.querySelectorAll("[data-ask]").forEach(c => c.remove());
    if (failed === "Đã dừng.") pet(""); else pet(failed ? "sad" : "happy", 2500);
    if (failed) { out.innerHTML = md(answer); out.append(el("p", { className: failed === "Đã dừng." ? "dim" : "late" }, failed)); }
    else acts(out, { who: "teo" }, () => answer);
    if (state.abort === abort) {
      state.abort = null;
      sync();
    }
    if (!messages.length && !chat.title) { title.firstChild.textContent = chat.title = text.split("\n")[0].slice(0, 50); drawSide(); }
    if (log.isConnected && !spoken) next(failed, answer);
    return failed ? "" : answer;
  }
  // ---------- Hàng chờ và mục tiêu ----------
  const waiting = [], waitBar = el("div", { className: "tc-bar", hidden: true }), goalBar = el("div", { className: "tc-bar", hidden: true });
  const unqueue = () => { fill([...waiting.splice(0), input.value].filter(Boolean).join("\n")); drawWaiting(); };
  function drawWaiting() {
    waitBar.hidden = !waiting.length;
    waitBar.replaceChildren(icon("hourglass", 16), el("span", { className: "grow" }, `Chờ gửi (${waiting.length}): ${waiting[0]?.slice(0, 90) || ""}`), btn("Lấy lại", unqueue));
  }
  if (state.goal?.chat !== state.chat) state.goal = null;
  if (state.goal) state.goal.paused = true; // vừa mở lại trang thì chờ bạn bấm Làm tiếp
  function drawGoal() {
    const g = state.goal;
    goalBar.hidden = !g;
    if (g) goalBar.replaceChildren(icon("circle-dot", 16), el("span", { className: "grow", title: g.text }, el("b", {}, "Mục tiêu "), g.text.slice(0, 120)),
      el("span", { className: "tc-clock" }, `vòng ${g.round}/5${g.paused ? ", đang tạm dừng" : ""}`),
      g.paused ? btn([icon("play", 13), "Làm tiếp"], () => { g.paused = false; g.round = Math.min(g.round, 4); drawGoal(); if (!state.abort) again(); }, "go") : btn([icon("pause", 13), "Tạm dừng"], () => { g.paused = true; drawGoal(); }),
      btn(icon("x", 14), () => { state.goal = null; drawGoal(); }, "", "Bỏ mục tiêu"));
  }
  const again = () => { state.goal.round++; drawGoal(); send(null, `/goal Làm tiếp mục tiêu: ${state.goal.text}\nVòng ${state.goal.round}/5. Kiểm tra lại bằng dữ liệu thật rồi làm phần còn thiếu.`); };
  // shortcut: vòng lặp mục tiêu chạy trong trang này nên đóng trang là dừng; chuyển thành việc nền khi cần chạy lâu.
  function next(failed, answer) {
    const g = state.goal;
    if (failed) { // bấm Dừng hoặc lỗi thì trả hàng chờ về ô nhập, không tự gửi tiếp
      if (g) { g.paused = true; drawGoal(); }
      if (waiting.length) unqueue();
      return;
    }
    const verdict = g && [...answer.matchAll(/^\[mục tiêu: (.+)\]$/gm)].at(-1)?.[1];
    if (g && !g.paused && verdict !== undefined) {
      const missing = verdict.startsWith("còn thiếu") && verdict;
      const stuck = missing && plain(missing) === g.last;
      g.last = missing && plain(missing);
      if (verdict === "đạt") state.goal = null;
      else if (!missing || stuck || g.round >= 5 || /^\[chọn: /m.test(answer)) { g.paused = true; line(stuck ? "Hai vòng liền vẫn thiếu đúng một thứ nên Tèo tạm dừng để hỏi bạn." : g.round >= 5 ? "Đã đủ 5 vòng, Tèo tạm dừng." : "Tèo tạm dừng, cần bạn trả lời."); }
      drawGoal();
    } else if (g && verdict === undefined) { g.paused = true; drawGoal(); }
    if (waiting.length) { const text = waiting.shift(); drawWaiting(); send(null, text); } else if (state.goal && !state.goal.paused) again();
  }

  // ---------- Lệnh gạch chéo ----------
  const COMMANDS = [["new", "Mở hội thoại mới"], ["plan", "Chỉ lập kế hoạch, chưa làm: /plan việc cần làm"], ["goal", "Tự làm và tự kiểm tới khi đạt, tối đa 5 vòng: /goal mục tiêu"], ["compact", "Nén phần cũ của hội thoại cho nhẹ"], ["retry", "Hỏi lại câu vừa rồi"], ["stop", "Dừng câu đang trả lời"],
    ["model", "Xem hoặc đổi bộ não: /model gemini"], ["memory", "Tèo đang nhớ gì về bạn"], ["tasks", "Việc nền và nhắc hẹn"], ["usage", "Lượng AI đã dùng"], ["export", "Tải hội thoại này về máy"], ["help", "Danh sách lệnh"]];
  // Trả về true khi đã xử lý tại chỗ, không cần gửi cho AI.
  async function command(text) {
    const [, word, rest] = text.match(/^\/([\w-]+)\s*([\s\S]*)$/) || [];
    const wait = () => state.abort && (toast("Đợi Tèo trả lời xong đã"), true);
    if (word === "plan" && !rest || word === "goal" && !rest) { fill(`/${word} `); toast("Gõ tiếp nội dung sau lệnh"); return true; }
    if (word === "goal" && !text.startsWith("/goal Làm tiếp mục tiêu: ")) {
      if (rest === "clear") { state.goal = null; drawGoal(); return true; }
      if (wait()) return true;
      state.goal = { chat: state.chat, text: rest, round: 1, last: "", paused: false };
      drawGoal();
    }
    const run = {
      new: fresh, stop: () => state.abort?.abort(),
      help: () => line(COMMANDS.map(([c, about]) => `- **/${c}** ${about}`).join("\n") + "\n\nGõ /tên-skill ở bất kỳ đâu trong câu để gọi skill."),
      compact: async () => { if (wait()) return; const out = line("Đang nén..."); try { out.textContent = `Đã nén ${(await post("compact/" + state.chat)).count} tin cũ. Tin gốc vẫn còn để bạn xem lại.`; } catch (e) { out.textContent = "Chưa nén được: " + e.message; } },
      retry: async () => { const last = (await get("messages?chat_id=" + state.chat)).filter(m => m.who === "user").at(-1); if (!wait()) last ? send(null, last.text) : toast("Chưa có câu nào để hỏi lại"); },
      model: async () => {
        const s = await get("settings"), ready = s.brains.filter(b => b.ready), b = ready.find(x => x.id === rest.toLowerCase());
        if (!b) return line(`Đang dùng **${s.brain}**. Đổi bằng cách gõ:\n\n` + ready.map(x => `- /model ${x.id} (${x.name})`).join("\n"));
        await useBrain(b.id); line("Đã đổi sang " + b.name);
      },
      memory: () => show("mind"), tasks: () => show("jobs"), usage: () => show("power"),
      export: async () => saveText((chat.title || "chat") + ".md", `# ${chat.title}\n\n` + (await get("messages?chat_id=" + state.chat)).map(m => `## ${m.who === "user" ? "Bạn" : "Tèo"} (${time(m.created)})\n\n${m.text}`).join("\n\n")),
    }[word];
    if (!run) return false;
    await run();
    return true;
  }
  const menu = el("div", { className: "tc-slash", role: "listbox", hidden: true });
  let at = 0, rows = [];
  const drawMenu = () => {
    const before = input.value.slice(0, input.selectionStart), hit = before.match(/(^|\s)\/([\w-]*)$/);
    const start = hit && !hit[1] && hit.index === 0, fits = ([c]) => c.startsWith(hit[2].toLowerCase());
    const cmds = start ? COMMANDS.filter(fits) : [];
    const mine = hit ? skills.filter(s => s.active).map(s => [slug(s.name), s.description || s.name]).filter(fits).slice(0, 12 - cmds.length) : [];
    at = Math.min(at, Math.max(0, cmds.length + mine.length - 1));
    rows = [...cmds, ...mine].map(([c, about], i) => {
      const b = el("button", { type: "button", role: "option", ariaSelected: String(i === at), className: i === at ? "on" : "" }, el("b", {}, "/" + c), el("span", {}, about));
      b.onclick = () => {
        menu.hidden = true;
        fill(before.slice(0, before.length - hit[2].length) + c + " " + input.value.slice(input.selectionStart));
      };
      return b;
    });
    menu.hidden = !rows.length;
    menu.replaceChildren(...(cmds.length ? [cap("Lệnh"), ...rows.slice(0, cmds.length)] : []), ...(mine.length ? [cap("Kỹ năng"), ...rows.slice(cmds.length)] : []));
    rows[at]?.scrollIntoView({ block: "nearest" });
  };
  input.addEventListener("input", () => { at = 0; sync(); drawMenu(); });
  input.addEventListener("blur", () => setTimeout(() => { menu.hidden = true; }, 200));
  input.addEventListener("keydown", e => {
    if (e.key === "Escape") more.hidden = true;
    if (!menu.hidden && !e.isComposing) {
      const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
      if (step) { e.preventDefault(); at = (at + step + rows.length) % rows.length; return drawMenu(); }
      if (e.key === "Escape") { menu.hidden = true; return; }
      const typed = input.value.slice(0, input.selectionStart).match(/\/([\w-]*)$/)?.[1];
      // Gõ đủ tên lệnh rồi thì Enter là gửi luôn.
      if (e.key === "Tab" || e.key === "Enter" && "/" + typed !== rows[at].firstChild.textContent) { e.preventDefault(); return rows[at].click(); }
    }
    // isComposing: đang gõ dở dấu tiếng Việt thì Enter chưa phải là gửi.
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); }
  });

  // ---------- File gửi kèm ----------
  const clips = el("div", { className: "tc-clips", hidden: true });
  function drawClips() {
    clips.replaceChildren(...[state.pin && chatClip(state.pin, () => { state.pin = null; drawClips(); }, true), ...state.clips.map((p, i) => chatClip(p, () => { state.clips.splice(i, 1); drawClips(); }))].filter(Boolean));
    clips.hidden = !clips.childElementCount;
    sync();
  }
  const attach = async list => {
    for (const f of list) { state.clips.push(await uploadFile(f)); drawClips(); }
    input.focus();
  };
  const picker = el("input", { type: "file", multiple: true, hidden: true, accept: ".txt,.md,.csv,.json,.srt,.docx,.xlsx,.xls,.pdf,.png,.jpg,.jpeg,.webp,.gif,.mp3,.m4a,.ogg,.wav" });
  picker.onchange = () => { attach([...picker.files]); picker.value = ""; };
  input.addEventListener("paste", e => {
    const pasted = [...e.clipboardData.files];
    if (pasted.length) { e.preventDefault(); attach(pasted); }
  });
  const more = el("div", { className: "tc-pop", role: "menu", hidden: true },
    btn([icon("paperclip"), "Đính kèm file hoặc ảnh"], () => picker.click(), "", "Ảnh, âm thanh, văn bản, Word, Excel hoặc PDF. Kéo thả hay dán ảnh vào khung chat cũng được"),
    btn([icon("terminal"), "Lệnh và kỹ năng"], () => { fill(input.value ? input.value.replace(/\s*$/, " /") : "/"); drawMenu(); }),
    btn([icon("plug"), "Kết nối ứng dụng"], () => goPage("apps")));
  const plus = btn(icon("plus", 18), e => { e.stopPropagation(); more.hidden = !more.hidden; }, "tc-plus", "Đính kèm file, gọi lệnh, kết nối ứng dụng");

  const bar = el("div", { className: "tc-bar", hidden: true });
  const phone = btn(icon("phone", 16), () => startCall({ bar, alive: () => log.isConnected, send, stop: () => { state.abort?.abort(); state.abort = null; sync(); } }), "tc-call", "Gọi thoại với Tèo: nói chuyện rảnh tay");
  const Speech = window.SpeechRecognition || window.webkitSpeechRecognition;
  const mic = Speech && btn(icon("mic", 18), () => {
    const rec = new Speech();
    rec.lang = "vi-VN";
    rec.onresult = e => fill((input.value + " " + e.results[0][0].transcript).trim());
    rec.onerror = e => toast("Không nghe được: " + e.error);
    rec.onend = () => { mic.replaceChildren(icon("mic", 18)); mic.classList.remove("on"); };
    mic.replaceChildren(icon("circle-stop", 18));
    mic.classList.add("on");
    rec.start();
  }, "tc-mic", "Nói thay vì gõ (âm thanh gửi tới dịch vụ nhận giọng của trình duyệt)");

  // ---------- Hàng chip dưới khung soạn tin ----------
  const role = options([["", "Tèo trả lời"], ...roles.map(r => [r.id, "Trợ lý: " + r.name])], chat.role_id);
  const ep = options([["", "Không kèm tập phim"], ...episodes.map(e => [e.id, `${projects.find(p => p.id === e.project_id)?.title} - tập ${e.num}`])], chat.episode_id);
  role.ariaLabel = "Người trả lời";
  ep.ariaLabel = "Tập phim gửi kèm";
  role.onchange = () => put("chats/" + state.chat, { role_id: Number(role.value) || null });
  ep.onchange = () => put("chats/" + state.chat, { episode_id: Number(ep.value) || null });
  const using = sets.brains.find(b => b.id === sets.brain);
  const brain = options([...sets.brains.filter(b => b.ready || b === using).map(b => [b.id, b.name]), ["+", "Thêm hoặc sửa bộ não..."]], sets.brain);
  brain.ariaLabel = "Bộ não đang trả lời";
  const useBrain = async id => { await post("settings", { brain: sets.brain = brain.value = id, use: true }); brain.redraw(); brainLabel(); };
  brain.onchange = async () => {
    if (brain.value === "+") { brain.value = sets.brain; return goPage("models"); }
    await useBrain(brain.value);
    toast("Đã đổi sang " + brain.selectedOptions[0].textContent);
  };
  const effort = options([["", "Mặc định"], ["low", "Nhanh"], ["medium", "Vừa"], ["high", "Kỹ, chậm và tốn lượt hơn"]], sets.effort);
  effort.ariaLabel = "Mức suy nghĩ (Claude và ChatGPT qua Codex)";
  effort.onchange = async () => { await post("background", { effort: effort.value }); toast("Đã lưu mức suy nghĩ"); };
  const under = el("div", { className: "tc-under" }, chipPick(role, icon("bot", 15), (t, v) => v ? t.replace("Trợ lý: ", "") : "Tèo"), chipPick(ep, icon("play", 14), (t, v) => v ? t : "Chọn tập phim"), el("span", { className: "grow" }),
    chipPick(brain, el("i", { className: "tc-dot" + (using?.ready ? " listen" : " muted") }), t => t.split(" (")[0]), chipPick(effort, icon("brain", 15), t => t.split(",")[0]));
  const tips = el("div", { className: "tc-tips" }, ["Nhắc mình 8 giờ sáng mai đăng video", "Ghi nhớ mình thích phim cổ trang", "Nghĩ giúp 3 ý tưởng phim ngắn hài"].map(t => btn(t, () => fill(t))),
    el("span", {}, "Gõ / để xem các lệnh nhanh"));

  // ---------- Ghép trang ----------
  const folder = groups.find(g => g.id === chat.group_id);
  const title = btn([el("span", {}, chat.title || CHAT_NAME), icon("pencil", 14)], () => renameChat(chat, redo), "tc-title", "Đổi tên hội thoại");
  const pane = el("section", { className: "tc-main hello", onclick: () => { side.classList.remove("open"); more.hidden = true; }, ondragover: e => e.preventDefault(), ondrop: e => { e.preventDefault(); attach([...e.dataTransfer.files]); } },
    el("header", { className: "tc-head" }, btn(icon("panel-left", 18), e => { e.stopPropagation(); side.classList.toggle("open"); }, "tc-open", "Mở danh sách hội thoại"), title,
      folder && el("span", { className: "tc-in" }, icon("folder", 14), folder.name)),
    el("div", { className: "tc-hello" }, el("img", { src: "/icon-192.png", alt: "" }), el("b", {}, "Chào bạn!"), el("span", {}, "Hôm nay mình cùng làm gì?")),
    log, el("div", { className: "tc-dock" }, bar, goalBar, waitBar,
      el("div", { className: "tc-compose" }, menu, more, el("div", { className: "tc-box" }, clips, plus, input, picker, el("div", { className: "tc-tools" }, mic, phone, sendBtn, stopBtn))), under, tips));
  main.replaceChildren(el("div", { className: "tc" }, side, pane));
  input.value = state.draft;
  state.draft = "";
  const newest = messages.at(-1);
  messages.forEach(m => { const b = bubble(m); if (m !== newest) b.querySelector(".picks")?.remove(); }); // nút của câu hỏi cũ đã hết hiệu lực
  drawGoal();
  drawClips();
  if (!matchMedia("(pointer:coarse)").matches) input.focus(); // điện thoại: đừng tự bật bàn phím
}
VIEWS.chat = viewChat;
