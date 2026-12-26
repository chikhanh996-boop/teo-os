# Tèo OS

Trợ lý AI riêng, chạy ngay trên máy của bạn: trò chuyện có trí nhớ, quản lý phim AI, ghi chú, nhắc hẹn, trợ lý và việc nền. Chỉ chạy trên Windows 10 và 11.

## Cài trên máy mới

1. Ở trang GitHub này, bấm **Code** rồi **Download ZIP**.
2. Giải nén vào một chỗ cố định, ví dụ `D:\TEO OS`. Đừng để trong thư mục Downloads, vì dữ liệu của bạn sẽ nằm chung chỗ đó.
3. Mở thư mục vừa giải nén, bấm đúp **CAI-DAT.cmd**. Nếu Windows hiện bảng cảnh báo xanh thì bấm **More info** rồi **Run anyway**.
4. Máy chưa có Python thì nó hỏi, gõ `c` rồi Enter. Chờ tới khi hiện chữ **Xong**.
5. Lần sau bấm đúp biểu tượng **Tèo OS** ngoài desktop.

## Chọn bộ não AI

Vào **Hệ thống > Models**. Mỗi người dùng tài khoản hoặc key của riêng mình, đừng dùng chung:

- **Có API key** (Gemini, OpenAI, Claude...): bấm **Lấy key** trên thẻ, dán key vào, bấm **Lưu key**.
- **Có gói Claude trả phí**: cài Claude Code, đăng nhập một lần, rồi chọn thẻ Claude.

## Cập nhật
Tải ZIP mới từ repo này, rồi trong Tèo vào **Cài đặt > Cập nhật**, chọn file ZIP và bấm **Cập nhật**. Dữ liệu trong thư mục `data` được giữ nguyên. **Đừng xoá và đừng gửi thư mục `data` cho ai.**

Bản cũ chưa có mục Cập nhật thì đóng Tèo, giải nén ZIP mới đè lên thư mục cũ rồi chạy lại `CAI-DAT.cmd`.

## Không có sẵn trên máy mới

Gọi thoại và đọc thành tiếng bằng máy cần card NVIDIA và hai bộ giọng nói cài riêng. Không có thì các phần khác vẫn chạy bình thường.

## Cho người sửa mã

- `app.py`: máy chủ, bộ não AI, nhắc hẹn. Cần Python; xem ảnh cần Pillow, phụ đề YouTube cần yt-dlp (`CAI-DAT.cmd` tự cài).
- `files.py`: đọc, tìm, viết file và đọc trang web.
- `jobs.py`: việc nền, quy trình, nhóm trợ lý, việc lặp, theo dõi web.
- `gate.py`: đăng nhập từ xa, mã 2 lớp, thông báo đẩy, Tailscale, tự chạy cùng Windows. `qr.py`: vẽ mã QR.
- `channels.py`: nhắn tin qua Telegram và Zalo Bot. Tèo tự đi hỏi tin mới nên không mở cổng nào. Token được mã hoá như API key.
- Cổng 7788 chỉ dành cho máy này, không cần mật khẩu. Cổng 7789 dành cho Tailscale, luôn đòi đăng nhập.
- `connect.py`: kết nối dịch vụ ngoài (Google, Notion, Shopify...), đăng nhập OAuth và chặn theo mức quyền. `services.py`: danh mục dịch vụ, muốn thêm dịch vụ thì sửa ở đây.
- `channels_more.py`: kênh Lark, Discord, Slack, WhatsApp, dùng chung cách ghép người và lệnh nhanh với `channels.py`.
- `store.py`: trang Store, tải gói từ kho công khai của Javis, kiểm tra rồi mới cài. Kỹ năng và trợ lý chỉ là chữ, không tự chạy.
- `javis_run.py`: chạy phần mã của vài gói Store trong một tiến trình riêng. Mã luôn tắt tới khi bạn xem và bật.
- `soul.py`: linh hồn của Tèo và trợ lý Tèo Em chăm khách.
- `markets.py`: chatbot trả lời khách trên Shopee và TikTok Shop.
- `customers.py`: chatbot trả lời khách qua Zalo Bot, Telegram, Messenger và hòm thư khách. Bot khách không có quyền gì trong app, chỉ biết phần bạn viết và thư mục tài liệu của nó.
- `knowledge.py`: kho ghi chú, wiki tự viết, đồ thị, tự học, đồng bộ GitHub. `reader.py`: đọc PDF và Excel trong tiến trình riêng.
- `media.py`: xem ảnh, vẽ ảnh, nghe, đọc thành tiếng. `voice.py`: chạy model giọng nói trong môi trường Python riêng có sẵn trên máy (`~/.venvs/whisper` để nghe, `~/local thoại/.venv` để đọc). Xoá hai thư mục đó thì Tèo mất tai, mất giọng trên máy. Nghỉ 10 phút thì tự tắt để trả card đồ hoạ.
- `power.py`: xin phép, chạy lệnh, plugin, tìm trên mạng, webhook và API, đếm token, hoàn tác dữ liệu. `browser.py`: điều khiển cửa sổ trình duyệt riêng. `desk.py`: chụp màn hình, chuột, phím.
- `teo.cmd`, `teo.py`: hỏi Tèo từ cửa sổ dòng lệnh, ví dụ `teo "câu hỏi"`.
- `data/plugins/`: plugin của bạn. `data/browser/`: hồ sơ trình duyệt của Tèo, có cả đăng nhập trong đó, đừng chép cho ai.
- `lib/`: thư viện có sẵn để đọc PDF và Excel (pypdf, openpyxl, et_xmlfile), mã nguồn mở, không phải mã của Tèo.
- `extra.py`: nhóm chat, tìm và nén chat, thùng rác.
- `static/`: giao diện. `shell.js` là menu và khung, `app.js` là tiện ích chung cùng trang Models, Phim, Trí nhớ. Còn lại: `chat.js` Trò chuyện, `tasks.js` Nhiệm vụ, `crew.js` Cộng sự, Team, Kỹ năng, `wiki.js` Nơ-ron và Tự học, `files.js` Tệp tin, `connect.js` Ứng dụng, `channels.js` Kênh Admin, `customers.js` Chatbot, `power.js` Công cụ, Terminal, Trình duyệt, Webhook, `system.js` Cài đặt, Tài nguyên máy, Bảo mật, `phone.js` Tài khoản và đăng nhập, `voice.js` gọi thoại và ảnh. `icons.js` là biểu tượng, `page-*.css` là kiểu riêng của từng nhóm trang.
- `data/teo.db`: toàn bộ dữ liệu của bạn. Sao lưu: tắt Tèo rồi chép cả thư mục `data`. API key đã mã hoá theo tài khoản Windows này nên sang máy khác phải nhập lại.
- `data/files/`: thư mục làm việc mặc định, đổi được ở trang Tệp tin.
- `data/backup/`: tự sao lưu dữ liệu mỗi ngày, giữ 7 bản. `data/backup-files/`: bản cũ của file Tèo đã thay.
- `LO-TRINH.md`: những phần sẽ làm tiếp.
- `data/teo.log`: nhật ký lỗi.
- Kiểm tra sau khi sửa mã: `python test_teo.py`
- Đổi tên app: tìm chữ "Tèo" trong `app.py` và `static/`.
