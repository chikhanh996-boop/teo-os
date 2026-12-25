"""Danh mục dịch vụ Tèo nối được. Thêm dịch vụ mới thì thêm một mục ở đây.

kind: oauth (đăng nhập trên web), key (máy chủ MCP dùng khoá), rest (API, Tèo chỉ gọi GET), any (người dùng tự điền địa chỉ MCP).
steps: câu hướng dẫn, hoặc [câu, chữ trên nút, link]; {redirect} là địa chỉ quay về của Tèo.
"""
GOOGLE = "https://www.googleapis.com/auth/"
KEY = {"key": "key", "label": "Khoá (API key)", "secret": True}
JSON_FILE = {"key": "file", "label": "Đường dẫn tới file JSON của service account", "hint": r"C:\...\khoa.json"}
SERVICE_ACCOUNT = [["Trong Google Cloud, tạo một service account rồi tạo khoá dạng JSON. File khoá được tải về máy.", "Mở Service Accounts", "https://console.cloud.google.com/iam-admin/serviceaccounts"],
                   "Cất file JSON vào thư mục riêng, không gửi cho ai, rồi dán đường dẫn của nó vào ô dưới."]
RUNS = "Kết nối này tải và chạy một chương trình trên máy, với quyền của bạn. "
ZALO = "https://git.javisos.com/javis-zalo/archive/v1.16.0.tar.gz"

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
    "cloudflare": {
        "name": "Cloudflare", "icon": "", "kind": "key", "url": "https://mcp.cloudflare.com/mcp", "header": "Authorization: Bearer {key}",
        "about": "DNS, Workers, Pages, KV, R2, D1, tường lửa, thống kê lưu lượng Cloudflare. Quyền của token quyết định Tèo được làm gì.",
        "steps": [["Mở trang API Tokens của Cloudflare rồi bấm Create Token.", "Mở API Tokens", "https://dash.cloudflare.com/profile/api-tokens"],
                  "Chọn Create Custom Token. Chỉ xem thì cấp Read cho các mảng bạn dùng, và thêm Account Resources: Read.", "Không bật lọc theo IP. Chép token ngay khi hiện ra và dán vào ô dưới."],
        "fields": [KEY | {"label": "API Token"}]},
    "cloudflare-web": {
        "name": "Cloudflare (đăng nhập web)", "icon": "", "kind": "oauth", "url": "https://mcp.cloudflare.com/mcp",
        "about": "Cùng dịch vụ Cloudflare nhưng không cần tạo token: đăng nhập rồi tích quyền muốn cấp ngay trên trang của họ.",
        "steps": ["Bấm Kết nối, đăng nhập Cloudflare rồi chọn quyền muốn cấp. Chỉ muốn xem số liệu thì chỉ tích quyền đọc."]},
    "asana": {
        "name": "Asana", "icon": "", "kind": "oauth", "url": "https://mcp.asana.com/v2/mcp", "about": "Tìm việc, xem dự án, tiến độ, người phụ trách, hạn chót; tạo và cập nhật việc, bình luận trong Asana.",
        "authorize_url": "https://app.asana.com/-/oauth_authorize", "token_url": "https://app.asana.com/-/oauth_token", "scope": "", "resource": "https://mcp.asana.com/v2",
        "steps": [["Mở Developer console của Asana, bấm Create new app và chọn loại MCP app.", "Mở Asana", "https://app.asana.com/0/my-apps"],
                  "Vào mục OAuth của app, thêm địa chỉ này vào ô Redirect URL: {redirect}", "Chép Client ID và Client secret của app vào hai ô dưới rồi bấm Kết nối.", "Trang Asana mở ra, chọn workspace rồi bấm Allow."],
        "fields": [{"key": "client_id", "label": "Client ID"}, {"key": "client_secret", "label": "Client Secret", "secret": True}]},
    "maps": {
        "name": "Google Maps", "icon": "", "kind": "key", "stateless": True, "url": "https://mapstools.googleapis.com/mcp", "header": "X-Goog-Api-Key: {key}",
        "try": ["resolve_names", {"queries": [{"text": "Hoan Kiem Lake, Hanoi, Vietnam"}]}],
        "about": "Tìm quán, cửa hàng, đối thủ quanh một khu vực kèm link Maps, tính đường đi, xem thời tiết và chất lượng không khí.",
        "steps": [["Mở Google Cloud, chọn hoặc tạo một dự án đã bật thanh toán. Chưa bật thì Google không cho gọi.", "Mở Billing", "https://console.cloud.google.com/billing"],
                  ["Bật Maps Grounding Lite API cho đúng dự án đó.", "Mở trang bật API", "https://console.cloud.google.com/apis/library/mapstools.googleapis.com"],
                  ["Tạo API key, bấm vào key rồi giới hạn chỉ dùng cho Maps Grounding Lite API.", "Mở Credentials", "https://console.cloud.google.com/apis/credentials"], "Chép key (bắt đầu bằng AIza) và dán vào ô dưới."],
        "fields": [KEY | {"hint": "AIza..."}], "warn": "Google có thể tính tiền khi gọi vượt phần miễn phí."},
    "botcake": {
        "name": "Botcake", "icon": "", "kind": "rest", "about": "Khách hàng, thẻ, kịch bản và thống kê của chatbot Botcake. Chỉ xem.",
        "base": "https://botcake.io/api/public_api/v1/pages/{page_id}", "in_url": {"page_id": r"([\w-]+)"}, "key": "access-token: ", "test": "/get_list_tag", "failed": lambda d: isinstance(d, dict) and d.get("success") is False,
        "how": "GET Botcake, đường dẫn đã gồm page. /customer; /customer/<psid>; /customer/<psid>/customer_fields; /custom_fields; /get_list_tag; /get_tag_statistic; /flows; /flows/<flow_id>/statistics; /keywords; /sequences/; /message_templates.",
        "steps": [["Mở Botcake → Cấu hình → Tích hợp → Public API → Tạo API Key.", "Xem hướng dẫn", "https://docs.pancake.biz/botcake/st-f2/st-p10/st-s2?lang=vi"], "Chép Page ID và khoá vào hai ô dưới. Tạo lại khoá thì kết nối cũ mất hiệu lực."],
        "fields": [{"key": "page_id", "label": "Page ID"}, KEY]},
    "api": {
        "name": "API tuỳ chỉnh (API key)", "icon": "", "kind": "rest", "about": "Nối dịch vụ có REST API mà chưa có thẻ riêng: bán hàng, vận chuyển, hoá đơn... Tèo chỉ đọc (GET), không sửa.",
        "key": "Authorization: Bearer ", "test": "",
        "how": "GET REST API người dùng tự nối.",
        "steps": ["Mở tài liệu API của dịch vụ, tìm địa chỉ gốc (base URL) và tạo một API key.", "Xem tài liệu nói khoá gửi kiểu nào. Kiểu Authorization: Bearer thì để trống ô Cách gửi khoá. Kiểu khác ghi dạng X-API-Key: {key} hoặc ?api_key={key}.",
                  "Ghi vài đường dẫn hay dùng vào ô ghi chú để Tèo gọi đúng ngay."],
        "fields": [{"key": "url", "label": "Địa chỉ gốc", "hint": "https://api.dichvu.com/v1"}, KEY, {"key": "style", "label": "Cách gửi khoá (nếu khác)", "hint": "X-API-Key: {key}", "optional": True},
                   {"key": "notes", "label": "Ghi chú đường dẫn hay dùng", "hint": "/orders?from=YYYY-MM-DD: đơn hàng", "optional": True}],
        "warn": "Chỉ nối dịch vụ bạn tin. Lúc nối Tèo chưa thử khoá, hãy nhờ Tèo đọc thử một mục ngay sau đó."},
    "search-console": {
        "name": "Google Search Console", "icon": "", "kind": "stdio", "command": "npx -y mcp-server-gsc@latest", "set": {}, "env": {"file": "GOOGLE_APPLICATION_CREDENTIALS"},
        "about": "Khách tìm từ khoá gì ra trang web của bạn, lượt hiển thị, lượt bấm, trang nào nhiều người xem.",
        "steps": [SERVICE_ACCOUNT[0], "Bật Search Console API trong cùng dự án.", "Vào Search Console → Cài đặt → Người dùng và quyền, thêm email của service account.", SERVICE_ACCOUNT[1]], "fields": [JSON_FILE], "warn": RUNS + "Cần Node.js."},
    "analytics": {
        "name": "Google Analytics (GA4)", "icon": "", "kind": "stdio", "command": "uvx analytics-mcp@latest", "set": {}, "env": {"file": "GOOGLE_APPLICATION_CREDENTIALS", "project": "GOOGLE_PROJECT_ID"},
        "about": "Lượt truy cập, nguồn khách, chiến dịch, sự kiện, chuyển đổi và báo cáo thời gian thực của trang web. Chỉ xem.",
        "steps": [SERVICE_ACCOUNT[0], "Bật cả hai: Google Analytics Data API và Google Analytics Admin API.", "Trong Google Analytics, thêm email của service account vào quyền truy cập property với vai trò Người xem.", SERVICE_ACCOUNT[1]],
        "fields": [JSON_FILE, {"key": "project", "label": "Project ID trên Google Cloud", "hint": "ten-du-an-123456"}], "warn": RUNS + "Cần uv."},
    "google-tag-manager": {
        "name": "Google Tag Manager", "icon": "", "kind": "oauth", "command": "npx -y google-tag-manager-mcp-server@latest", "login_env": ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "GOOGLE_REFRESH_TOKEN"],
        "about": "Xem, thêm, sửa thẻ, trình kích hoạt, biến và xuất bản container Google Tag Manager của trang web.",
        "authorize_url": "https://accounts.google.com/o/oauth2/v2/auth", "token_url": "https://oauth2.googleapis.com/token", "extra": {"access_type": "offline", "prompt": "consent"},
        "scope": " ".join(["openid", "email"] + [GOOGLE + "tagmanager." + s for s in ("readonly", "edit.containers", "edit.containerversions", "delete.containers", "publish")]),
        "steps": [["Đã làm thẻ Google rồi thì dùng lại đúng dự án, Client ID và Client Secret đó. Bật Tag Manager API trong dự án.", "Bật Tag Manager API", "https://console.cloud.google.com/apis/library/tagmanager.googleapis.com"],
                  "Chưa có thì làm theo các bước tạo OAuth client ở thẻ Google, loại Ứng dụng web.", "Địa chỉ quay về phải có trong client: {redirect}",
                  "Bấm Kết nối, đăng nhập đúng tài khoản có quyền trong Tag Manager và tick hết các ô."],
        "fields": [{"key": "client_id", "label": "OAuth Client ID", "hint": "xxxx.apps.googleusercontent.com", "secret": False}, {"key": "client_secret", "label": "OAuth Client Secret", "hint": "GOCSPX-..."}],
        "warn": RUNS + "Cần Node.js 20 trở lên."},
    "google-ads": {
        "name": "Google Ads", "icon": "", "kind": "stdio", "command": "uvx google-ads-mcp@latest", "set": {}, "env": {"file": "GOOGLE_APPLICATION_CREDENTIALS", "developer": "GOOGLE_ADS_DEVELOPER_TOKEN", "manager": "GOOGLE_ADS_LOGIN_CUSTOMER_ID"},
        "about": "Chiến dịch, chi phí, chuyển đổi, từ khoá Google Ads qua chương trình chính thức của Google.",
        "steps": [SERVICE_ACCOUNT[0], ["Bật Google Ads API, rồi bấm Apply for access để lên mức Explorer. Mức mặc định chỉ đọc được tài khoản thử.", "Mở Google Ads API", "https://console.cloud.google.com/google/ads-apis/overview"],
                  "Trong Google Ads → Quản trị → Quyền truy cập, thêm email của service account.", SERVICE_ACCOUNT[1]],
        "fields": [JSON_FILE, {"key": "developer", "label": "Developer token (nếu có)", "optional": True, "secret": True}, {"key": "manager", "label": "ID tài khoản quản lý (nếu có)", "hint": "1234567890", "optional": True}], "warn": RUNS + "Cần uv."},
    "zalo": {
        "name": "Zalo Agent", "icon": "", "kind": "stdio", "command": "npx -y --prefer-offline " + ZALO + " mcp start", "set": {}, "env": {},
        "about": "Đọc tin, tìm cuộc chat, xem thành viên nhóm và gửi tin bằng tài khoản Zalo cá nhân của bạn, đăng nhập bằng quét mã QR.",
        "steps": ["Mở cửa sổ lệnh (trang Nâng cao, hoặc PowerShell của Windows) và chạy: npx -y --prefer-offline " + ZALO + " login", "Mã QR hiện ra. Mở Zalo trên điện thoại, bấm biểu tượng quét mã và quét.", "Quay lại đây bấm Kết nối."],
        "warn": "Đây không phải cách chính thức của Zalo, tài khoản có thể bị khoá. Nên dùng Zalo phụ. " + RUNS + "Cần Node.js 20 trở lên."},
    "notebooklm": {
        "name": "Google NotebookLM", "icon": "", "kind": "stdio", "command": "uvx --from notebooklm-py[mcp]@latest notebooklm-mcp", "set": {}, "env": {"auth": "NOTEBOOKLM_AUTH_JSON"},
        "about": "Xem sổ, đọc nguồn, hỏi đáp trong sổ, thêm nguồn và tạo tóm tắt trên NotebookLM.",
        "steps": ["Mở cửa sổ lệnh và chạy: uvx --from \"notebooklm-py[browser]\" notebooklm login", "Đăng nhập Google trong trình duyệt hiện ra và mở NotebookLM một lần.",
                  "Mở file .notebooklm\\profiles\\default\\storage_state.json trong thư mục người dùng của bạn, chép toàn bộ nội dung và dán vào ô dưới."],
        "fields": [{"key": "auth", "label": "Nội dung storage_state.json", "secret": True}], "warn": "Nội dung này tương đương phiên đăng nhập Google của bạn, đừng gửi cho ai. NotebookLM chưa có cách nối chính thức. " + RUNS + "Cần uv."},
}

# Thẻ trỏ về dịch vụ có sẵn, và thẻ của Javis mà Tèo chưa nối được (no nói rõ vì sao).
G = "Nằm trong thẻ Google của Tèo: đăng nhập một lần dùng được cả Gmail, Lịch, Drive, Docs, Sheets và Tasks."
OTHERS = [
    {"id": "gmail", "name": "Gmail", "about": "Đọc và tìm thư, soạn nháp, gắn nhãn. " + G, "same": "google"},
    {"id": "google-calendar", "name": "Google Calendar", "about": "Xem lịch, tìm chỗ trống, tạo và sửa sự kiện. " + G, "same": "google"},
    {"id": "google-sheets", "name": "Google Sheets", "about": "Đọc và ghi bảng tính. " + G, "same": "google"},
    {"id": "google-tasks", "name": "Google Tasks", "about": "Xem, thêm, đặt hạn và đánh dấu việc xong. " + G, "same": "google"},
    {"id": "fanpage", "name": "Kết nối Meta (Fanpage)", "about": "Bot trả lời tin nhắn Fanpage và hòm thư khách.", "page": "customers"},
    {"id": "substack", "name": "Substack", "about": "Soạn và đăng bài trên Substack.", "no": "Substack chưa có cách nối chính thức, phải mượn phiên đăng nhập trong trình duyệt. Tèo chưa làm."},
    {"id": "google-keep", "name": "Google Keep", "about": "Đọc và sửa ghi chú Google Keep.", "no": "Keep chưa có cách nối chính thức, phải đưa chìa khoá toàn quyền tài khoản Google. Tèo chưa làm vì quá rủi ro."},
]

# id: (nhóm, logo trong static/logos hoặc tên biểu tượng Lucide)
LOOK = {
    "google": ("Văn phòng", "google-workspace.svg"), "gmail": ("Văn phòng", "gmail.webp"), "google-calendar": ("Văn phòng", "google-calendar.png"), "google-sheets": ("Văn phòng", "google-sheets.png"),
    "google-tasks": ("Văn phòng", "list-todo"), "google-keep": ("Văn phòng", "notebook"), "notebooklm": ("Văn phòng", "notebook"), "asana": ("Văn phòng", "asana.svg"), "notion": ("Văn phòng", "notebook"),
    "canva": ("Marketing", "palette"), "substack": ("Marketing", "substack.svg"), "maps": ("Marketing", "map-pin"), "analytics": ("Marketing", "chart-column"), "google-tag-manager": ("Marketing", "tag"), "search-console": ("Marketing", "search"),
    "composio": ("Kho ứng dụng", "puzzle"), "cloudflare": ("Lập trình", "cloudflare.jpg"), "cloudflare-web": ("Lập trình", "cloudflare.jpg"), "program": ("Lập trình", "terminal"),
    "zalo": ("Nhắn tin", "zalo.png"), "botcake": ("Nhắn tin", "botcake.png"), "fanpage": ("Nhắn tin", "meta.png"),
    "shopify": ("Bán hàng", "shopify.svg"), "pancake": ("Bán hàng", "pancake-pos.png"),
    "meta": ("Quảng cáo", "meta-ads.webp"), "tiktok": ("Quảng cáo", "tiktok-ads.webp"), "google-ads": ("Quảng cáo", "google-ads.webp"),
    "other": ("Khác", "plug"), "api": ("Khác", "key-round"),
}
