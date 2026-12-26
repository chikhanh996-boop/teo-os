// Linh vật Tèo: nép ở mép màn hình, nhìn theo chuột, nét mặt theo đúng việc Tèo đang làm.
// Mọi thứ người dùng chỉnh nằm ở máy này (localStorage), không gửi đi đâu.
const PET_COLORS = [["#fbcf98", "Da nắng"], ["#a7d8ff", "Xanh trời"], ["#c9b6ff", "Tím mộng"], ["#a8e6b4", "Xanh lá"], ["#ffb3c1", "Hồng đào"]], PET_SIZES = [[52, "Nhỏ"], [68, "Vừa"], [88, "Lớn"]];
const petCfg = { on: true, color: PET_COLORS[0][0], size: 68, side: "right", at: 0.55 };
try { Object.assign(petCfg, JSON.parse(localStorage.getItem("teo-pet") || "{}")); } catch { /* hỏng thì dùng mặc định */ }

// Nét mặt nào hiện phần nào là do pet.css quyết theo data-mood.
const PET_FACE = `<svg viewBox="0 0 100 100" aria-hidden="true">
<g class="p-hair"><path d="M34 24 31 6 45 20Z"/><path d="M43 21 50 1 57 21Z"/><path d="M55 20 69 6 66 24Z"/></g>
<g class="p-skin"><circle cx="12" cy="57" r="9"/><circle cx="88" cy="57" r="9"/><circle cx="50" cy="56" r="39"/></g>
<g class="p-cheek"><ellipse cx="25" cy="68" rx="7" ry="4.5"/><ellipse cx="75" cy="68" rx="7" ry="4.5"/></g>
<g class="p-eyes"><g class="p-open"><circle cx="35" cy="54" r="7"/><circle cx="65" cy="54" r="7"/><circle class="p-shine" cx="37.5" cy="51.5" r="2.2"/><circle class="p-shine" cx="67.5" cy="51.5" r="2.2"/></g></g>
<path class="p-line p-glad" d="M27 56Q35 45 43 56M57 56Q65 45 73 56"/><path class="p-line p-shut" d="M27 54Q35 60 43 54M57 54Q65 60 73 54"/>
<path class="p-line p-brow" d="M27 43 42 39M58 39 73 43"/>
<g class="p-grin"><path d="M35 70Q50 74 65 70 63 86 50 86 37 86 35 70Z"/><path class="p-tooth" d="M45 72.3h11v5.5H45z"/></g>
<ellipse class="p-talk" cx="50" cy="76" rx="8" ry="7"/><path class="p-line p-flat" d="M42 77h15"/><path class="p-line p-frown" d="M38 81Q50 70 62 81"/></svg>`;

const petBox = el("div", { id: "pet" }), petFace = el("button", { type: "button", className: "p-face", ariaLabel: "Tèo, bấm để mở việc nhanh", ariaExpanded: "false" });
const petMenu = el("div", { className: "p-menu", hidden: true }), petSay = el("div", { className: "p-say", hidden: true });
petFace.innerHTML = PET_FACE;
petBox.append(petSay, petMenu, petFace);

// mood: think, talk, listen, happy, sad, sleep, "" là bình thường. ms: tự trở lại sau bấy lâu.
function pet(mood, ms = 0, say = "") {
  clearTimeout(pet.timer);
  petBox.dataset.mood = mood;
  petSay.textContent = say;
  petSay.hidden = !say || !petMenu.hidden;
  if (ms) pet.timer = setTimeout(() => pet(""), ms);
  pet.awake = Date.now();
}
function petOpen(open) {
  petMenu.hidden = !open;
  petSay.hidden = true;
  petBox.classList.toggle("out", open);
  petFace.ariaExpanded = String(open);
}
function petPlace() {
  petBox.hidden = !petCfg.on;
  petBox.className = petCfg.side + (petCfg.at > 0.5 ? " low" : "") + (petMenu.hidden ? "" : " out");
  petBox.style.cssText = `--pet:${petCfg.size}px;--skin:${petCfg.color};top:clamp(64px, ${petCfg.at * 100}vh, calc(100vh - ${petCfg.size + 90}px))`;
}
function petSave(change) {
  Object.assign(petCfg, change);
  localStorage.setItem("teo-pet", JSON.stringify(petCfg));
  petPlace();
}

const petDo = (ic, text, work) => btn([icon(ic, 16), text], () => { petOpen(false); return work(); });
petMenu.append(petDo("message-circle", "Trò chuyện", () => goPage("chat")), petDo("list-checks", "Nhiệm vụ", () => goPage("tasks")), petDo("bell", "Hộp thư", () => show("inbox")),
  petDo("settings", "Chỉnh linh vật", async () => { await goPage("settings"); document.getElementById("petcard")?.scrollIntoView({ block: "center" }); }),
  petDo("eye-off", "Cất đi", () => { petSave({ on: false }); toast("Đã cất linh vật. Gọi lại ở Cài đặt, tab Chung."); }));

let petDrag = null;
petFace.onpointerdown = e => { petDrag = { x: e.clientX, y: e.clientY, top: petBox.offsetTop, moved: false }; petFace.setPointerCapture(e.pointerId); };
petFace.onpointermove = e => {
  if (!petDrag || !petDrag.moved && Math.hypot(e.clientX - petDrag.x, e.clientY - petDrag.y) < 12) return;
  if (!petDrag.moved) petOpen(false);
  petDrag.moved = true;
  petBox.style.top = petDrag.top + e.clientY - petDrag.y + "px";
  petBox.style.translate = e.clientX - petDrag.x + "px 0";
};
const petDrop = e => {
  if (petDrag?.moved) {
    petFace.dropped = true;
    petSave({ side: e.clientX < innerWidth / 2 ? "left" : "right", at: Math.min(Math.max(petBox.offsetTop / innerHeight, 0), 1) });
  }
  petDrag = null;
};
petFace.onpointerup = petFace.onpointercancel = petDrop;
petFace.onclick = () => {
  if (petFace.dropped) return petFace.dropped = false; // thả tay sau khi kéo cũng sinh ra một lần bấm
  if (!petBox.dataset.mood || petBox.dataset.mood === "sleep") pet("happy", 1500);
  petOpen(petMenu.hidden);
};
document.addEventListener("pointerdown", e => { if (!petMenu.hidden && !petBox.contains(e.target)) petOpen(false); });
document.addEventListener("keydown", e => { pet.awake = Date.now(); if (e.key === "Escape" && !petMenu.hidden) { petOpen(false); petFace.focus(); } });
document.addEventListener("pointermove", e => {
  pet.awake = Date.now();
  if (!petCfg.on) return;
  const r = petFace.getBoundingClientRect(), x = e.clientX - r.left - r.width / 2, y = e.clientY - r.top - r.height / 2, far = Math.hypot(x, y) || 1, step = Math.min(far / 40, 4);
  petBox.style.setProperty("--ex", x / far * step + "px");
  petBox.style.setProperty("--ey", y / far * step + "px");
});
// Đang gọi thoại thì nghe, để yên 2 phút thì ngủ, động vào là dậy.
setInterval(() => {
  const now = petBox.dataset.mood || "";
  if (state.call?.mode === "listen" && !now) pet("listen");
  else if (now === "listen" && state.call?.mode !== "listen") pet("");
  else if (!now && Date.now() - pet.awake > 120000) petBox.dataset.mood = "sleep";
  else if (now === "sleep" && Date.now() - pet.awake < 2000) pet("");
}, 1000);

function petCard(again) {
  const set = change => { petSave(change); again(); }, pick = (list, key) => el("div", { className: "seg" }, list.map(([v, name]) => btn(name, () => set({ [key]: v }), petCfg[key] === v ? "on" : "")));
  const card = setCard("Linh vật", "Tèo nép ở mép màn hình, đổi nét mặt theo việc đang làm. Bấm để mở việc nhanh, kéo để đổi chỗ. Chỉ lưu trên thiết bị này.",
    check("Hiện linh vật", petCfg.on, on => set({ on })), petCfg.on && el("div", { className: "row", style: "margin-top:12px" }, pick(PET_SIZES, "size"),
      el("div", { className: "row p-dots" }, PET_COLORS.map(([v, name]) => { const b = btn("", () => set({ color: v }), petCfg.color === v ? "on" : "", name); b.style.background = v; return b; }))));
  card.id = "petcard";
  return card;
}
pet("");
petPlace();
document.body.append(petBox);
