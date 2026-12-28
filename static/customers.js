"use strict";
// Trang Chatbot: bot trả lời khách và hòm thư để người thật vào cuộc. Bố cục theo Javis OS: khung hai cột ở tab Hội thoại, thẻ bot ở tab Bot.
// Dùng chung app.js, crew.js (check, nameOf, time), shell.js (icon, goPage), channels.js (GUIDE, LIGHT, CHAN_ICON, các hàm lk*).
Object.assign(state, { botTab: "inbox", customer: null, botQuery: "", botNeed: false, botPick: "", botOpen: null });
const KINDS = [["zalo", "Zalo Bot"], ["zalome", "Zalo cá nhân (quét QR)"], ["telegram", "Telegram"], ["messenger", "Messenger (Fanpage)"], ["shopee", "Shopee"], ["tiktokshop", "TikTok Shop"]];
const PAGE_GUIDE = ["Mở developers.facebook.com bằng tài khoản quản trị Fanpage, vào Ứng dụng của tôi, bấm Tạo ứng dụng.",
  "Chọn trường hợp sử dụng Tương tác với khách hàng trên Messenger from Meta, rồi tạo xong ứng dụng.",
  "Trong phần cài đặt Messenger API, kết nối Fanpage của bạn và cấp đủ quyền pages_messaging, pages_manage_metadata, pages_read_engagement.",
  "Ở dòng Fanpage đó bấm Tạo mã. Chép mã bắt đầu bằng EAA, dán vào ô dưới.",
  "Lúc đầu có thể Meta chỉ cho bot thấy tin của người có vai trò trong ứng dụng. Muốn trả lời mọi khách, có thể phải chuyển ứng dụng sang Live và xin duyệt quyền."];
// Shopee và TikTok Shop không có token để dán: bạn làm app trên sàn, đồng ý cho shop, rồi dán địa chỉ trang hiện ra.
const MARKET = {
  shopee: { app: "Partner ID", secret: "Partner Key", back: true, steps: ["Mở open.shopee.com, đăng ký tài khoản nhà phát triển và tạo một app loại Seller In-house System.",
    "Xin Shopee mở quyền chat (SellerChat) cho app. Chưa có quyền này thì bot không đọc được tin.", "Trong app, đặt Redirect URL là một địa chỉ https bất kỳ của bạn, rồi điền đúng địa chỉ đó vào ô dưới.",
    "Chép Partner ID và Partner Key vào ô dưới, bấm Mở trang đăng nhập shop, đăng nhập tài khoản chính của shop và bấm đồng ý.", "Trang hiện ra sau đó có thể báo lỗi, không sao. Chép nguyên thanh địa chỉ của nó, dán vào ô cuối trong vài phút."] },
  tiktokshop: { app: "App Key", secret: "App Secret", service: true, steps: ["Mở partner.tiktokshop.com, đăng ký nhà phát triển và tạo một app Custom cho shop của bạn.",
    "Trong phần quyền của app, xin nhóm quyền Customer Service và quyền đọc thông tin shop.", "Đặt Redirect URL là một địa chỉ https bất kỳ của bạn.",
    "Chép App Key, App Secret, Service ID vào ô dưới, bấm Mở trang đăng nhập shop và bấm đồng ý.", "Trang hiện ra sau đó có thể báo lỗi, không sao. Chép nguyên thanh địa chỉ của nó, dán vào ô cuối trong vài phút."] },
};
function marketForm(channel) {
  const m = MARKET[channel], box = (hint, secret) => el("input", { autocomplete: "off", placeholder: hint, type: secret ? "password" : "text" });
  const f = { app: box("Dãy mã của app"), secret: box("Dán khoá vào đây", true), ...(m.service ? { service: box("Dãy số") } : {}), ...(m.back ? { back: box("https://...") } : {}), answer: box("https://...?code=...", true) };
  const values = () => Object.fromEntries(Object.entries(f).map(([k, i]) => [k, i.value]));
  const open = btn("Mở trang đăng nhập shop", async () => { const r = await post("bot", { link: true, channel, fields: values() }); window.open(r.url, "_blank", "noopener"); });
  return { values, clear: () => { f.secret.value = f.answer.value = ""; }, node: el("div", {}, lkSteps(m.steps), el("div", { className: "grid" }, field(m.app, f.app), field(m.secret, f.secret), f.service && field("Service ID", f.service), f.back && field("Redirect URL trong app", f.back)),
    el("div", { className: "row" }, open), field("Địa chỉ trang hiện ra sau khi đồng ý", f.answer)) };
}
const WHO = { customer: "Khách", ai: "Bot", you: "Bạn" };
// Ai đang trả lời khách: [biểu tượng, chữ].
const TALK_MODE = { ai: ["bot", "Bot trả lời"], human: ["user", "Bạn trả lời"], off: ["bell-off", "Đang bỏ qua"] };
// Giờ ngắn cho danh sách: hôm nay hiện giờ, ngày khác hiện ngày/tháng.
const lkWhen = t => !t ? "" : t.slice(0, 10) === new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10) ? t.slice(11, 16) : `${t.slice(8, 10)}/${t.slice(5, 7)}`;

async function viewCustomers() {
  clearTimeout(viewCustomers.timer);
  viewCustomers.refresh = null;
  const list = await get("bots");
  const body = await (state.botTab === "inbox" ? inboxTab(list) : state.botTab === "stats" ? botStats() : botsTab(list));
  if (state.view !== "customers") return;
  main.replaceChildren(...body);
  viewCustomers.refresh?.();
}

// ---------- Hội thoại ----------
function inboxTab(list) {
  const toBots = () => goPage("customers", 1);
  if (!list.length) return [el("div", { className: "lk-box" }, lkBlank("messages-square", "Chưa có hội thoại nào", "Tạo một bot trên Zalo, Telegram hoặc Messenger. Khách nhắn tới là hiện ở đây.", btn([icon("plus"), "Thêm kênh"], toBots, "go")))];
  const find = el("input", { type: "search", placeholder: "Tìm khách, SĐT", value: state.botQuery, ariaLabel: "Tìm khách" });
  const need = el("button", { type: "button", className: "lk-chip", title: "Chỉ hiện khách đang chờ bạn trả lời" });
  const pick = options([["", "Mọi bot"], ...list.map(b => [b.id, `${b.name} · ${nameOf(KINDS, b.channel)}`])], state.botPick);
  pick.ariaLabel = "Lọc theo bot";
  const people = el("div", { className: "lk-people" }), room = el("div", { className: "lk-room" });
  const box = el("div", { className: "lk-box" });
  let current = null, last = "", info = false;
  const blank = () => room.replaceChildren(lkBlank("messages-square", "", "Chọn một hội thoại bên trái để đọc."));

  function personRowOf(c) {
    const [pic, text] = c.waiting ? ["hand", "Cần bạn"] : TALK_MODE[c.mode] || TALK_MODE.ai;
    return el("button", { type: "button", className: "lk-row" + (c.id === state.customer ? " on" : "") + (c.waiting ? " need" : "") + (c.unread > 0 ? " new" : ""), onclick: () => open(c) },
      lkAva(c.name || "Khách"),
      el("span", { className: "lk-text" },
        el("span", { className: "lk-line" }, el("b", {}, c.name || "Khách"), el("span", { className: "lk-time" }, lkWhen(c.last))),
        el("span", { className: "lk-line" }, el("span", { className: "lk-prev" }, (c.preview || "").slice(0, 70)), c.unread > 0 && el("i", { className: "lk-count" }, c.unread), c.waiting && lkDot("bad", "Đang chờ bạn trả lời")),
        el("span", { className: "lk-sub" }, icon(pic, 12), `${text} · ${c.bot}`)));
  }
  async function drawPeople() {
    const found = await get(`customers?q=${encodeURIComponent(state.botQuery)}&bot=${encodeURIComponent(state.botPick)}`);
    const waits = found.filter(c => c.waiting).length, shown = state.botNeed ? found.filter(c => c.waiting) : found;
    need.replaceChildren(icon("hand", 14), "Cần bạn " + waits);
    need.classList.toggle("on", state.botNeed);
    need.ariaPressed = String(state.botNeed);
    people.replaceChildren(...(shown.length ? shown.map(personRowOf)
      : [lkBlank("messages-square", "", state.botNeed ? "Không có khách nào đang chờ bạn." : state.botQuery ? "Không tìm thấy." : "Chưa có khách nào nhắn.")]));
    return found;
  }
  async function open(c) {
    state.customer = c.id;
    current = c;
    last = "";
    box.classList.add("reading");
    const act = async (action, more = {}) => { const r = await post("customer", { id: c.id, action, ...more }); return r; };
    const redo = async () => { const now = (await drawPeople()).find(x => x.id === c.id); if (now) await open(now); };
    const log = el("div", { className: "lk-talks" });
    const say = el("textarea", { rows: 2, ariaLabel: "Trả lời khách", placeholder: "Gõ câu trả lời, hoặc gõ ý chính rồi bấm Tèo soạn" });
    const send = el("button", { type: "button", className: "go", onclick: async () => {
      if (!say.value.trim()) return toast("Chưa gõ câu trả lời");
      await busy(send, "Đang gửi...", () => act("reply", { text: say.value }));
      say.value = "";
      await redo();
    } }, icon("send"), "Gửi khách");
    const pick = el("input", { type: "file", hidden: true, onchange: async () => {
      const f = pick.files[0];
      pick.value = "";
      if (f?.size > 20_000_000) return toast("File quá 20 MB, bạn nén lại hoặc gửi link giúp nhé");
      if (!f || !confirm(`Gửi "${f.name}" cho ${c.name || "khách"}?`)) return;
      await busy(attach, "Đang gửi...", async () => {
        const r = await fetch(`/api/customer-file?id=${c.id}&name=${encodeURIComponent(f.name)}`, { method: "POST", headers: { "X-Teo": "1" }, body: f });
        if (!r.ok) throw new Error((await r.json()).error);
      });
      await redo();
    } });
    const attach = el("button", { type: "button", onclick: () => pick.click() }, icon("paperclip"), "Ảnh, file");
    const draft = el("button", { type: "button", onclick: async () => { say.value = (await busy(draft, "Đang soạn...", () => act("draft", { text: say.value }))).text; } }, icon("sparkles"), "Tèo soạn");
    const mode = options([["ai", "Bot trả lời"], ["human", "Mình trả lời, bot im"], ["off", "Bỏ qua khách này"]], c.mode);
    mode.ariaLabel = "Ai trả lời khách này";
    mode.onchange = async () => { await act("mode", { value: mode.value }); await redo(); };
    const phone = el("input", { value: c.phone, type: "tel" }), email = el("input", { value: c.email, type: "email" }), note = el("textarea", { value: c.note, rows: 2 }), memory = el("textarea", { value: c.memory, rows: 4 }), tags = el("input", { value: c.tags, placeholder: "khách sỉ, hẹn gọi lại" });
    const panel = el("div", { className: "lk-info", hidden: !info }, el("div", { className: "grid" }, field("Điện thoại", phone), field("Email", email)), field("Nhãn, cách nhau bằng dấu phẩy", tags), field("Ghi chú", note), field("Bot tự nhớ, mỗi dòng một điều, sửa hay xoá được", memory),
      el("div", { className: "lk-acts" }, btn("Lưu", async () => { await act("info", { phone: phone.value, email: email.value, note: note.value, tags: tags.value, memory: memory.value }); toast("Đã lưu"); }, "go"), el("span", { className: "grow" }),
        !state.staff && btn([icon("trash-2"), "Xoá cuộc chat"], async () => { if (confirm("Xoá cuộc chat này khỏi Tèo? Không khôi phục được.")) { await act("delete"); state.customer = null; show("customers"); } }, "bad")));
    room.replaceChildren(
      el("div", { className: "lk-roomhead" },
        btn(icon("arrow-left", 18), () => { state.customer = null; current = null; box.classList.remove("reading"); blank(); drawPeople().catch(() => {}); }, "sq lk-back", "Về danh sách"),
        lkAva(c.name || "Khách"),
        el("div", { className: "grow" }, el("div", { className: "lk-name" }, c.name || "Khách"), el("div", { className: "lk-sub" }, icon(CHAN_ICON[c.channel] || "message-circle", 12), `${c.bot} · ${nameOf(KINDS, c.channel)}`)),
        mode, btn(icon("circle-user", 18), () => { info = !info; panel.hidden = !info; }, "sq", "Thông tin khách")),
      panel,
      c.waiting && el("div", { className: "lk-wait" }, icon("hand", 16), el("span", { className: "grow" }, c.waiting), btn("Đã xem", async () => { await act("seen"); await redo(); })),
      log,
      el("div", { className: "lk-say" }, say, el("div", { className: "lk-acts" }, send, attach, pick, draft, el("span", { className: "dim grow" }, "Bạn gửi tin thì bot tự nhường cuộc chat này."))));
    open.log = async () => {
      const talks = await get("talks/" + c.id), mark = JSON.stringify(talks.at(-1) || 0) + talks.length;
      if (mark === last || current !== c) return;
      last = mark;
      log.replaceChildren(...talks.map(t => el("div", { className: "msg " + t.who }, t.text, el("div", { className: "dim" }, `${t.staff || WHO[t.who]} · ${time(t.created)} `,
        t.who === "you" && !state.staff && !t.text.startsWith("[Đã gửi file ") && btn("Dạy bot câu này", async () => { await act("teach", { talk: t.id }); toast("Bot đã học. Sửa lại được ở tab Bot, ô Thông tin."); }, "link")))));
      log.scrollTop = log.scrollHeight;
      if (document.visibilityState === "visible") await act("read");
    };
    await open.log();
    await drawPeople();
  }
  const redraw = () => drawPeople().catch(() => {});
  find.oninput = () => { state.botQuery = find.value.trim(); clearTimeout(find.timer); find.timer = setTimeout(redraw, 300); };
  need.onclick = () => { state.botNeed = !state.botNeed; redraw(); };
  pick.onchange = () => { state.botPick = pick.value; redraw(); };
  viewCustomers.refresh = async () => {
    if (state.view !== "customers" || state.botTab !== "inbox" || !people.isConnected) return;
    try {
      const found = await drawPeople();
      const now = found.find(c => c.id === state.customer);
      if (!current && now) await open(now);
      else if (current) {
        // Bot vừa gọi người hoặc vừa nhường: vẽ lại cả khung, trừ lúc bạn đang gõ dở.
        const typing = [...room.querySelectorAll("textarea,input")].some(i => i === document.activeElement) || room.querySelector(".lk-say textarea")?.value;
        if (now && !typing && (now.waiting !== current.waiting || now.mode !== current.mode)) await open(now); else await open.log();
      }
    } catch { /* mất mạng thoáng qua, lần sau thử lại */ }
    clearTimeout(viewCustomers.timer);
    viewCustomers.timer = setTimeout(() => viewCustomers.refresh?.(), 4000);
  };
  blank();
  box.append(el("div", { className: "lk-side" },
    el("div", { className: "lk-find" }, el("div", { className: "lk-search" }, icon("search", 16), find), el("div", { className: "lk-filter" }, need, pick),
      list.every(b => !b.active) && el("div", { className: "lk-warn late" }, icon("triangle-alert", 15), el("span", {}, "Các bot đang tắt. ", !state.staff && btn("Sang tab Bot để bật", toBots, "link")))),
    people), room);
  return [box];
}

// ---------- Bot ----------
async function botsTab(list) {
  const [roles, settings] = await Promise.all([get("roles"), get("settings")]);
  const lists = { roles: [["", "Không"], ...roles.map(r => [r.id, r.name])], brains: [["", "Như việc nền"], ...settings.brains.filter(b => b.ready).map(b => [b.id, b.name])] };
  if (state.botOpen === null && list.length === 1) state.botOpen = list[0].id;
  const make = LOCAL && btn([icon("plus"), "Tạo bot mới"], newBot, "go");
  return [el("div", { className: "lk-bots" },
    el("p", { className: "lk-intro" }, "Mỗi bot trả lời khách trên một kênh, chỉ biết những gì bạn viết cho nó và file trong thư mục tài liệu của nó. Bot không thấy trí nhớ, ghi chú hay dịch vụ bạn đã kết nối."),
    el("div", { className: "lk-bar" }, lkHead("Bot trả lời khách", list.length > 0 && list.length + " bot"), el("span", { className: "grow" }), list.length > 0 && make),
    el("div", { className: "lk-list" }, list.length ? list.map(b => botCard(b, lists))
      : el("div", { className: "card" }, lkBlank("bot", "Chưa có bot nào", "Bot tự trả lời khách trên Zalo, Telegram hoặc Messenger, chỗ nào không chắc thì gọi bạn.", make))),
    !LOCAL && el("p", { className: "dim" }, "Bot chỉ tạo và đổi được khi ngồi trước máy tính."))];
}

// ---------- Thống kê ----------
async function botStats() {
  const s = await get("bot-stats?days=" + (state.botDays || 7)), top = Math.max(1, ...s.days.map(d => d[1])), rush = Math.max(1, ...s.hours), said = s.ai + s.you;
  const pick = options([[7, "7 ngày"], [30, "30 ngày"], [90, "3 tháng"]], state.botDays || 7);
  pick.ariaLabel = "Khoảng thời gian";
  pick.onchange = () => { state.botDays = pick.value; show("customers"); };
  const tile = (label, value, note) => el("div", { className: "tile" }, el("small", {}, label), el("b", {}, String(value)), el("div", { className: "dim" }, note));
  const chart = (rows, max, label) => el("div", { className: "chart", role: "img", ariaLabel: label }, rows.map(([name, v]) => el("i", { title: `${name}: ${v} tin`, style: `height:${v / max * 100}%` })));
  const card = (title, ...kids) => el("div", { className: "card set" }, el("div", { className: "set-h" }, el("b", {}, title)), ...kids);
  return [el("div", { className: "sys" }, el("div", { className: "bar-h row" }, el("h2", {}, "Thống kê chatbot"), pick),
    el("div", { className: "tiles" }, tile("Khách đã nhắn", s.people, s.customer + " tin từ khách"), tile("Bot trả lời", s.ai, "câu"), tile("Bạn trả lời", s.you, "câu"), tile("Bot tự lo", said ? Math.round(s.ai * 100 / said) + "%" : "Chưa có", "trên tổng số câu trả lời")),
    s.customer ? [card("Tin của khách theo ngày", chart(s.days, top, "Tin theo ngày"), el("div", { className: "chart-x" }, el("span", {}, s.days[0][0]), el("span", {}, s.days.at(-1)[0]))),
      card("Khách hay nhắn lúc mấy giờ", chart(s.hours.map((v, h) => [h + " giờ", v]), rush, "Tin theo giờ"), el("div", { className: "chart-x" }, el("span", {}, "0 giờ"), el("span", {}, "23 giờ")))] : el("p", { className: "none" }, "Chưa có khách nào nhắn trong khoảng này."),
    s.bots.length > 0 && card("Từng bot", el("div", { className: "scroll" }, el("table", {}, el("tr", {}, ["Bot", "Khách", "Tin khách", "Bot trả lời", "Bạn trả lời", "Đang cần bạn"].map(h => el("th", {}, h))),
      s.bots.map(b => el("tr", {}, [b.name, b.people, b.customer, b.ai, b.you, b.waiting].map(v => el("td", {}, String(v)))))))))];
}

function newBot() {
  const name = el("input", { required: true, placeholder: "Ví dụ: Lan, tư vấn viên" }), channel = options(KINDS, "zalo");
  const token = el("input", { type: "password", autocomplete: "off", required: true, placeholder: "Dán token vào đây" }), steps = el("div"), tokenRow = field("Token", token);
  let market = null;
  const go = el("button", { className: "go" }, "Tạo bot");
  (channel.onchange = () => {
    market = MARKET[channel.value] ? marketForm(channel.value) : null;
    const mine = channel.value === "zalome";
    tokenRow.hidden = !!market || mine;
    token.required = !market && !mine;
    steps.replaceChildren(mine ? zaloPanel() : market ? market.node : lkSteps(GUIDE[channel.value] || PAGE_GUIDE));
  })();
  const sheet = lkSheet([el("span", { className: "lk-ico" }, icon("bot", 18)), el("b", { className: "grow" }, "Tạo bot mới")], el("form", { className: "lk-form", onsubmit: async e => {
    e.preventDefault();
    const r = await busy(go, "Đang kiểm tra...", () => post("bot", { name: name.value, channel: channel.value, ...(market ? { fields: market.values() } : { token: token.value }) }));
    token.value = "";
    market?.clear();
    state.botOpen = r.id;
    toast("Đã tạo, bot đang tắt. Điền thông tin và hỏi thử trước khi bật.");
    show("customers");
  } }, el("div", { className: "grid" }, field("Tên bot", name), field("Kênh", channel)), steps, tokenRow, el("div", { className: "lk-foot" }, btn("Huỷ", () => sheet.close()), go)));
}

function botCard(b, lists) {
  const save = body => post("bot", { id: b.id, ...body });
  const input = (key, props) => el("input", { value: b[key], ...props }), area = (key, rows, placeholder) => el("textarea", { value: b[key], rows, placeholder });
  const f = { name: input("name"), prompt: area("prompt", 4, "Cách xưng hô, giọng điệu, điều nên và không nên nói"), facts: area("facts", 7, "Giá, giờ mở cửa, địa chỉ, phí giao hàng, câu hay gặp... Có thể dán nguyên bảng giá."),
    docs: input("docs"), role_id: options(lists.roles, b.role_id ?? ""), brain: options(lists.brains, b.brain), model: input("model", { placeholder: "Để trống là model đã chọn" }), max_day: input("max_day", { type: "number", min: 1, max: 5000 }), hours: input("hours", { placeholder: "08:00-22:00, để trống là cả ngày", pattern: "[0-2][0-9]:[0-5][0-9]-[0-2][0-9]:[0-5][0-9]" }) };
  const model = modelBox(f.model, () => f.brain.value, "Như ở trang Models");
  f.brain.addEventListener("change", () => { f.model.value = ""; model.load().catch(() => {}); });
  const store = el("button", { type: "button", className: "go", onclick: async () => {
    await busy(store, "Đang lưu...", () => save(Object.fromEntries(Object.entries(f).map(([k, i]) => [k, i.value]))));
    toast("Đã lưu, bot dùng ngay từ câu sau");
  } }, "Lưu");
  const open = check("Trả lời mọi lĩnh vực", b.open, on => save({ open: !!on }));
  const token = el("input", { type: "password", autocomplete: "off", placeholder: "Dán token mới", ariaLabel: "Token mới" }), relogin = MARKET[b.channel] && marketForm(b.channel);

  const talks = [], log = el("div", { className: "lk-try" }), ask = el("input", { placeholder: "Hỏi như một khách hàng", ariaLabel: "Câu hỏi thử" }), go = el("button", {}, "Hỏi thử");
  const line = (who, text) => { log.append(el("p", {}, el("b", {}, who + ": "), text)); };
  const test = el("form", { className: "row", onsubmit: async e => {
    e.preventDefault();
    const text = ask.value.trim();
    if (!text) return;
    ask.value = "";
    line("Khách", text);
    talks.push({ who: "customer", text });
    try {
      const r = await busy(go, "Đang nghĩ...", () => post("bot-try", { id: b.id, talks }));
      talks.push({ who: "ai", text: r.text });
      line("Bot", r.text);
      if (r.reason) log.append(el("p", { className: "lk-warn late" }, icon("hand", 15), "Bot sẽ gọi bạn: " + r.reason));
    } catch (err) { talks.pop(); throw err; }
  } }, ask, go);

  const empty = !b.open && !b.facts.trim() && !b.docs_count, [kind, text] = LIGHT[b.state] || LIGHT.off;
  const power = check("Bật", b.active, async on => {
    if (on && !confirm("Bật bot? Từ lúc này ai nhắn vào cũng được bot tự trả lời.")) { power.box.checked = false; return; }
    await save({ active: !!on });
    setTimeout(() => state.view === "customers" && show("customers"), 1500);
  });
  const body = el("div", { className: "lk-bot-body", hidden: state.botOpen !== b.id },
    el("p", { className: "dim" }, `7 ngày qua: bot trả lời ${b.ai} câu, bạn trả lời ${b.you} câu. ${b.docs_count} tài liệu.`),
    lkHead("Hỏi thử", "không gửi cho ai"), log, test,
    LOCAL && [lkHead("Cài đặt bot"), field("Tên bot", f.name), field("Cách trả lời", f.prompt), field("Thông tin bot được nói với khách", f.facts),
      field("Thư mục tài liệu (nằm trong thư mục làm việc của Tèo, khách hỏi gì bot cũng có thể nói ra)", f.docs),
      el("div", { className: "grid" }, field("Đóng vai trợ lý", f.role_id), field("Bộ não", f.brain), field("Model", model), field("Số câu tối đa mỗi ngày", f.max_day), field("Giờ bot trực (ngoài giờ thì chuyển cho bạn)", f.hours)),
      open, el("p", { className: "dim" }, "Tắt: bot chỉ nói theo thông tin và tài liệu ở trên. Bật: hỏi gì cũng trả lời, riêng chuyện của bạn vẫn theo thông tin ở trên."),
      el("div", { className: "lk-foot" }, store),
      lkHead("Token và xoá bot"),
      b.channel === "zalome" ? btn([icon("log-in"), "Đăng nhập Zalo"], () => zaloSheet(() => show("customers"))) : MARKET[b.channel] ? el("details", {}, el("summary", {}, "Đăng nhập lại shop"), relogin.node, el("div", { className: "row" }, btn("Lưu đăng nhập mới", async () => { await save({ fields: relogin.values() }); show("customers"); }, "go")))
        : el("div", { className: "row" }, token, btn("Thay token", async () => { if (token.value) { await save({ token: token.value }); show("customers"); } })),
      el("div", { className: "lk-acts" }, el("span", { className: "grow" }),
        btn([icon("trash-2"), "Xoá bot"], async () => { if (confirm(`Xoá bot ${b.name} cùng toàn bộ cuộc chat với khách của nó? Không khôi phục được.`)) { await save({ delete: true }); show("customers"); } }, "bad"))]);
  const head = el("button", { type: "button", className: "lk-bot-main", ariaExpanded: String(!body.hidden), title: "Mở hoặc thu gọn phần sửa bot", onclick: () => {
    body.hidden = !body.hidden;
    state.botOpen = body.hidden ? 0 : b.id;
    head.ariaExpanded = String(!body.hidden);
  } },
    el("span", { className: "lk-ico" }, icon(CHAN_ICON[b.channel] || "bot", 20)),
    el("span", { className: "grow" }, el("span", { className: "lk-name" }, b.name, el("span", { className: "tag" }, nameOf(KINDS, b.channel))),
      el("span", { className: "lk-stat" }, lkDot(kind), text + (b.account ? ` · ${b.account}` : ""))),
    el("span", { className: "lk-nums" }, `${b.people} khách`, b.waiting > 0 && lkPill("bad", b.waiting + " cần bạn")),
    icon("chevron-down", 18));
  return el("div", { className: "card lk-bot" },
    el("div", { className: "lk-bot-top" }, head, LOCAL && power),
    b.note && el("p", { className: "lk-warn late" }, icon("triangle-alert", 15), b.note),
    b.docs_bad.length > 0 && el("p", { className: "lk-warn late" }, icon("triangle-alert", 15), "Bot chưa đọc được: " + b.docs_bad.join(", ") + ". Chỉ đọc được file văn bản, Word .docx, Excel .xlsx và PDF có chữ."),
    empty && el("p", { className: "lk-warn late" }, icon("triangle-alert", 15), "Bot chưa có thông tin nào nên sẽ chuyển hầu hết câu hỏi cho bạn. Điền ô Thông tin trước."),
    body);
}

async function countWaiting() {
  const n = (await get("customers")).filter(c => c.waiting).length, badge = document.getElementById("waiting");
  badge.textContent = n;
  badge.hidden = !n;
}
setInterval(() => countWaiting().catch(() => {}), 15000);

VIEWS.customers = viewCustomers;
