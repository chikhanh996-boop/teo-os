"""Danh mục dịch vụ Tèo nối được. Thêm dịch vụ mới thì thêm một mục ở đây.

kind: oauth (đăng nhập trên web), key (máy chủ MCP dùng khoá), rest (API, Tèo chỉ gọi GET), any (người dùng tự điền địa chỉ MCP).
steps: câu hướng dẫn, hoặc [câu, chữ trên nút, link]; {redirect} là địa chỉ quay về của Tèo.
"""
GOOGLE = "https://www.googleapis.com/auth/"
KEY = {"key": "key", "label": "Khoá (API key)", "secret": True}

SERVICES = {
    "google": {
        "name": "Google", "icon": "📧", "kind": "oauth", "stateless": True,
        "about": "Gmail, Lịch, Drive, Docs, Sheets, Slides, Tasks và Danh bạ trong một lần đăng nhập. Miễn phí, chuẩn bị lần đầu khoảng 5 phút.",
        "servers": {**{s: f"https://{s}mcp.googleapis.com/mcp/v1" for s in ("gmail", "calendar", "drive", "docs", "sheets", "slides", "tasks")},
                    "people": "https://people.googleapis.com/mcp/v1"},
        "authorize_url": "https://accounts.google.com/o/oauth2/v2/auth", "token_url": "https://oauth2.googleapis.com/token",
        "extra": {"access_type": "offline", "prompt": "consent"},
        "scope": " ".join(["openid", "email", "profile"] + [GOOGLE + s for s in (
            "gmail.readonly", "gmail.compose", "gmail.modify", "drive.readonly", "drive.file", "documents", "spreadsheets", "presentations",
            "calendar.calendarlist.readonly", "calendar.events.freebusy", "calendar.events", "tasks", "directory.readonly", "contacts.readonly")]),
        "steps": [
            ["Mở trang chuẩn bị của Google và đăng nhập. Chọn dự án có sẵn hoặc tạo dự án mới, giữ loại Web application.", "Mở trang Google",
             "https://console.cloud.google.com/auth/overview/personal?apis=ws,wsmcp,tasksmcp&clientType=web&isAgent=true"],
            "Ở mục Authorized redirect URIs, bấm Add URI rồi dán: {redirect}",
            "Bấm Continue. Google hiện Client ID và Client Secret, chép hai dòng đó vào hai ô dưới.",
            "Bấm Kết nối, đăng nhập Google và tích các quyền bạn muốn cho Tèo dùng."],
        "fields": [{"key": "client_id", "label": "Client ID", "hint": "xxxx.apps.googleusercontent.com"}, {"key": "client_secret", "label": "Client Secret", "secret": True}],
        "warn": "Tèo sẽ đọc được thư và file của bạn, rồi gửi phần liên quan tới bộ não AI đang dùng.",
    },
    "notion": {
        "name": "Notion", "icon": "🗒️", "kind": "oauth", "url": "https://mcp.notion.com/mcp", "about": "Tìm, đọc và viết trang Notion. Chỉ cần đăng nhập, không cần khoá.",
        "steps": ["Bấm Kết nối, đăng nhập Notion rồi chọn các trang cho Tèo dùng."]},
    "canva": {
        "name": "Canva", "icon": "🎨", "kind": "oauth", "url": "https://mcp.canva.com/mcp", "about": "Tìm, xem và tạo thiết kế. Chỉ cần đăng nhập, không cần khoá.",
        "steps": ["Bấm Kết nối, đăng nhập Canva rồi bấm đồng ý."]},
    "composio": {
        "name": "Composio", "icon": "🧩", "kind": "key", "url": "https://connect.composio.dev/mcp",
        "about": "Một khoá mở ra hàng trăm app: Slack, GitHub, Outlook, Trello... Hợp khi app bạn cần không có thẻ riêng ở đây.",
        "steps": [["Tạo tài khoản Composio, vào Connect my agent, chọn MCP client.", "Mở hướng dẫn Composio", "https://docs.composio.dev/docs/composio-connect"],
                  "Chép khoá bắt đầu bằng ck_ và dán vào ô dưới. Khoá ak_ không dùng được.", "Nối từng app ở mục Connect Apps bên Composio."],
        "fields": [KEY | {"hint": "ck_..."}], "warn": "Dữ liệu các app nối qua đây sẽ đi qua máy chủ của Composio."},
    "shopify": {
        "name": "Shopify", "icon": "🛍️", "kind": "rest", "about": "Đơn hàng, sản phẩm, khách của cửa hàng Shopify. Chỉ xem.",
        "base": "https://{shop}.myshopify.com/admin/api/2026-10", "in_url": {"shop": r"(?:https://)?([a-z0-9][a-z0-9-]*)(?:\.myshopify\.com/?)?"},
        "key": "shopify", "test": "/shop.json",
        "how": "GET Shopify Admin REST. /shop.json; /orders.json (status=any, created_at_min, created_at_max theo ISO 8601, financial_status, fields, limit tối đa 250, trang sau dùng since_id); "
               "/orders/count.json; /products.json; /customers.json. Mặc định chỉ có đơn 60 ngày gần nhất.",
        "steps": [["Mở Dev Dashboard bằng tài khoản chủ cửa hàng, tạo một app cho riêng bạn.", "Mở Dev Dashboard", "https://dev.shopify.com/dashboard"],
                  "Chọn các quyền read_orders, read_products, read_customers, phát hành phiên bản rồi cài app vào cửa hàng.",
                  "Vào Settings của app, chép Client ID và Client Secret vào ô dưới."],
        "fields": [{"key": "shop", "label": "Tên cửa hàng", "hint": "ten-shop.myshopify.com"}, {"key": "client_id", "label": "Client ID"}, {"key": "client_secret", "label": "Client Secret", "secret": True}]},
    "pancake": {
        "name": "Pancake POS", "icon": "🥞", "kind": "rest", "about": "Đơn hàng, sản phẩm, khách, tồn kho trên Pancake POS. Chỉ xem.",
        "base": "https://pos.pages.fm/api/v1", "key": "?api_key", "test": "/shops", "failed": lambda d: isinstance(d, dict) and d.get("success") is False,
        "how": "GET Pancake POS. /shops trước để lấy shop id; /shops/{id}/orders (page_size, page_number, lọc ngày bằng updateStatus=updated_at cùng startDateTime và endDateTime dạng unix giây; "
               "kết quả có total_pages, phải đọc hết các trang mới được cộng tổng); /shops/{id}/products/variations; /shops/{id}/customers; /shops/{id}/warehouses. Tiền USD, EUR, THB phải chia 100.",
        "steps": ["Trong Pancake POS, vào Cài đặt → Ứng dụng → Webhook/API, mở thẻ API Key rồi bấm Thêm.", "Chọn quyền chỉ đọc (GET), chép khoá và dán vào ô dưới."],
        "fields": [KEY]},
    "meta": {
        "name": "Quảng cáo Meta", "icon": "📣", "kind": "rest", "about": "Chi tiêu, lượt xem, kết quả quảng cáo Facebook và Instagram. Chỉ xem.",
        "base": "https://graph.facebook.com/v26.0", "key": "Authorization: Bearer ", "test": "/me/adaccounts",
        "how": "GET Meta Marketing API. /me/adaccounts (fields=name,currency,account_status); /act_<id>/insights (fields=campaign_name,spend,impressions,reach,clicks,ctr,cpc,cpm,actions,purchase_roas; "
               "level=account|campaign|adset|ad; date_preset=today|yesterday|last_7d|last_30d|this_month|last_month hoặc time_range={\"since\":\"YYYY-MM-DD\",\"until\":\"YYYY-MM-DD\"}); /act_<id>/campaigns (fields=name,status). Trang sau: thêm after.",
        "steps": [["Mở Cài đặt doanh nghiệp của Meta → Người dùng hệ thống, tạo một người dùng rồi giao tài khoản quảng cáo cho họ.", "Mở Meta Business", "https://business.facebook.com/settings/system-users"],
                  "Bấm Tạo mã (Generate token), chọn app của bạn. Chưa có app thì tạo ở developers.facebook.com.", "Chỉ tích quyền ads_read, rồi chép mã vào ô dưới."],
        "fields": [KEY | {"label": "Mã truy cập (token)"}]},
    "tiktok": {
        "name": "Quảng cáo TikTok", "icon": "🎵", "kind": "rest", "about": "Chi tiêu và kết quả quảng cáo TikTok. Chỉ xem. Cần TikTok duyệt app nhà phát triển nên lâu hơn các thẻ khác.",
        "base": "https://business-api.tiktok.com/open_api/v1.3", "key": "Access-Token: ", "test": "/user/info/", "failed": lambda d: not isinstance(d, dict) or d.get("code") != 0,
        "how": "GET TikTok Business API v1.3. Cần advertiser_id, hỏi người dùng nếu chưa biết. /advertiser/info/ (advertiser_ids=[\"...\"]); /campaign/get/ (advertiser_id, page, page_size); "
               "/report/integrated/get/ (advertiser_id, report_type=BASIC, data_level=AUCTION_CAMPAIGN, dimensions=[\"campaign_id\"], metrics=[\"campaign_name\",\"spend\",\"impressions\",\"clicks\",\"conversion\"], start_date, end_date dạng YYYY-MM-DD).",
        "steps": [["Đăng ký nhà phát triển ở TikTok Business API, tạo app với quyền đọc báo cáo quảng cáo rồi chờ duyệt.", "Mở TikTok Business API", "https://business-api.tiktok.com/portal"],
                  "Uỷ quyền tài khoản quảng cáo của bạn cho app đó và lấy Access Token dài hạn theo hướng dẫn trong trang của app.", "Dán Access Token vào ô dưới."],
        "fields": [KEY | {"label": "Access Token"}]},
    "other": {
        "name": "Dịch vụ khác (MCP)", "icon": "➕", "kind": "any", "about": "Dán địa chỉ máy chủ MCP của dịch vụ bất kỳ. Cần đăng nhập thì Tèo tự mở trang đăng nhập.",
        "steps": ["Tìm chữ \"MCP server URL\" trong tài liệu của dịch vụ và dán vào ô đầu.", "Dịch vụ dùng khoá thì điền thêm tên header và giá trị, ví dụ Authorization và Bearer abc. Không thì để trống."],
        "fields": [{"key": "url", "label": "Địa chỉ MCP", "hint": "https://..."}, {"key": "header", "label": "Tên header (nếu có)", "optional": True}, {"key": "value", "label": "Giá trị header (nếu có)", "optional": True, "secret": True}],
        "warn": "Chỉ nối dịch vụ bạn tin. Tèo gửi cho họ những gì AI thấy cần."},
    "program": {
        "name": "Chương trình MCP trên máy", "icon": "🖥️", "kind": "stdio", "about": "Dành cho người rành kỹ thuật: chạy máy chủ MCP bằng một lệnh, ví dụ npx hay uvx.",
        "steps": ["Chép đúng dòng lệnh trong tài liệu của chương trình đó và dán vào ô đầu.", "Chương trình cần khoá thì điền dạng TEN=gia_tri, nhiều khoá cách nhau bằng dấu chấm phẩy."],
        "fields": [{"key": "command", "label": "Lệnh", "hint": "npx -y @modelcontextprotocol/server-memory"}, {"key": "env", "label": "Khoá và cài đặt (nếu có)", "optional": True, "secret": True}],
        "warn": "Chương trình này chạy với quyền của bạn trên máy, mức quyền của Tèo không ngăn được nó. Chỉ dùng thứ bạn tin."},
}
