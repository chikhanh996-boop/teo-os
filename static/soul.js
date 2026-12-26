// Linh hồn của Tèo, tài khoản nhân viên, lệnh tự chạy quanh công cụ.
function soulCard(s, again) {
  const text = el("textarea", { value: s.text, rows: 14, ariaLabel: "Linh hồn của Tèo", maxLength: 12000 });
  const save = btn("Lưu", () => busy(save, "Đang lưu...", async () => { await post("soul", { text: text.value }); toast("Đã lưu, câu chat sau là Tèo theo ngay"); again(); }), "go");
  return setCard("Linh hồn của Tèo", "Tính cách, cách nói và luật không bịa. Tèo đọc phần này trước mỗi câu chat. Trợ lý Tèo Em ở trang Cộng sự có linh hồn riêng, chuyên chăm khách.",
    el("details", { className: "soul" }, el("summary", {}, "Xem và sửa"), text, el("div", { className: "row", style: "margin-top:12px" }, save,
      s.text !== s.default && btn("Về mặc định", async () => { if (confirm("Bỏ phần bạn đã sửa, dùng lại linh hồn mặc định?")) { await post("soul", { text: s.default }); again(); } }))));
}

function staffCard(s, again) {
  const name = el("input", { required: true, maxLength: 40, autocomplete: "off", placeholder: "Ví dụ: Lan" }), password = el("input", { type: "password", autocomplete: "new-password", minLength: 8, required: true });
  const add = el("button", { className: "go" }, "Thêm nhân viên");
  return setCard("Nhân viên trả lời khách", "Mỗi người một tên và mật khẩu riêng, đăng nhập bằng cùng link điện thoại của bạn. Họ chỉ thấy hộp thư khách và trả lời khách, không vào được chat, ghi chú, file hay cài đặt. Máy của họ cần được bạn mời vào mạng Tailscale.",
    lineList(s.workers.map(w => el("div", { className: "line" }, el("span", { className: "line-ic" }, icon("circle-user", 18)), el("div", { className: "grow" }, el("b", {}, w.name)),
      btn("Đổi mật khẩu", e => {
        const next = el("input", { type: "password", autocomplete: "new-password", minLength: 8, required: true, ariaLabel: "Mật khẩu mới của " + w.name, placeholder: "Mật khẩu mới" });
        e.currentTarget.replaceWith(el("form", { className: "row", onsubmit: async ev => { ev.preventDefault(); await post("staff", { id: w.id, name: w.name, password: next.value }); toast("Đã đổi, " + w.name + " phải đăng nhập lại"); again(); } }, next, el("button", { className: "go" }, "Lưu")));
        next.focus();
      }), btn("Xoá", async () => { if (confirm(`Xoá nhân viên ${w.name}? Máy của họ bị đăng xuất ngay.`)) { await post("staff", { id: w.id, name: w.name, delete: true }); again(); } }, "bad"))), "Chưa có nhân viên nào."),
    el("form", { onsubmit: async e => { e.preventDefault(); await busy(add, "Đang thêm...", () => post("staff", { name: name.value, password: password.value })); again(); } },
      el("div", { className: "grid", style: "margin-top:12px" }, field("Tên", name), field("Mật khẩu, ít nhất 8 ký tự", password)), el("div", { className: "row", style: "margin-top:12px" }, add)));
}

// Nhân viên đăng nhập thì cả app chỉ còn hộp thư khách. Máy chủ cũng chặn mọi thứ khác, đây chỉ là phần nhìn.
function staffMode(name) {
  document.body.classList.add("staff");
  Object.assign(state, { staff: name, page: "customers", view: "customers", botTab: "inbox" });
  document.getElementById("pagehead").replaceChildren(el("div", { className: "row staff-bar" }, el("b", { className: "grow" }, "Hộp thư khách"), el("span", { className: "dim" }, name),
    btn("Đăng xuất", async () => { await post("leave"); location.reload(); })));
  return viewCustomers();
}

const HOOK_TOOLS = [["*", "Mọi công cụ"], ["run", "Chạy lệnh"], ["computer", "Điều khiển máy"], ["browser", "Trình duyệt"], ["write_file", "Ghi file"], ["read_file", "Đọc file"], ["fetch", "Đọc web"], ["use", "Dịch vụ đã kết nối"], ["plugin", "Plugin"]];
function hooksCard(s, again) {
  const name = el("input", { required: true, placeholder: "Ví dụ: Ghi nhật ký" }), moment = options([["before", "Trước, báo lỗi thì chặn"], ["after", "Sau khi xong"]], "after"), tool = options(HOOK_TOOLS, "*");
  const command = el("textarea", { required: true, rows: 3, spellcheck: false, placeholder: '$input | Add-Content "$HOME\\nhat-ky-teo.txt"' });
  return setCard("Lệnh tự chạy", "Lệnh PowerShell của bạn, chạy trước hoặc sau mỗi lần Tèo dùng công cụ. Lệnh nhận chi tiết qua $input dạng JSON. Lệnh trước mà kết thúc bằng lỗi (exit 1) thì Tèo không được làm việc đó. Mới tạo thì tắt.",
    lineList(s.hooks.map(h => el("div", { className: "line" }, el("div", { className: "grow" }, el("b", {}, h.name), el("div", { className: "meta" }, (h.moment === "before" ? "Trước" : "Sau") + " · " + nameOf(HOOK_TOOLS, h.tool)), el("pre", {}, h.command)),
      check("Bật", h.active, async on => { await post("hook", { id: h.id, name: h.name, active: on }); again(); }), btn("Xoá", async () => { if (confirm(`Xoá lệnh ${h.name}?`)) { await post("hook", { id: h.id, name: h.name, delete: true }); again(); } }, "bad"))), "Chưa có lệnh nào."),
    el("details", {}, el("summary", {}, "Thêm lệnh"), el("form", { onsubmit: async e => { e.preventDefault(); await post("hook", { name: name.value, moment: moment.value, tool: tool.value, command: command.value }); again(); } },
      el("div", { className: "grid" }, field("Tên", name), field("Chạy lúc", moment), field("Với công cụ", tool)), field("Lệnh PowerShell", command), el("div", { className: "row", style: "margin-top:12px" }, el("button", { className: "go" }, "Thêm")))));
}
