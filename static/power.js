"use strict";
// Thẻ xin phép trong khung chat: Tèo đứng chờ tới khi bấm.
function askCard(a) {
  const answer = async (value, card) => { await post("approve", { id: a.id, answer: value }); card.remove(); };
  const card = el("div", { className: "card ask", role: "alertdialog", ariaLabel: a.title, data: { ask: a.id } }, el("b", {}, icon("hand", 18), " " + a.title), el("pre", {}, a.detail),
    a.warn && el("p", { className: "late" }, icon("triangle-alert"), " " + a.warn),
    LOCAL ? el("div", { className: "row" }, btn("Từ chối", () => answer("no", card)), btn("Cho phép", () => answer("yes", card), "go"),
      a.all && btn("Cho phép tới hết câu này", () => answer("all", card))) : el("p", { className: "dim" }, "Bấm trên máy tính."));
  return card;
}

const SWITCH_TEXT = {
  run: ["Chạy lệnh", "Tèo viết lệnh PowerShell, bạn đọc rồi bấm Cho phép từng lệnh.", "terminal"],
  browser: ["Trình duyệt", "Một cửa sổ trình duyệt riêng cho Tèo. Bạn tự đăng nhập trong đó, Tèo không thấy mật khẩu.", "globe"],
  computer: ["Điều khiển máy", "Tèo nhìn màn hình, bấm chuột, gõ phím. Ảnh màn hình được gửi tới bộ não AI đang dùng.", "monitor"],
};
const num = n => n.toLocaleString("vi-VN");

async function viewPower() {
  const tab = state.powerTab;
  if (tab === "usage") {
    const card = await usageCard();
    return state.view === "power" && state.powerTab === tab && main.replaceChildren(card);
  }
  if (!LOCAL) return main.replaceChildren(el("p", { className: "none" }, "Mục này chỉ dùng được khi ngồi trước máy tính."));
  const s = await get("power");
  const again = () => show("power");
  const page = { tools: toolsPage, browser: browserPage, term: termCard, api: tokenCard, update: updateCard }[tab]?.(s, again) || await backupCard();
  if (state.view === "power" && state.powerTab === tab) main.replaceChildren(page);
}

// ---------- Công cụ: quyền dùng máy có sẵn và plugin do bạn tạo ----------
const TOOL_FILTERS = [["all", "Tất cả", "layout-grid", () => true], ["on", "Đang bật", "circle-check", i => i.on], ["off", "Đang tắt", "circle", i => !i.on],
  ["mine", "Do bạn tạo", "user", i => i.plugin && !i.plugin.pack], ["shop", "Từ Store", "download", i => i.plugin?.pack], ["built", "Có sẵn", "package", i => !i.plugin]];
function toolsPage(s, again) {
  const items = [...["run", "computer"].map(key => ({ key, name: SWITCH_TEXT[key][0], about: SWITCH_TEXT[key][1], on: s.switches[key], perm: ["p-full", "Toàn quyền"], note: "Tèo hỏi bạn trước mỗi lần dùng" })),
    ...s.plugins.map(p => ({ key: "plugin:" + p.name, name: p.name, about: p.description, on: p.on, plugin: p, perm: p.pack ? ["p-full", "Có chạy mã"] : p.mode === "read" ? ["p-read", "Chỉ đọc"] : ["p-write", "Ghi tệp"],
      note: p.pack ? "Việc chỉ xem thì làm luôn, việc khác Tèo hỏi bạn" : p.mode === "read" ? "Tèo dùng không hỏi lại" : "Tèo hỏi bạn mỗi lần dùng" }))];
  const list = el("div"), title = el("h2"), side = el("nav", { className: "tl-side", ariaLabel: "Lọc công cụ" });
  const find = el("input", { type: "search", placeholder: "Tìm theo tên hoặc việc nó làm", ariaLabel: "Tìm công cụ", value: state.toolQ || "", oninput: () => { state.toolQ = find.value; draw(); } });
  const more = i => {
    const p = i.plugin;
    if (!p) return el("div", { className: "tl-more" }, el("p", {}, i.about), el("p", { className: "dim" }, "Mặc định tắt. Bật rồi thì Tèo vẫn phải hỏi bạn từng lần, và chỉ dùng được khi chat ngay trên máy này."));
    return el("div", { className: "tl-more" }, el("p", { className: "dim" }, (p.pack ? "Công cụ này do người khác viết và nằm trong một gói bạn cài từ Store. Việc khai là chỉ xem thì Tèo làm luôn, việc khác Tèo hỏi bạn trước." : p.mode === "read" ? "Khai là chỉ đọc hoặc tính toán. Tèo dùng không hỏi lại, kể cả trong việc nền." : "Có thay đổi dữ liệu. Tèo hỏi bạn mỗi lần dùng.")
      + " Plugin chạy với quyền của bạn trên máy, nên chỉ bật khi hiểu và tin mã của nó."),
    p.tools.length > 0 && el("ul", {}, p.tools.map(t => el("li", {}, el("b", {}, t.name), ": " + t.about.slice(0, 160)))), el("pre", {}, p.code),
    el("div", { className: "row" }, p.on ? btn("Tắt", () => post("plugin", { name: p.name, do: "off" }).then(again)) : btn("Tôi đã xem mã, bật", () => post("plugin", { name: p.name, do: "on", code: p.code }).then(again), "go"),
      p.pack ? el("span", { className: "dim" }, "Muốn xoá thì gỡ gói ở trang Store.") : btn("Xoá", async () => { if (confirm(`Xoá plugin ${p.name}?`)) { await post("plugin", { name: p.name, do: "delete" }); again(); } }, "bad")));
  };
  const row = i => {
    const box = el("input", { type: "checkbox", checked: i.on, ariaLabel: "Bật hoặc tắt " + i.name });
    box.onchange = async () => {
      if (i.plugin && box.checked) {  // plugin chỉ bật sau khi người dùng đã xem mã
        state.toolOpen = i.key;
        toast("Xem mã bên dưới rồi bấm Tôi đã xem mã, bật");
        return draw();
      }
      try { await post(...(i.plugin ? ["plugin", { name: i.plugin.name, do: "off" }] : ["power", { key: i.key, on: box.checked }])); } finally { again(); }
    };
    const open = state.toolOpen === i.key;
    return el("div", { className: "tl-item" + (i.on ? "" : " off") }, el("div", { className: "tl-row" },
      el("button", { type: "button", className: "tl-main", ariaExpanded: String(open), onclick: () => { state.toolOpen = open ? null : i.key; draw(); } }, el("span", { className: "tl-nm" }, i.name), el("span", { className: "tl-ds" }, i.about),
        el("span", { className: "tl-meta" }, el("span", { className: i.perm[0] }, el("i", { className: "dot" }), i.perm[1]), i.plugin && sysPill(i.plugin.pack ? "Từ Store" : "Của bạn", "mine"), i.note)),
      el("label", { className: "check" }, box)), open && more(i));
  };
  const add = setCard("Thêm công cụ", "Công cụ riêng là một plugin viết bằng Python. Bạn không cần biết lập trình: nói với Tèo trong chat việc bạn muốn, ví dụ \"tạo plugin tính tiền thuê nhà\". Plugin mới luôn tắt, bạn xem mã ở đây rồi mới bật.",
    el("div", { className: "row" }, btn([icon("message-circle"), " Nhờ Tèo tạo trong chat"], () => { state.draft = "Tạo plugin "; goPage("chat"); }, "go"), btn("Đóng", () => { state.toolAdd = false; draw(); })));
  function draw() {
    const filter = TOOL_FILTERS.find(f => f[0] === state.toolFilter) || TOOL_FILTERS[0], q = (state.toolQ || "").toLowerCase();
    const shown = items.filter(i => filter[3](i) && (i.name + " " + i.about).toLowerCase().includes(q));
    side.replaceChildren(...TOOL_FILTERS.flatMap(f => [f[0] === "mine" && el("div", { className: "tl-sec" }, "Nguồn"),
      el("button", { type: "button", className: f === filter ? "on" : "", ariaCurrent: f === filter ? "true" : null, onclick: () => { state.toolFilter = f[0]; draw(); } }, icon(f[2], 18), el("span", {}, f[1]), el("span", { className: "tl-n" }, String(items.filter(f[3]).length)))]).filter(Boolean));
    title.replaceChildren(filter[1], el("small", {}, String(shown.length)));
    add.hidden = !state.toolAdd;
    list.replaceChildren(shown.length ? el("div", { className: "lines" }, shown.map(row))
      : el("p", { className: "none" }, q ? `Không có công cụ nào khớp "${state.toolQ}".` : filter[0] === "mine" ? "Bạn chưa tạo công cụ nào. Bấm Thêm công cụ để nhờ Tèo viết." : "Không có công cụ nào ở đây."));
  }
  draw();
  return el("div", { className: "tl-desk" }, side, el("div", { className: "tl-body" },
    el("div", { className: "bar-h row" }, title, btn([icon("plus"), " Thêm công cụ"], () => { state.toolAdd = !state.toolAdd; draw(); }, "go")),
    el("label", { className: "tl-search" }, icon("search", 18), find), add, list, hooksCard(s, again)));
}

// ---------- Trình duyệt: Tèo dùng một cửa sổ riêng trên máy; trang này hiện ảnh chụp liên tục của nó và chuyển lại thao tác của bạn ----------
function browserPage(s, again) {
  const on = s.switches.browser, live = on && s.browser;
  const turn = async value => { try { await post("power", { key: "browser", on: value }); } finally { again(); } };
  const box = el("input", { type: "checkbox", checked: on, onchange: () => turn(box.checked) });
  const openWindow = btn([icon("external-link"), live ? " Đưa cửa sổ lên" : " Mở cửa sổ trình duyệt"], async e => { await busy(e.currentTarget, "Đang mở...", () => post("browser")); again(); }, live ? "" : "go");
  return el("div", { className: "brw" }, el("div", { className: "brw-bar" }, el("span", { className: "state" + (live ? " ok" : "") }, el("i", { className: "dot" }), !on ? "Đang tắt" : live ? "Cửa sổ đang mở" : "Đã bật, chưa mở cửa sổ"),
    el("span", { className: "grow" }), el("label", { className: "check" }, "Cho Tèo dùng trình duyệt", box)),
  live ? browserLive(again) : el("div", { className: "brw-mid" }, el("span", { className: "big" }, icon("globe", 34)),
    el("b", {}, !on ? "Trình duyệt đang tắt" : live ? "Cửa sổ trình duyệt của Tèo đang mở" : "Chưa mở cửa sổ nào"),
    el("p", {}, !on ? SWITCH_TEXT.browser[1] : live ? "Cửa sổ nằm trên màn hình máy tính này. Bạn tự đăng nhập các trang trong đó, rồi nhờ Tèo mở trang, đọc, bấm và gõ trong chat."
      : "Mở cửa sổ để tự đăng nhập các trang bạn muốn Tèo dùng. Tèo không thấy mật khẩu của bạn."),
    on ? openWindow : btn("Bật trình duyệt", () => turn(true), "go"),
    el("p", { className: "dim" }, "Tèo hỏi bạn trước khi mở trang lạ, đọc trang đang mở, bấm hay gõ. Chỉ dùng được khi chat ngay trên máy này.")));
}

function browserLive(again) {
  const pic = el("img", { className: "brw-pic", tabIndex: 0, alt: "Trang web đang mở. Bấm vào rồi gõ phím như bình thường.", draggable: false });
  const url = el("input", { placeholder: "Gõ địa chỉ hoặc chữ cần tìm rồi Enter", ariaLabel: "Địa chỉ", spellcheck: false, autocomplete: "off" }), strip = el("div", { className: "row brw-tabs" }), note = el("p", { className: "dim" });
  let line = Promise.resolve(), front = "", seen = "";
  // Xếp hàng để phím và cú bấm tới trang đúng thứ tự.
  const act = body => (line = line.then(() => post("browser-act", body)).catch(e => toast(e.message)));
  const tabs = async () => {
    const list = await get("browser-tabs");
    if (!list.length) return again();
    front = list[0].id;
    if (document.activeElement !== url) url.value = list[0].url === "about:blank" ? "" : list[0].url;
    const now = JSON.stringify(list);
    if (now === seen) return;
    seen = now;
    // Chrome xếp tab vừa dùng lên đầu, nên sắp theo mã để các nút không nhảy chỗ.
    strip.replaceChildren(...[...list].sort((a, b) => a.id < b.id ? -1 : 1).map(t => el("span", { className: "brw-tab" + (t.id === front ? " on" : "") }, btn(t.title.slice(0, 28), () => act({ do: "tab", id: t.id }), "", t.title), btn(icon("x", 13), () => act({ do: "close", id: t.id }), "", "Đóng tab"))),
      btn(icon("plus", 15), () => act({ do: "new" }), "", "Tab mới"));
  };
  const loop = async () => {
    if (!pic.isConnected) return;
    if (!document.hidden) try {
      await tabs();
      if (!pic.isConnected) return;
      const next = new Image();
      next.src = "/api/browser-view?t=" + Date.now();
      await next.decode();
      pic.src = next.src.replace(/^.*(?=\/api)/, "");
      note.textContent = "";
    } catch { note.textContent = "Chưa chụp được trang, đang thử lại..."; }
    setTimeout(loop, 900);
  };
  const spot = e => { const r = pic.getBoundingClientRect(); return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height }; };
  pic.onclick = e => { pic.focus(); act({ do: "click", ...spot(e) }); };
  let by = 0, timer;
  pic.addEventListener("wheel", e => { e.preventDefault(); by += e.deltaY; const at = spot(e); clearTimeout(timer); timer = setTimeout(() => { act({ do: "scroll", by, ...at }); by = 0; }, 80); }, { passive: false });
  pic.onkeydown = e => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === "Tab" && e.shiftKey) return;  // lối thoát cho người chỉ dùng bàn phím
    if (e.key.length === 1) act({ do: "text", text: e.key });
    else if (/^(Enter|Backspace|Tab|Escape|Delete|Home|End|Page(Up|Down)|Arrow\w+)$/.test(e.key)) act({ do: "key", key: e.key });
    else return;
    e.preventDefault();
  };
  pic.addEventListener("paste", e => { e.preventDefault(); act({ do: "text", text: e.clipboardData.getData("text/plain") }); });
  setTimeout(loop);
  const go = (pic_, what, title) => btn(icon(pic_, 16), () => act({ do: what }), "", title);
  return el("div", { className: "brw-live" }, strip, el("form", { className: "row brw-url", onsubmit: e => { e.preventDefault(); if (url.value.trim()) act({ do: "open", url: url.value }); url.blur(); } },
    go("arrow-left", "back", "Quay lại"), go("arrow-right", "forward", "Đi tới"), go("refresh-cw", "reload", "Tải lại"), url), note, el("div", { className: "brw-view" }, pic));
}

// ---------- Mức dùng ----------
async function usageCard() {
  const page = pageBox("");
  const draw = async days => {
    const u = await get("usage?days=" + days);
    const pick = options([[1, "Hôm nay"], [7, "7 ngày"], [30, "30 ngày"], [90, "3 tháng"], [365, "1 năm"]], days);
    pick.ariaLabel = "Khoảng thời gian";
    pick.onchange = () => draw(pick.value);
    const sum = u.now.tin + u.now.tout, old = u.before.tin + u.before.tout, top = Math.max(1, ...u.days.map(d => d[1]));
    const tile = (label, value, note) => el("div", { className: "tile" }, el("small", {}, label), el("b", {}, value), el("div", { className: "dim" }, note));
    const table = (title, list) => setCard(title, "", el("div", { className: "scroll" }, el("table", {}, el("tr", {}, el("th", {}, title), el("th", {}, "Lần gọi"), el("th", {}, "Gửi đi"), el("th", {}, "Nhận về")),
      list.map(r => el("tr", {}, el("td", {}, r.name), ...[r.n, r.tin, r.tout].map(v => el("td", {}, num(v))))))));
    page.replaceChildren(el("div", { className: "bar-h row" }, el("h2", {}, "Lượng dùng AI"), pick),
      el("div", { className: "tiles" }, tile("Tổng token", num(sum), `Gửi đi ${num(u.now.tin)}, nhận về ${num(u.now.tout)}`), tile("Số lần gọi", num(u.now.n), "Mỗi câu hỏi hoặc việc nền là một lần"),
        tile("So với kỳ trước", old ? `${sum >= old ? "+" : "-"}${num(Math.round(Math.abs(sum - old) / old * 100))}%` : "Chưa có", old ? `Kỳ trước ${num(old)} token` : "Kỳ trước chưa dùng")),
      setCard("Token theo ngày", "", sum ? [el("div", { className: "chart", role: "img", ariaLabel: "Token theo ngày" }, u.days.map(([d, v]) => el("i", { title: `${d}: ${num(v)} token`, style: `height:${v / top * 100}%` }))),
        el("div", { className: "chart-x" }, el("span", {}, u.days[0][0]), el("span", {}, u.days.at(-1)[0]))] : el("p", { className: "none" }, "Chưa dùng token nào trong khoảng này.")),
      ...(sum ? [table("Dùng cho việc", u.source), table("Bộ não và model", u.model)] : []),
      el("p", { className: "dim" }, "Token là đơn vị chữ AI đọc và viết. Đếm từ lúc có bản này, không tính câu bị dừng giữa chừng. Đây không phải số lượt còn lại trong gói."));
  };
  await draw(7);
  return page;
}

// ---------- Terminal ----------
function termCard() {
  const page = el("div", { style: "height:100%;display:flex;flex-direction:column;gap:10px" }), open = state.terms ||= [1];
  const draw = () => {
    const now = state.term = open.includes(state.term) ? state.term : open[0];
    page.replaceChildren(el("div", { className: "row" }, open.map(n => btn("Cửa sổ " + n, () => { state.term = n; draw(); }, "br-chip" + (n === now ? " on" : ""))),
      open.length < 6 && btn(icon("plus"), () => { state.term = [1, 2, 3, 4, 5, 6].find(n => !open.includes(n)); open.push(state.term); draw(); }, "", "Mở thêm cửa sổ lệnh"),
      open.length > 1 && btn([icon("x"), " Đóng cửa sổ " + now], async () => {
        if (!confirm("Đóng cửa sổ này? Lệnh đang chạy trong đó sẽ dừng.")) return;
        await post("term", { do: "close", id: now });
        open.splice(open.indexOf(now), 1);
        draw();
      })), termBox(now));
  };
  draw();
  return page;
}
function termBox(id) {
  let at = 0, timer;
  const out = el("pre", { className: "term", tabIndex: 0, ariaLabel: "Kết quả lệnh" });
  const line = el("input", { placeholder: "Gõ lệnh PowerShell rồi Enter", spellcheck: false, autocomplete: "off", ariaLabel: "Lệnh" });
  const status = el("span", { className: "state" }, el("i", { className: "dot" }), el("b", {}, "Chưa chạy"));
  const past = [];
  const poll = async () => {
    clearTimeout(timer);
    if (!out.isConnected) return;
    const r = await get(`term?id=${id}&at=${at}`);
    at = r.at;
    status.classList.toggle("ok", r.alive);
    status.lastChild.textContent = r.alive ? "Đang chạy" : "Chưa chạy";
    if (r.text) { out.textContent = (out.textContent + r.text).slice(-200000); out.scrollTop = out.scrollHeight; }
    timer = setTimeout(poll, r.alive ? 700 : 4000);
  };
  setTimeout(poll);  // chờ khung được gắn vào trang rồi mới hỏi
  line.onkeydown = e => { if (e.key === "ArrowUp" && past.length) { e.preventDefault(); line.value = past.pop(); } };
  return el("div", { className: "tm" }, el("div", { className: "tm-bar" }, icon("terminal"), status, el("span", { className: "grow dim" }, "PowerShell trên máy này, dành cho bạn tự gõ"),
    btn("Xoá", () => { out.textContent = ""; }, "", "Xoá chữ trên màn hình"), btn("Dừng", () => post("term", { do: "stop", id }).then(poll), "bad", "Tắt cửa sổ lệnh đang chạy")), out,
  el("form", { className: "tm-in", onsubmit: async e => {
    e.preventDefault();
    if (!line.value.trim()) return;
    past.push(line.value);
    await post("term", { do: "send", id, line: line.value });
    line.value = "";
    poll();
  } }, el("span", { className: "tm-ps" }, ">"), line, el("button", { className: "go" }, "Chạy")),
  el("div", { className: "tm-tip" }, "Mẹo: gõ teo \"câu hỏi\" để hỏi Tèo từ dòng lệnh. Mũi tên lên để lấy lại lệnh vừa gõ."));
}

// ---------- Webhook và Token API ----------
function tokenCard(s, again) {
  const hook = state.apiKind !== "api", kind = hook ? "hook" : "api", mine = s.tokens.filter(t => t.kind === kind);
  const name = el("input", { placeholder: hook ? "Ví dụ: Đơn hàng mới" : "Ví dụ: laptop của bạn", required: true }), prompt = el("textarea", { placeholder: "Ví dụ: Tóm tắt đơn hàng này thành 2 câu", required: hook });
  const made = el("div");
  const base = s.remote_host ? "https://" + s.remote_host : location.origin;
  const form = el("form", { className: "card set", hidden: true, onsubmit: async e => {
    e.preventDefault();
    const { token } = await post("token", { kind, name: name.value, prompt: hook ? prompt.value : "" });
    form.hidden = true;
    made.replaceChildren(setCard("Chép lại ngay, mã chỉ hiện một lần", "Đóng khung này là không xem lại được.",
      el("pre", {}, hook ? `POST ${base}/hook/${token}` : `POST ${base}/v1/ask\nAuthorization: Bearer ${token}\n\n{"text": "câu hỏi"}`), btn("Tôi đã chép", again, "go")));
  } }, el("div", { className: "set-h" }, el("b", {}, hook ? "Webhook mới" : "Token mới")), field("Tên", name), hook && field("Tèo làm gì khi có tin gửi tới", prompt),
    el("div", { className: "row", style: "margin-top:12px" }, el("button", { className: "go" }, hook ? "Tạo webhook" : "Tạo token"), btn("Huỷ", () => { form.hidden = true; })));
  const used = s.tokens.filter(t => t.used).length;
  return pageBox("", el("div", { className: "stats" }, statBox("Webhook", s.tokens.filter(t => t.kind === "hook").length), statBox("Token API", s.tokens.filter(t => t.kind === "api").length),
    statBox("Đã được gọi", used), statBox("Chưa dùng lần nào", s.tokens.length - used)),
  el("div", { className: "bar-h row" }, el("h2", {}, hook ? "Webhook" : "Token API", el("small", {}, String(mine.length))),
    btn([icon("plus"), hook ? " Thêm webhook" : " Tạo token"], () => { form.hidden = !form.hidden; if (!form.hidden) name.focus(); }, "go")),
  el("p", { className: "dim" }, (hook ? "Mỗi webhook là một đường link bí mật. Chương trình khác gửi tin vào link này là Tèo làm ngay việc bạn dặn, ở chế độ chỉ đọc rồi báo cáo." : "Token để chương trình khác hỏi Tèo và nhận câu trả lời. Ai có token thì hỏi được cả trí nhớ và ghi chú của bạn, nên giữ kỹ.")
    + " Địa chỉ chỉ mở được trên máy này" + (s.remote_host ? " và trong mạng Tailscale của bạn" : "") + ", các trang web trên internet chưa gọi tới được."),
  form, made,
  lineList(mine.map(t => el("div", { className: "line" }, el("span", { className: "state" + (t.used ? " ok" : "") }, el("i", { className: "dot" })),
    el("div", { className: "grow" }, el("b", {}, t.name), t.prompt && el("div", { className: "dim" }, t.prompt), el("div", { className: "meta" }, t.used ? "Dùng lần cuối " + t.used.replace("T", " ") : "Chưa dùng lần nào")),
    btn(hook ? "Xoá" : "Thu hồi", async () => { if (confirm("Xoá mã này? Chương trình đang dùng nó sẽ không gọi được nữa.")) { await post("token", { delete: t.id }); again(); } }, "bad"))),
  hook ? "Chưa có webhook nào." : "Chưa có token nào."));
}

// ---------- Sao lưu ----------
async function backupCard() {
  const list = await get("backups");
  return pageBox("", el("div", { className: "bar-h" }, el("h2", {}, "Bản sao lưu", el("small", {}, String(list.length))),
    el("p", { className: "dim" }, "Đưa toàn bộ chat, ghi chú, phim, cài đặt về đúng lúc sao lưu. File trong thư mục làm việc không đổi. Dữ liệu hiện tại được cất lại trước nên đổi ý vẫn quay về được.")),
  lineList(list.map(b => el("div", { className: "line" }, el("span", { className: "line-ic" }, icon("history", 18)),
    el("div", { className: "grow" }, el("b", {}, b.at), el("div", { className: "meta" }, `${b.name} · ${num(Math.round(b.size / 1024))} KB`)),
    btn([icon("undo-2"), " Quay về bản này"], async () => {
      if (!confirm(`Đưa Tèo về lúc ${b.at}? Mọi thứ ghi sau lúc đó sẽ biến khỏi app. Mật khẩu và API key cũng theo bản cũ, điện thoại phải đăng nhập lại, mã webhook phải tạo lại.`)) return;
      await post("restore", { name: b.name });
      location.reload();
    }))), "Chưa có bản sao lưu nào."));
}
// ---------- Cập nhật ----------
function updateCard() {
  const file = el("input", { type: "file", accept: ".zip", ariaLabel: "File ZIP của Tèo OS" });
  const go = btn([icon("download"), " Cập nhật"], () => busy(go, "Đang cập nhật...", async () => {
    if (!file.files[0]) return toast("Chọn file ZIP trước");
    if (!confirm("Chỉ cài file ZIP bạn tự tải từ repo Tèo OS, vì mã trong đó chạy với quyền của bạn trên máy này. Tiếp tục?")) return;
    const res = await fetch("/api/update-zip", { method: "POST", headers: { "X-Teo": "1" }, body: file.files[0] }), r = await res.json();
    if (!res.ok) return toast(r.error);
    await updated(r);
  }));
  const news = el("div", { role: "status" });
  const look = btn([icon("refresh-cw"), " Kiểm tra bản mới"], () => busy(look, "Đang hỏi GitHub...", async () => {
    const r = await post("update-check");
    if (!r.ready) return news.replaceChildren(el("p", { className: "dim" }, `Bạn đang dùng bản mới nhất (bản ${r.mine}).`));
    const get = btn([icon("download"), ` Cập nhật lên bản ${r.new}`], () => confirm("Tải bản mới từ GitHub rồi khởi động lại Tèo? Câu đang trả lời sẽ dừng.") && busy(get, "Đang tải và cập nhật...", async () => updated(await post("update-web"))), "go");
    news.replaceChildren(el("p", {}, el("b", {}, `Có bản ${r.new}`), ` (bạn đang dùng bản ${r.mine})`), el("p", {}, r.news), get);
  }), "go");
  const again = btn([icon("refresh-cw"), " Khởi động lại Tèo"], () => confirm("Khởi động lại Tèo? Câu đang trả lời và việc nền đang chạy sẽ dừng.") && busy(again, "Đang khởi động lại...", restartTeo));
  return pageBox("slim", setCard("Bản mới", "Tèo chỉ hỏi GitHub khi bạn bấm. Dữ liệu trong thư mục data không bị đụng tới, bản mã cũ được cất ở data\\backup-code.", look, news),
  setCard("Cập nhật từ file ZIP", "Chat, ghi chú, phim, key và mọi thứ trong thư mục data không bị đụng tới. Bản mã cũ được cất ở data\\backup-code.",
    el("ol", {}, el("li", {}, "Mở repo Tèo OS trên GitHub, bấm Code rồi Download ZIP."), el("li", {}, "Chọn file ZIP vừa tải ở đây rồi bấm Cập nhật.")), el("div", { className: "row" }, file, go)),
  setCard("Khởi động lại", "Dùng khi Tèo chạy lạ hoặc vừa đổi mã.", again));
}
async function updated(r) {
  if (!r.changed) return toast("Bạn đang dùng đúng bản này rồi.");
  if (r.libs) return toast("Đã chép bản mới. Bản này cần thêm thư viện: đóng Tèo rồi chạy lại CAI-DAT.cmd.");
  toast(`Đã thay ${r.changed} file, đang khởi động lại...`);
  await restartTeo();
}
async function restartTeo() {
  await post("restart");
  await new Promise(r => setTimeout(r, 3000));
  for (let i = 0; i < 40; i++) {
    if (await fetch("/api/health").then(r => r.ok, () => false)) return location.reload();
    await new Promise(r => setTimeout(r, 700));
  }
  toast("Tèo chưa mở lại được. Bấm biểu tượng Tèo OS ngoài desktop.");
}
VIEWS.power = viewPower;
