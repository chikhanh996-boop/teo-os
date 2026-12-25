"use strict";
// Đọc thành tiếng, gọi thoại, ảnh mẫu của phim và phần cài đặt giọng nói, vẽ ảnh.

// Một thẻ audio dùng chung: iPhone chỉ cho phát tiếng ở thẻ đã được bấm mở trước đó.
const player = new Audio();
let reading = 0; // đổi số là mọi lượt đọc cũ tự dừng

function wav(samples, rate) {
  const v = new DataView(new ArrayBuffer(44 + samples.length * 2)), str = (at, s) => [...s].forEach((c, i) => v.setUint8(at + i, c.charCodeAt(0)));
  str(0, "RIFF"); v.setUint32(4, 36 + samples.length * 2, true); str(8, "WAVEfmt ");
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, rate, true);
  v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); str(36, "data"); v.setUint32(40, samples.length * 2, true);
  samples.forEach((s, i) => v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, s)) * 32767, true));
  return new Blob([v], { type: "audio/wav" });
}
function unlockSound() {
  player.src = URL.createObjectURL(wav(new Float32Array(800), 16000));
  player.play().catch(() => {});
}
function hush() {
  reading++;
  player.pause();
  window.speechSynthesis?.cancel();
  player.dispatchEvent(new Event("hush"));
}
// Cắt theo câu để nghe được đoạn đầu ngay, không phải đợi đọc xong cả bài.
function pieces(text) {
  const out = [];
  for (const s of text.replace(/```[\s\S]*?(```|$)/g, " ").replace(/!\[[^\]]*\]\([^\n]*?\)/g, " ").split(/(?<=[.!?…:])\s+|\n+/)) {
    if (!/[\p{L}\p{N}]/u.test(s)) continue;
    if (out.length && out.at(-1).length + s.length < (out.length > 1 ? 300 : 60)) out[out.length - 1] += " \n" + s; else out.push(s);
  }
  return out;
}
async function speech(text) {
  const r = await fetch("/api/speak", { method: "POST", headers: { "X-Teo": "1" }, body: JSON.stringify({ text }) });
  if (!r.ok) throw new Error((await r.json()).error);
  return URL.createObjectURL(await r.blob());
}
function browserSay(text) {
  return new Promise(done => {
    if (!window.speechSynthesis) return done();
    const u = new SpeechSynthesisUtterance(text.replace(/[*_`#|>]/g, " "));
    u.lang = "vi-VN";
    u.voice = speechSynthesis.getVoices().find(v => v.lang.startsWith("vi")) || null;
    u.onend = u.onerror = done;
    speechSynthesis.speak(u);
  });
}
function play(url) {
  return new Promise((done, fail) => {
    player.addEventListener("hush", done, { once: true });
    player.onended = done;
    player.onerror = () => done();
    player.src = url;
    player.play().catch(e => e.name === "AbortError" ? done() : fail(new Error("Trình duyệt chặn phát tiếng, bấm vào trang rồi thử lại")));
  });
}
async function readAloud(text, engine) {
  hush();
  const mine = reading, list = pieces(text);
  let next = null;
  for (let i = 0; i < list.length && mine === reading; i++) {
    if (engine === "browser") { await browserSay(list[i]); continue; }
    const now = next || speech(list[i]);
    next = i + 1 < list.length ? speech(list[i + 1]) : null;
    next?.catch(() => {}); // lỗi sẽ hiện ở lượt sau
    const url = await now;
    if (mine === reading) await play(url);
    URL.revokeObjectURL(url);
  }
}
function readButton(text) {
  const face = on => { b.replaceChildren(icon(on ? "circle-stop" : "volume-2", 14)); b.title = b.ariaLabel = on ? "Dừng đọc" : "Đọc thành tiếng"; };
  const b = btn("", async () => {
    if (b.dataset.on) return hush();
    unlockSound();
    b.dataset.on = "1";
    face(true);
    try { await readAloud(text(), (await get("voice")).engine); } finally { delete b.dataset.on; face(false); }
  }, "tc-read");
  face(false);
  return b;
}

// ---------- Gọi thoại ----------
const plainWords = s => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
// Chỉ tính là lệnh khi cả câu chỉ có mấy chữ này: "thôi, đủ rồi" thì dừng, "dừng ở cảnh 3 nhé" thì vẫn gửi cho Tèo.
const only = (core, extra) => new RegExp(`^(${core})( (${core}|${extra}))*$`);
const STOP = only("thoi|dung lai|dung|du roi|im di|im lang", "nhe|nha|di|teo|roi|em|ban|a");
const WAIT = only("khoan|doi|cho|tu tu|de (minh|toi|anh|chi|em) nghi", "chut|ti|xiu|mot chut|da|nhe|nha|teo|em|ban|xem|minh|a");

// Nghe micro liên tục, tự cắt từng câu theo độ to. send(chữ) trả về câu trả lời, stop() dừng câu đang nghĩ.
async function startCall({ bar, alive, send, stop }) {
  if (state.call) return;
  unlockSound();
  const { engine } = await get("voice");
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
  } catch {
    return toast("Chưa dùng được micro. Cho phép micro ở biểu tượng cạnh thanh địa chỉ rồi bấm lại.");
  }
  if (!alive()) return stream.getTracks().forEach(t => t.stop());
  post("warm").catch(() => {});
  const ctx = new AudioContext({ sampleRate: 16000 }), source = ctx.createMediaStreamSource(stream);
  // shortcut: ScriptProcessor đã cũ nhưng trình duyệt nào cũng chạy; đổi sang AudioWorklet khi có trình duyệt bỏ nó.
  const tap = ctx.createScriptProcessor(1024, 1, 1), TICK = 1024 / 16000;
  const call = state.call = { mode: "listen", muted: false, since: Date.now(), last: Date.now(), turn: 0 };
  let ring = [], voice = null, loud = 0, quiet = 0, floor = 0.005;

  const dot = el("i", { className: "tc-dot" }), what = el("b", { className: "grow", role: "status" }), clockNode = el("span", { className: "tc-clock" });
  const mute = btn("Tắt mic", () => { call.muted = !call.muted; voice = null; mute.textContent = call.muted ? "Bật mic" : "Tắt mic"; draw(); });
  bar.replaceChildren(dot, what, clockNode, mute, btn("Cúp máy", () => hangUp(), "bad"));
  bar.hidden = false;
  const draw = () => {
    const [kind, text] = call.muted ? ["muted", "Mic đang tắt"] : { listen: ["listen", "Đang nghe, bạn nói đi"], hear: ["work", "Đang nghe lại câu vừa rồi..."], think: ["work", "Tèo đang nghĩ..."], speak: ["speak", "Tèo đang nói, nói chen vào được"], wait: ["work", "Tèo đợi, bạn cứ từ từ"] }[call.mode];
    dot.className = "tc-dot " + kind;
    what.textContent = text;
  };
  const mode = m => { call.mode = m; draw(); };

  function hangUp(why) {
    if (state.call !== call) return;
    state.call = null;
    call.turn++;
    clearInterval(timer);
    document.removeEventListener("keydown", onEsc);
    hush();
    stop();
    tap.disconnect();
    source.disconnect();
    stream.getTracks().forEach(t => t.stop());
    ctx.close();
    bar.hidden = true;
    if (why) toast(why);
  }
  const onEsc = e => { if (e.key === "Escape") hangUp(); };
  document.addEventListener("keydown", onEsc);
  stream.getTracks()[0].onended = () => hangUp("Micro bị ngắt nên cuộc gọi đã dừng.");
  const timer = setInterval(() => {
    if (!alive()) return hangUp();
    const s = Math.floor((Date.now() - call.since) / 1000);
    clockNode.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
    if (Date.now() - call.last > 300000) hangUp("5 phút không ai nói gì nên Tèo cúp máy.");
  }, 500);

  async function heard(samples) {
    const before = call.mode, turn = call.turn;
    if (before !== "think") mode("hear");
    let text = "";
    try {
      const r = await fetch("/api/hear", { method: "POST", headers: { "X-Teo": "1" }, body: wav(samples, 16000) }), data = await r.json();
      if (!r.ok) throw new Error(data.error);
      text = data.text;
    } catch (e) { toast("Chưa nghe được: " + e.message); }
    if (state.call !== call || turn !== call.turn) return;
    if (!/[\p{L}\p{N}]/u.test(text)) { // chỉ là tiếng động: đang nói dở thì nói tiếp
      if (before === "speak" && player.paused && player.src && !player.ended) { mode("speak"); player.play().catch(() => {}); } else if (before !== "think") mode(before === "speak" ? "listen" : before);
      return;
    }
    call.last = Date.now();
    const mine = ++call.turn, words = plainWords(text);
    hush();
    stop();
    if (STOP.test(words)) return mode("listen");
    if (WAIT.test(words)) return mode("wait");
    mode("think");
    const answer = await send(text);
    if (state.call !== call || mine !== call.turn) return;
    call.last = Date.now();
    if (answer) {
      mode("speak");
      try { await readAloud(answer, engine); } catch (e) { toast("Chưa đọc được: " + e.message); }
    }
    if (state.call === call && mine === call.turn) { call.last = Date.now(); mode("listen"); }
  }

  tap.onaudioprocess = e => {
    if (state.call !== call || call.muted || call.mode === "hear") return;
    const s = e.inputBuffer.getChannelData(0).slice(), level = Math.sqrt(s.reduce((t, x) => t + x * x, 0) / s.length);
    const speaking = call.mode === "speak", line = Math.max(0.012, floor * 3) * (speaking ? 2 : 1);
    if (!voice) {
      floor += (Math.min(level, 0.03) - floor) * 0.03;
      ring = [...ring, s].slice(-12); // giữ lại 0,75 giây trước đó để không mất chữ đầu câu
      loud = level > line ? loud + 1 : Math.max(0, loud - 1);
      if (loud * TICK < (speaking ? 0.4 : 0.18)) return;
      voice = ring;
      ring = [];
      loud = quiet = 0;
      if (speaking) player.pause();
      return;
    }
    voice.push(s);
    quiet = level > line ? 0 : quiet + 1;
    if (quiet * TICK < 0.9 && voice.length * TICK < 60) return;
    const all = new Float32Array(voice.length * 1024);
    voice.forEach((part, i) => all.set(part, i * 1024));
    voice = null;
    heard(all);
  };
  source.connect(tap);
  tap.connect(ctx.destination);
  ctx.resume();
  draw();
}

// ---------- Ảnh ----------
const mediaUrl = path => "/api/media?path=" + encodeURIComponent(path);
const thumb = path => el("a", { href: mediaUrl(path), target: "_blank" }, el("img", { src: mediaUrl(path), alt: path, className: "thumb", loading: "lazy" }));

function sampleCard(project) {
  const shown = el("div", { className: "row" });
  const pick = el("input", { type: "file", multiple: true, hidden: true, accept: "image/png,image/jpeg,image/webp" });
  const draw = async () => shown.replaceChildren(...(await get("samples/" + project.id)).map(p => thumb(p)));
  pick.onchange = async () => {
    for (const f of pick.files) await uploadFile(f, "&film=" + project.id);
    draw();
  };
  draw();
  return el("div", { style: "margin:12px 0" }, el("div", { className: "row" }, btn([icon("plus"), " Ảnh mẫu nhân vật"], () => pick.click()), pick,
    el("span", { className: "dim grow" }, "Tèo gửi kèm tối đa 8 ảnh này khi vẽ mọi cảnh để giữ đúng mặt và trang phục. Muốn bỏ ảnh nào thì xoá file trong thư mục làm việc.")), shown);
}

function shotImage(s, prompt, status) {
  const shown = el("div", { style: "margin-top:8px" }, s.image ? thumb(s.image) : null);
  const b = btn([icon("palette"), " Vẽ ảnh"], () => busy(b, "Đang vẽ, chờ một chút...", async () => {
    await put("shots/" + s.id, { image_prompt: prompt.value });
    const r = await post("shot-image/" + s.id);
    shown.replaceChildren(thumb(r.image));
    if (status.value === "todo") status.value = "image";
    toast(r.refs ? `Đã vẽ, có dùng ${r.refs} ảnh mẫu` : "Đã vẽ. Thêm ảnh mẫu nhân vật trong Hồ sơ phim để giữ đúng mặt.");
  }), "", "Vẽ bằng OpenAI hoặc Gemini, tính tiền theo key của bạn");
  return [b, shown];
}

// ---------- Cài đặt ----------
// Một dòng cài đặt kiểu Javis: tên và lời giải thích bên trái, ô chỉnh bên phải.
const voiceRow = (label, sub, ...ctl) => el("div", { className: "set-row vc-row" }, el("div", {}, el("b", {}, label), sub && el("div", { className: "dim" }, sub)), el("div", { className: "vc-ctl" }, ctl));
async function voiceCard() {
  const v = await get("voice"), save = body => post("voice", body).then(() => toast("Đã lưu"));
  const redraw = () => show("voice");
  const pick = (list, value, key, again, name) => { const s = options(list, value); s.ariaLabel = name; s.onchange = async () => { await save({ [key]: s.value }); if (again) redraw(); }; return s; };
  const engines = [v.local && ["local", "Giọng Việt trên máy (miễn phí)"], ["eleven", "ElevenLabs (cần key)"], ["browser", "Giọng của trình duyệt"]].filter(Boolean);
  const test = btn([icon("play", 14), " Nghe thử"], () => { unlockSound(); return busy(test, "Đang chuẩn bị, lần đầu lâu hơn...", async () => { await readAloud("Tèo đây! Hôm nay mình quay cảnh nào trước?", v.engine); if (v.engine === "local" && !v.voices.length) redraw(); }); });
  const who = el("div", { className: "vc-ctl" });
  if (v.engine === "local") who.append(v.voices.length ? pick(v.voices, v.voice.local || "Hải Đăng", "voice:local", false, "Người đọc") : el("span", { className: "dim" }, "Bấm Nghe thử một lần, danh sách giọng sẽ hiện ra."));
  if (v.engine === "eleven" && v.eleven) {
    const load = btn("Tải giọng của tôi", () => busy(load, "Đang tải...", async () => who.replaceChildren(pick([["", "Chọn giọng"], ...await post("eleven-voices")], v.voice.eleven, "voice:eleven", false, "Người đọc"))));
    who.append(el("span", { className: "dim" }, v.voice.eleven ? "Đã chọn giọng." : "Chưa chọn giọng."), load);
  }
  const key = el("input", { type: "password", autocomplete: "off", placeholder: v.eleven ? "Đã lưu key. Dán key mới để thay" : "Dán API key ElevenLabs", ariaLabel: "API key ElevenLabs" });
  const voice = setCard("Giọng nói", "Giọng Tèo dùng khi đọc câu trả lời và trong cuộc gọi thoại.",
    voiceRow("Giọng của Tèo", "Nơi tạo ra tiếng nói.", pick(engines, v.engine, "engine", true, "Giọng của Tèo"), test),
    who.childElementCount ? el("div", { className: "set-row vc-row" }, el("div", {}, el("b", {}, "Người đọc")), who) : null,
    v.engine === "eleven" && voiceRow("Key ElevenLabs", el("a", { href: "https://elevenlabs.io/app/settings/api-keys", target: "_blank", rel: "noopener" }, "Lấy key ở elevenlabs.io"),
      el("form", { className: "vc-ctl", onsubmit: async e => { e.preventDefault(); if (!key.value.trim()) return toast("Chưa dán key"); await save({ eleven_key: key.value }); redraw(); } }, key, el("button", {}, "Lưu"),
        v.eleven && btn(icon("trash-2", 15), async () => { if (confirm("Xoá key ElevenLabs đã lưu?")) { await save({ eleven_key: "" }); redraw(); } }, "bad", "Xoá key"))),
    voiceRow("Nghe bạn nói", "Dùng trong cuộc gọi thoại.", el("span", { className: "state" + (v.hear ? " ok" : "") }, el("i", { className: "dot" }), v.hear ? "Nghe tiếng Việt ngay trên máy" : "Máy chưa có bộ nghe tiếng Việt")));
  const paint = setCard("Vẽ ảnh", "Vẽ ảnh dùng key OpenAI hoặc Gemini ở trang Models và tính tiền theo từng ảnh. Gói ChatGPT Plus không dùng được ở đây.",
    voiceRow("Vẽ ảnh bằng", "", pick([["", "Tự chọn theo key đang có"], ...v.painters.map(p => [p.id, p.name + (p.ready ? "" : " (chưa có key)")])], v.painter, "painter", false, "Vẽ ảnh bằng")),
    voiceRow("Khung ảnh của phim", "", pick(v.ratios.map(r => [r, r]), v.ratio, "ratio", false, "Khung ảnh của phim")),
    v.painters.filter(p => p.ready).map(p => { const i = el("input", { value: p.model, ariaLabel: "Model vẽ của " + p.name }); i.onchange = () => save({ ["paint_model:" + p.id]: i.value }); return voiceRow("Model vẽ của " + p.name, "", i); }));
  return pageBox("slim", voice, paint);
}
