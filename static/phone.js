"use strict";
// Trang Điện thoại và màn hình đăng nhập từ xa. Dùng chung tiện ích trong app.js.
function viewLogin() {
  if (document.body.classList.contains("locked")) return;
  document.body.classList.add("locked");
  const password = el("input", { type: "password", autocomplete: "current-password", required: true, placeholder: "Mật khẩu" });
  const name = el("input", { autocomplete: "username", placeholder: "Để trống nếu bạn là chủ" });
  const code = el("input", { autocomplete: "one-time-code", autocapitalize: "off", placeholder: "Mã 6 số, hoặc mã khôi phục" });
  const codeRow = el("div", { hidden: true }, field("Mã 2 lớp", code), el("p", { className: "dim" }, "Mở app xác thực và nhập mã đang hiện. Mất điện thoại thì nhập một mã khôi phục đã cất lúc bật."));
  const go = el("button", { className: "go" }, "Đăng nhập");
  main.replaceChildren(el("form", { className: "card login", onsubmit: async e => {
    e.preventDefault();
    await busy(go, "Đang kiểm tra...", async () => {
      const r = await post("login", { name: name.value, password: password.value, code: code.value });
      if (!r.need_code) return location.reload();
      codeRow.hidden = false;
      code.focus();
    });
  } }, el("div", { className: "login-h" }, el("img", { src: "/icon-192.png", alt: "", width: 24, height: 24 }), "Đăng nhập Tèo"),
    el("div", { className: "login-b" }, field("Tên nhân viên", name), field("Mật khẩu", password), codeRow, el("div", {}, go))));
}

function drawQr(rows) {
  const size = rows.length + 8, c = el("canvas", { width: size, height: size, className: "qr" }), g = c.getContext("2d");
  c.setAttribute("role", "img");
  c.setAttribute("aria-label", "Mã QR");
  g.fillStyle = "#fff";
  g.fillRect(0, 0, size, size);
  g.fillStyle = "#000";
  rows.forEach((row, y) => [...row].forEach((bit, x) => bit === "1" && g.fillRect(x + 4, y + 4, 1, 1)));
  return c;
}

async function viewPhone() {
  const s = await get("gate");
  if (state.view !== "phone") return;
  const again = () => show("phone");
  const profile = el("section", { className: "card me" }, el("img", { src: "/icon-192.png", alt: "", width: 88, height: 88 }),
    el("div", { className: "grow" }, el("b", {}, "Tèo OS"), el("div", { className: "dim" }, s.remote ? "Bạn đang mở Tèo từ xa" : "Bạn đang ngồi trước máy tính chạy Tèo"),
      el("div", { className: "meta" }, sysPill(s.password ? "Đã đặt mật khẩu" : "Chưa đặt mật khẩu", s.password ? "ok" : "warn"), sysPill(s.twofa ? "Mã 2 lớp đang bật" : "Mã 2 lớp chưa bật", s.twofa ? "ok" : "warn"))));
  const devices = setCard("Thiết bị đang đăng nhập", "Điện thoại và máy khác đã vào Tèo bằng mật khẩu. Thấy máy lạ thì đăng xuất nó rồi đổi mật khẩu.",
    lineList(s.devices.map(d => el("div", { className: "line" }, el("span", { className: "line-ic" }, icon(/iPhone|iPad|Android/.test(d.device) ? "smartphone" : "monitor", 18)),
      el("div", { className: "grow" }, el("b", {}, d.device), el("div", { className: "meta" }, d.id === s.me && sysPill("Thiết bị này", "mine"), d.push && sysPill("Có thông báo"), "Dùng gần nhất " + d.seen.replace("T", " "))),
      btn("Đăng xuất", async () => {
        await post("logout", { id: d.id });
        d.id === s.me ? location.reload() : again();
      }, "bad"))), "Chưa có thiết bị nào."));
  main.replaceChildren(pageBox("slim", profile, ...(s.remote
    ? [pushCard(s), devices, el("p", { className: "dim" }, "Mật khẩu, mã 2 lớp và link chỉ đổi được khi ngồi trước máy tính.")]
    : [passwordCard(s, again), twofaCard(s, again), staffCard(s, again), devices, el("p", { className: "dim" }, "Link dùng trên điện thoại và tự chạy cùng Windows nằm ở Cài đặt, tab Chung.")])));
}

function passwordCard(s, again) {
  const one = el("input", { type: "password", autocomplete: "new-password", minLength: 8, required: true });
  const two = el("input", { type: "password", autocomplete: "new-password", minLength: 8, required: true });
  return el("form", { className: "card set", onsubmit: async e => {
    e.preventDefault();
    if (one.value !== two.value) return toast("Hai ô mật khẩu chưa giống nhau");
    await post("password", { password: one.value });
    toast("Đã đặt mật khẩu");
    again();
  } }, el("div", { className: "set-h" }, el("b", {}, "Mật khẩu"),
    el("p", { className: "dim" }, "Dùng khi vào từ điện thoại, ít nhất 8 ký tự. Ngồi trước máy tính này thì không cần nhập." + (s.password ? " Đổi mật khẩu sẽ đăng xuất mọi điện thoại." : ""))),
    el("div", { className: "grid" }, field(s.password ? "Mật khẩu mới" : "Mật khẩu", one), field("Nhập lại", two)),
    el("div", { className: "row", style: "margin-top:12px" }, el("button", { className: s.password ? "" : "go" }, s.password ? "Đổi mật khẩu" : "Đặt mật khẩu")));
}

function twofaCard(s, again) {
  const box = el("div");
  const start = btn(s.twofa ? "Đổi sang điện thoại khác" : "Bật mã 2 lớp", async () => {
    const n = await post("twofa-start");
    const code = el("input", { inputMode: "numeric", autocomplete: "off", required: true, placeholder: "6 số" });
    box.replaceChildren(el("p", {}, "Mở app xác thực (Google Authenticator, Microsoft Authenticator hoặc Mật khẩu của iPhone), thêm tài khoản rồi quét mã này:"), drawQr(n.qr),
      el("p", { className: "dim", style: "overflow-wrap:anywhere" }, "Không quét được thì gõ tay: " + n.secret),
      el("form", { className: "row", onsubmit: async e => {
        e.preventDefault();
        const { codes } = await post("twofa-confirm", { code: code.value });
        box.replaceChildren(el("p", {}, "Đã bật. Chép các mã khôi phục này vào chỗ an toàn, mất điện thoại thì dùng để đăng nhập. Mỗi mã dùng một lần và chỉ hiện lúc này."),
          el("pre", {}, codes.join("\n")), btn("Tôi đã cất mã", again, "go"));
      } }, code, el("button", { className: "go" }, "Xác nhận")));
  }, s.twofa ? "" : "go");
  return setCard(["Mã 2 lớp ", sysPill(s.twofa ? "Đang bật" : "Chưa bật", s.twofa ? "ok" : "warn")],
    s.twofa ? `Mã 6 số từ app xác thực. Còn ${s.codes_left} mã khôi phục.` : "Lộ mật khẩu thì người khác vẫn không vào được nếu thiếu mã 6 số trên điện thoại bạn.",
    el("div", { className: "row" }, start, s.twofa && btn("Tắt 2 lớp", async () => {
      if (confirm("Tắt mã 2 lớp? Khi đó chỉ cần mật khẩu là vào được Tèo.")) { await post("twofa-off"); again(); }
    }, "bad")), box);
}

function linkCard(s, again) {
  const { url, qr, problem } = s.link;
  const turn = on => async e => busy(e.currentTarget, "Đang làm...", async () => { await post("remote", { on }); again(); });
  return setCard(["Truy cập từ xa ", sysPill(url ? "Đang bật" : "Đang tắt", url ? "ok" : "")], "Mở Tèo trên điện thoại. Chỉ thiết bị trong mạng Tailscale của bạn mở được, người ngoài Internet không vào được.",
    problem ? el("p", { className: "late" }, problem) : url
      ? el("div", { className: "qr-row" }, drawQr(qr), el("div", { className: "grow" }, el("p", {}, "Bật app Tailscale trên điện thoại, rồi quét mã này bằng camera."),
        el("p", { className: "url" }, url), el("p", { className: "dim" }, "iPhone: mở bằng Safari, bấm Chia sẻ, chọn Thêm vào MH chính. Android: mở bằng Chrome, bấm nút ba chấm, chọn Thêm vào màn hình chính. Sau đó mở Tèo từ biểu tượng vừa lưu, đăng nhập, vào Cài đặt để bật thông báo."),
        btn("Tắt link", turn(false), "bad")))
      : s.password ? el("div", { className: "row" }, btn("Mở link cho điện thoại", turn(true), "go"))
        : el("div", { className: "row" }, el("span", { className: "late grow" }, "Cần đặt mật khẩu trước."), btn("Đặt mật khẩu", () => goPage("account", 0))));
}

const startCard = (s, again) => setCard("Khởi động cùng Windows", "",
  el("div", { className: "set-row" }, el("div", {}, el("b", {}, "Tự bật Tèo"), el("div", { className: "dim" }, "Tèo tự chạy ngầm khi bạn đăng nhập Windows. Máy tính tắt hoặc ngủ thì nhắc hẹn, việc nền và điện thoại đều phải chờ.")),
    Object.assign(check("", s.autostart, async on => { await post("autostart", { on }); again(); }), { title: "Tự bật Tèo cùng Windows" })));

function pushCard(s) {
  const mine = s.devices.find(d => d.id === s.me), again = () => show(state.view);
  const can = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  const on = btn([icon("bell"), " Bật thông báo"], () => busy(on, "Đang bật...", async () => {
    if (await Notification.requestPermission() !== "granted") throw new Error("Máy đang chặn thông báo của Tèo. Mở lại trong Cài đặt của điện thoại.");
    const worker = await navigator.serviceWorker.ready;
    const sub = await worker.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: s.push_key });
    await post("push-on", { endpoint: sub.endpoint });
    again();
  }), "go");
  return setCard(["Thông báo đẩy ", sysPill(mine?.push ? "Đang bật" : "Đang tắt", mine?.push ? "ok" : "")],
    can ? "Nhắc hẹn và kết quả việc nền sẽ báo ngay trên máy này." : "Mở Tèo từ biểu tượng trên màn hình chính thì mới bật được thông báo.",
    can && el("div", { className: "row" }, mine?.push ? [btn("Gửi thử", () => post("push-test")), btn("Tắt", async () => { await post("push-off"); again(); }, "bad")] : on));
}

VIEWS.phone = viewPhone;
if (!LOCAL && "serviceWorker" in navigator) {
  navigator.serviceWorker.register("/sw.js");
  navigator.serviceWorker.addEventListener("message", e => e.data === "inbox" && show("inbox"));
}
