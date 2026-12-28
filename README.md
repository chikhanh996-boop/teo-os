# Tèo OS

Trợ lý AI tiếng Việt chạy ngay trên máy tính của bạn. Miễn phí, mã nguồn mở, dữ liệu nằm trong máy bạn. Hiện chỉ chạy trên Windows 10 và 11.

![Trang trò chuyện của Tèo OS](docs/chat.jpg)

## Làm được gì

- **Trò chuyện có trí nhớ**, đổi qua lại nhiều bộ não: Claude, ChatGPT, Gemini, Groq, DeepSeek, OpenRouter, Ollama...
- **Cộng sự AI** có lời dặn và kỹ năng riêng, làm việc nền, tự rút kinh nghiệm khi bạn góp ý.
- **Làm phim AI**: tập, kịch bản, phân cảnh, prompt ảnh và video, theo dõi từng cảnh.
- **Chatbot trả lời khách** qua Zalo Bot, Telegram, Messenger, có hòm thư chung.
- **Ghi chú, wiki, việc và nhắc hẹn**; đọc PDF, Excel, Word.
- **Nối dịch vụ ngoài**: Google, Notion, Shopify, quảng cáo Meta, TikTok...

![Trang Tự học của Tèo OS](docs/tu-hoc.jpg)

## Cài trên máy mới

1. Ở trang GitHub này, bấm **Code** rồi **Download ZIP**.
2. Giải nén vào một chỗ cố định, ví dụ `D:\TEO OS`. Đừng để trong thư mục Downloads, vì dữ liệu của bạn sẽ nằm chung chỗ đó.
3. Mở thư mục vừa giải nén, bấm đúp **CAI-DAT.cmd**. Nếu Windows hiện bảng cảnh báo xanh thì bấm **More info** rồi **Run anyway**.
4. Máy chưa có Python thì nó hỏi, gõ `c` rồi Enter. Chờ tới khi hiện chữ **Xong**.
5. Lần sau bấm đúp biểu tượng **Tèo OS** ngoài desktop.

## Chọn bộ não AI

Vào **Hệ thống > Models**. Mỗi người dùng tài khoản hoặc key của riêng mình, đừng dùng chung:

- **Có API key** (Gemini, OpenAI, Claude...): mở **Kết nối thêm nhà cung cấp**, bấm **Lấy key** trên thẻ, dán key vào, bấm **Lưu key**.
- **Có gói Claude trả phí**: cài Claude Code, đăng nhập một lần, rồi chọn thẻ Claude.

## Cập nhật
Trong Tèo vào **Cài đặt > Cập nhật**, bấm **Kiểm tra bản mới**. Không có mạng thì tải ZIP từ repo này rồi chọn file ở cùng trang đó. Dữ liệu trong thư mục `data` được giữ nguyên. **Đừng xoá và đừng gửi thư mục `data` cho ai.**

Bản cũ chưa có mục Cập nhật thì đóng Tèo, giải nén ZIP mới đè lên thư mục cũ rồi chạy lại `CAI-DAT.cmd`.

## Không có sẵn trên máy mới

Gọi thoại và đọc thành tiếng bằng máy cần card NVIDIA và hai bộ giọng nói cài riêng. Không có thì các phần khác vẫn chạy bình thường.

## Biết trước khi dùng

- Tèo còn mới. Phần nào chưa thử với tài khoản thật thì ghi rõ trong [LO-TRINH.md](LO-TRINH.md).
- Nội dung bạn chat được gửi tới hãng AI bạn chọn. Muốn không gửi đi đâu thì dùng Ollama trên máy.
- AI có thể trả lời sai. Lệnh chạy trên máy luôn hỏi bạn trước, hãy đọc rồi mới bấm **Cho phép**.
- Zalo cá nhân dùng cách nối không chính thức, tài khoản có thể bị khoá. Zalo Bot thì là cách chính thức.
- Chạy việc nền liên tục bằng gói Claude cá nhân có thể trái điều khoản của hãng. Việc nền nên dùng API key.

## Góp ý và cùng làm

- Gặp lỗi hoặc có ý tưởng: mở tab **Issues** ở trên, bấm **New issue**.
- Muốn sửa mã: đọc [CONTRIBUTING.md](CONTRIBUTING.md).
- Thấy lỗ hổng bảo mật: đọc [SECURITY.md](SECURITY.md), đừng đăng công khai.

## Giấy phép

[MIT](LICENSE): được dùng, sửa, chia sẻ, kể cả kiếm tiền, miễn giữ lại ghi nhận tác giả. Giao diện và nhiều phần dựa theo [Javis OS](https://github.com/blogminhquy/javis-os) của Nguyễn Minh Quý. Danh sách đầy đủ ở [GIAY-PHEP-BEN-THU-BA.md](GIAY-PHEP-BEN-THU-BA.md). Tèo OS là dự án riêng, không phải bản chính thức của Javis OS.
