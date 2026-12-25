"""Bốn kênh nhắn tin nữa: Discord, Slack, Lark (Feishu) và WhatsApp.

Ba kênh đầu giữ một kết nối WebSocket đi ra nên không cần mở cổng nào. WhatsApp thì ngược lại: Meta gọi vào địa chỉ web công khai.
Cách nói chuyện với từng dịch vụ tham khảo mã nguồn mở Javis OS (giấy phép MIT, xem GIAY-PHEP-BEN-THU-BA.md).
"""
import base64
import hashlib
import hmac
import http.client
import json
import re
import secrets
import socket
import ssl
import struct
import time
import traceback
import urllib.error
import urllib.parse
import urllib.request

import channels
import files as teo_files
from channels import CHANNELS, Bot, form_data
from connect import OPENER  # không đi theo chuyển hướng, để token không sang nơi khác

app = None  # app.py gán vào lúc nạp
AGENT = "DiscordBot (https://example.com, 1.0)"  # Discord đòi đúng kiểu tên này


def call(url, body=None, headers={}, method=None, timeout=30, raw=False):
    """Trả về (mã HTTP, dữ liệu, header). Mã 0 là không kết nối được. body: dict gửi JSON, bytes gửi nguyên."""
    head = {"User-Agent": AGENT, **headers}
    if isinstance(body, dict):
        body, head = json.dumps(body).encode(), {"Content-Type": "application/json; charset=utf-8", **head}
    try:
        try:
            r = OPENER.open(urllib.request.Request(url, body, head, method=method), timeout=timeout)
        except urllib.error.HTTPError as e:
            r = e
        with r:
            data, code, got = r.read(channels.MAX_FILE + 1), r.status, r.headers
    except (OSError, http.client.HTTPException, ValueError):
        return 0, {}, {}
    if raw:
        return code, data, got
    try:
        data = json.loads(data)
    except ValueError:
        data = {}
    return code, data if isinstance(data, dict) else {}, got


def said(code, text="", wait=None):
    """Đổi câu trả lời của dịch vụ sang dạng Bot đã quen."""
    if not code:
        return {"ok": False, "offline": True, "description": "Không kết nối được"}
    return {"ok": True} if 200 <= code < 300 and not text else {"ok": False, "error_code": code, "description": text or f"HTTP {code}", "parameters": {"retry_after": wait or 3}}


class Closed(Exception):
    def __init__(self, code=1006, why=""):
        super().__init__(why or f"đứt kết nối ({code})")
        self.code = code


class Socket:
    """WebSocket phía khách, đủ dùng cho ba kênh: chữ, nhị phân, ping, đóng."""

    def __init__(self, url):
        u = urllib.parse.urlsplit(url)
        if u.scheme != "wss" and u.hostname != "127.0.0.1":
            raise ValueError("địa chỉ kết nối không an toàn")
        self.s = socket.create_connection((u.hostname, u.port or (443 if u.scheme == "wss" else 80)), 20)
        self.buf, self.parts = b"", []
        try:
            if u.scheme == "wss":
                self.s = ssl.create_default_context().wrap_socket(self.s, server_hostname=u.hostname)
            key = base64.b64encode(secrets.token_bytes(16)).decode()
            self.s.sendall((f"GET {u.path or '/'}{'?' + u.query if u.query else ''} HTTP/1.1\r\nHost: {u.netloc}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n"
                            f"Sec-WebSocket-Key: {key}\r\nSec-WebSocket-Version: 13\r\nUser-Agent: {AGENT}\r\n\r\n").encode())
            while b"\r\n\r\n" not in self.buf:
                self.more(20)
                if len(self.buf) > 65536:
                    raise Closed(why="máy chủ trả lời lạ")
            head, self.buf = self.buf.split(b"\r\n\r\n", 1)
            want = base64.b64encode(hashlib.sha1((key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").encode()).digest())
            if b" 101 " not in head.split(b"\r\n")[0] or want not in head:
                raise Closed(why="máy chủ không nhận kết nối")
        except BaseException:
            self.s.close()
            raise

    def more(self, seconds):
        self.s.settimeout(max(seconds, 0.01))
        got = self.s.recv(65536)
        if not got:
            raise Closed()
        self.buf, self.last = self.buf + got, time.monotonic()

    def frame(self):
        """Lấy một khung ra khỏi phần đã nhận. Chưa đủ thì trả về None và giữ nguyên."""
        b = self.buf
        if len(b) < 2:
            return None
        size, at = b[1] & 127, 2
        if size > 125:
            at = 4 if size == 126 else 10
            if len(b) < at:
                return None
            size = int.from_bytes(b[2:at], "big")
        if size > 20_000_000:
            raise Closed(why="tin quá lớn")
        if len(b) < at + size:
            return None
        self.buf = b[at + size:]
        return b[0] & 15, b[0] & 128, b[at:at + size]

    def recv(self, seconds):
        """Một tin trọn vẹn, chữ là str, nhị phân là bytes. Hết giờ mà chưa có thì TimeoutError, phần đang nhận dở vẫn còn."""
        until = time.monotonic() + seconds
        while True:
            f = self.frame()
            if not f:
                if (left := until - time.monotonic()) <= 0:
                    raise TimeoutError
                self.more(left)
                continue
            op, last, data = f
            if op == 8:
                raise Closed(int.from_bytes(data[:2], "big") or 1005, data[2:].decode("utf-8", "replace"))
            if op == 9:
                self.send(data, 10)
            elif op < 8:
                self.kind = op or self.kind
                self.parts.append(data)
                if sum(map(len, self.parts)) > 20_000_000:
                    raise Closed(why="tin quá lớn")
                if last:
                    whole, self.parts = b"".join(self.parts), []
                    return whole.decode("utf-8", "replace") if self.kind == 1 else whole

    def send(self, data, op=None):
        op = op or (2 if isinstance(data, bytes) else 1)
        data = data if isinstance(data, bytes) else data.encode()
        n, mask = len(data), secrets.token_bytes(4)
        head = bytes([128 | op]) + (bytes([128 | n]) if n < 126 else b"\xfe" + struct.pack(">H", n) if n < 65536 else b"\xff" + struct.pack(">Q", n))
        pad = (mask * (n // 4 + 1))[:n]
        self.s.settimeout(30)
        self.s.sendall(head + mask + (int.from_bytes(data, "big") ^ int.from_bytes(pad, "big")).to_bytes(n, "big"))

    def close(self):
        try:
            self.s.shutdown(socket.SHUT_RDWR)
        except OSError:
            pass
        self.s.close()


class Wired(Bot):
    """Khung chung: hỏi tên bot, giữ kết nối, đứt thì nối lại với thời gian chờ tăng dần."""
    menu = None
    line = None  # kết nối đang mở
    FATAL = {}  # mã đóng kết nối mà thử lại cũng vô ích: câu báo cho người dùng

    def __init__(self, channel, token):
        self.keys, self.root = json.loads(token), CHANNELS[channel]["url"]
        super().__init__(channel, token)

    @classmethod
    def check(cls, keys):
        """Thử khoá trước khi lưu: trả về tên bot, sai thì ValueError. Mất mạng thì trả về None."""
        raise NotImplementedError

    def hello(self):
        while not self.off.is_set():
            try:
                name = self.check(self.keys)
            except ValueError as e:
                self.state, self.note = "error", str(e)
                return False
            if name is not None:
                self.name = name
                return True
            self.failed({"description": "Không kết nối được"})
        return False

    def listen(self):
        wait = 1
        while not self.off.is_set():
            began = time.monotonic()
            try:
                self.line = Socket(self.address())
                self.talk()
            except Closed as e:
                if e.code in self.FATAL:
                    self.state, self.note = "error", self.FATAL[e.code]
                    return
                self.note = f"{e}. Tèo đang nối lại."
            except OSError as e:
                self.note = f"Mất kết nối ({type(e).__name__}). Tèo đang nối lại."
            except ValueError as e:
                self.state, self.note = "error", str(e)[:300]
            finally:
                if self.line:
                    self.line.close()
            if self.off.is_set():
                return
            wait = 1 if time.monotonic() - began > 60 else min(wait * 2, 60)
            self.off.wait(wait)

    def close(self):
        if self.line:
            self.line.close()

    def alive(self):
        self.state, self.note = "on", ""

    def take(self, m):
        """Một tin lạ không được làm chết cả kênh."""
        try:
            if m and not self.off.is_set():
                if m["text"].startswith("!"):  # Slack và Discord giữ dấu / cho lệnh riêng của họ
                    m["text"] = "/" + m["text"][1:]
                self.receive(m)
        except Exception:  # noqa: BLE001
            traceback.print_exc()

    def fetch(self, f):
        """Tải file bằng token. Địa chỉ phải thuộc dịch vụ, nếu không token sẽ lộ ra ngoài."""
        code, raw, _ = call(f["url"], None, self.auth(), timeout=60, raw=True)
        if code != 200:
            raise ValueError(f"Không tải được file ({code}), gửi lại giúp Tèo.")
        return raw


def attached(files):
    """Tệp đính kèm đầu tiên, đổi sang dạng Bot đã quen."""
    if not files:
        return {}
    f = files[0]
    kind = f["type"] or ""
    voice = kind.startswith("audio/") or f.get("voice")
    return {"file": f, "voice": True, "other": "tin thoại"} if voice else {"file": f, "other": "ảnh"} if kind.startswith("image/") else {"file": f}


# ---------- Discord ----------

class Discord(Wired):
    FATAL = {4004: "Token không đúng hoặc đã bị thay. Dán lại token mới.", 4013: "Discord không nhận quyền đọc tin của bot này.", 4014: "Discord không nhận quyền đọc tin của bot này."}

    def auth(self):
        return {"Authorization": "Bot " + self.keys["token"]}

    @classmethod
    def check(cls, keys):
        code, me, _ = call(CHANNELS["discord"]["url"] + "/users/@me", None, {"Authorization": "Bot " + keys["token"]})
        if code in (401, 403):
            raise ValueError("Discord không nhận token này. Bấm Reset Token rồi chép lại.")
        return str(me.get("username") or "") if code == 200 else None

    def address(self):
        code, r, _ = call(self.root + "/gateway/bot", None, self.auth())
        if code != 200:
            raise OSError("gateway")
        self.home = r["url"]
        return (self.resume[2] if getattr(self, "resume", None) else self.home) + "/?v=10&encoding=json"

    def talk(self):
        resume, seq, beat, due, heard = getattr(self, "resume", None), None, None, time.monotonic() + 30, True
        if resume:
            seq = resume[1]
        while not self.off.is_set():
            try:
                e = json.loads(self.line.recv(max(due - time.monotonic(), 0)))
            except TimeoutError:
                if beat is None or not heard:  # máy chủ im lặng cả một nhịp: kết nối đã chết
                    raise Closed() from None
                self.line.send(json.dumps({"op": 1, "d": seq}))
                heard, due = False, time.monotonic() + beat
                continue
            op, d = e.get("op"), e.get("d")
            if op == 10:
                beat = d["heartbeat_interval"] / 1000
                due = time.monotonic() + beat * secrets.randbelow(1000) / 1000
                self.line.send(json.dumps({"op": 6, "d": {"token": self.keys["token"], "session_id": resume[0], "seq": seq}} if resume else {"op": 2, "d": {
                    "token": self.keys["token"], "intents": 1 << 0 | 1 << 12, "properties": {"os": "windows", "browser": "teo", "device": "teo"}}}))
            elif op == 11:
                heard = True
            elif op == 1:
                self.line.send(json.dumps({"op": 1, "d": seq}))
            elif op == 7:
                return
            elif op == 9:
                self.resume = None
                self.off.wait(1 + secrets.randbelow(4))
                return
            elif op == 0:
                seq = e.get("s") or seq
                if e["t"] == "READY":
                    resume = (d["session_id"], seq, d.get("resume_gateway_url") or self.home)
                    self.alive()
                elif e["t"] == "RESUMED":
                    self.alive()
                elif e["t"] == "MESSAGE_CREATE":
                    self.take(self.read(d))
                if resume:
                    self.resume = (resume[0], seq, resume[2])

    def read(self, d):
        who = d.get("author") or {}
        if d.get("guild_id") or who.get("bot") or d.get("type") not in (0, 19):  # chỉ nhận chat riêng, như các kênh khác
            return None
        files = [{"url": a["url"], "name": a["filename"], "size": a.get("size"), "type": a.get("content_type"), "voice": a.get("duration_secs")} for a in d.get("attachments") or []]
        return {"user": d["channel_id"], "name": who.get("global_name") or who.get("username") or "", "id": d["id"], "at": 0, "text": d.get("content") or "", **attached(files)}

    def post(self, user, text):
        code, r, head = call(f"{self.root}/channels/{user}/messages", {"content": text, "allowed_mentions": {"parse": []}}, self.auth())
        return said(code, r.get("message", ""), r.get("retry_after")) if code != 200 else {"ok": True}

    def show_typing(self, user):
        call(f"{self.root}/channels/{user}/typing", b"", self.auth())

    def fetch(self, f):  # link file của Discord mở được sẵn, không gửi token
        teo_files.check_public(f["url"])
        code, raw, _ = call(f["url"], timeout=60, raw=True)
        if code != 200:
            raise ValueError(f"Không tải được file ({code}), gửi lại giúp Tèo.")
        return raw

    def send_file(self, user, path):
        if path.stat().st_size > 10_000_000:
            raise ValueError("Discord chỉ nhận file dưới 10 MB")
        body, kind = form_data({"payload_json": "{}"}, "files[0]", path.name, path.read_bytes())
        code, r, _ = call(f"{self.root}/channels/{user}/messages", body, self.auth() | {"Content-Type": kind}, timeout=180)
        if code != 200:
            raise ValueError(f"Discord không nhận file: {r.get('message') or code}")


# ---------- Slack ----------

SLACK_WRONG = {"invalid_auth", "not_authed", "account_inactive", "token_revoked", "token_expired", "not_allowed_token_type"}


class Slack(Wired):
    def auth(self):
        return {"Authorization": "Bearer " + self.keys["bot"]}

    @staticmethod
    def ask(method, token, body=None, form=False):
        raw = urllib.parse.urlencode(body or {}).encode() if form else body or {}
        kind = {"Content-Type": "application/x-www-form-urlencoded"} if form else {}
        code, r, head = call(f"{CHANNELS['slack']['url']}/{method}", raw, {"Authorization": "Bearer " + token, **kind})
        return code, r, head

    @classmethod
    def check(cls, keys):
        if not keys["bot"].startswith("xoxb-") or not keys["app"].startswith("xapp-"):
            raise ValueError("Bot Token phải bắt đầu bằng xoxb-, App Token bắt đầu bằng xapp-. Xem lại có dán ngược hai ô không.")
        code, r, _ = cls.ask("auth.test", keys["bot"])
        if r.get("error") in SLACK_WRONG:
            raise ValueError("Slack không nhận Bot Token này. Cài lại app vào workspace rồi chép lại.")
        return f"{r.get('user')} · {r.get('team')}" if r.get("ok") else None

    def address(self):
        _, r, _ = self.ask("apps.connections.open", self.keys["app"])
        if not r:
            raise OSError("mất mạng")
        if not r.get("ok"):
            raise ValueError(f"Slack không cho kết nối ({r.get('error')}). Kiểm tra App Token có quyền connections:write và Socket Mode đang bật.")
        return r["url"]

    def talk(self):
        while not self.off.is_set():
            try:
                e = json.loads(self.line.recv(90))
            except TimeoutError:  # Slack ping mỗi vài giây, im hẳn là kết nối đã chết
                if time.monotonic() - self.line.last > 80:
                    raise Closed() from None
                continue
            if e.get("envelope_id"):  # phải báo đã nhận trong 3 giây, nếu không Slack gửi lại
                self.line.send(json.dumps({"envelope_id": e["envelope_id"]}))
            if e.get("type") == "hello":
                self.alive()
            elif e.get("type") == "disconnect":
                return
            elif e.get("type") == "events_api":
                self.take(self.read((e.get("payload") or {}).get("event") or {}))

    def read(self, d):
        if d.get("type") != "message" or d.get("bot_id") or d.get("subtype") not in (None, "file_share") or not d.get("user"):
            return None
        if d.get("channel_type") != "im":
            return None
        text = re.sub(r"<(?:[^<>|]+\|)?([^<>|]+)>", r"\1", d.get("text") or "")
        for a, b in (("&lt;", "<"), ("&gt;", ">"), ("&amp;", "&")):
            text = text.replace(a, b)
        files = [{"url": f["url_private_download"], "name": f.get("name") or "file.txt", "size": f.get("size"), "type": f.get("mimetype"), "voice": f.get("subtype") == "slack_audio"}
                 for f in d.get("files") or [] if f.get("url_private_download")]
        return {"user": d["channel"], "name": self.who(d["user"]), "id": f"{d['channel']}:{d['ts']}", "at": float(d["ts"]), "text": text.strip(), **attached(files)}

    def who(self, user):
        names = self.__dict__.setdefault("names", {})
        if user not in names:
            u = self.ask("users.info", self.keys["bot"], {"user": user}, form=True)[1].get("user") or {}
            names[user] = (u.get("profile") or {}).get("display_name") or u.get("real_name") or user
        return names[user]

    def post(self, user, text):
        for a, b in (("&", "&amp;"), ("<", "&lt;"), (">", "&gt;")):
            text = text.replace(a, b)
        code, r, head = self.ask("chat.postMessage", self.keys["bot"], {"channel": user, "text": text, "unfurl_links": False})
        if r.get("ok"):
            return {"ok": True}
        wait = str(head.get("Retry-After") or "")
        return said(code, str(r.get("error") or ""), int(wait) if wait.isdigit() else None)

    def fetch(self, f):
        host = urllib.parse.urlsplit(f["url"]).hostname or ""
        if host != "slack.com" and not host.endswith(".slack.com"):
            raise ValueError("File không nằm trên Slack.")
        return super().fetch(f)

    def send_file(self, user, path):
        raw = path.read_bytes()
        _, r, _ = self.ask("files.getUploadURLExternal", self.keys["bot"], {"filename": path.name, "length": len(raw)}, form=True)
        if r.get("ok") and call(r["upload_url"], raw, {"Content-Type": "application/octet-stream"}, timeout=180)[0] == 200:
            _, r, _ = self.ask("files.completeUploadExternal", self.keys["bot"], {"files": [{"id": r["file_id"], "title": path.name}], "channel_id": user})
            if r.get("ok"):
                return
        raise ValueError(f"Slack không nhận file: {r.get('error') or 'tải lên bị lỗi'}")


# ---------- Lark, Feishu ----------

def number(n):
    out = b""
    while n > 127:
        out, n = out + bytes([n & 127 | 128]), n >> 7
    return out + bytes([n])


def pack(fields):
    """Khung protobuf của Lark: danh sách (số thứ tự, giá trị), giá trị là số hoặc bytes."""
    return b"".join(number(k << 3) + number(v) if isinstance(v, int) else number(k << 3 | 2) + number(len(v)) + v for k, v in fields)


def unpack(raw):
    out, at = [], 0

    def read():
        nonlocal at
        n = shift = 0
        while True:
            b = raw[at]
            at += 1
            n |= (b & 127) << shift
            shift += 7
            if b < 128:
                return n
            if shift > 63:
                raise ValueError("khung hỏng")
    while at < len(raw):
        key = read()
        if key & 7 == 0:
            out.append((key >> 3, read()))
        elif key & 7 == 2:
            size = read()
            if at + size > len(raw):
                raise ValueError("khung hỏng")
            out.append((key >> 3, raw[at:at + size]))
            at += size
        else:
            raise ValueError("khung lạ")
    return out


class Lark(Wired):
    TOKENS = {}  # App ID -> (token, hết hạn lúc)

    @classmethod
    def home(cls, keys):
        return CHANNELS["lark"]["url"] if not keys.get("feishu") else CHANNELS["lark"]["url"].replace("open.larksuite.com", "open.feishu.cn")

    @classmethod
    def ticket(cls, keys):
        kept = cls.TOKENS.get(keys["id"] + keys["secret"])
        if not kept or kept[1] < time.time():
            code, r, _ = call(cls.home(keys) + "/open-apis/auth/v3/tenant_access_token/internal", {"app_id": keys["id"], "app_secret": keys["secret"]})
            if not code or not r:
                raise OSError("mất mạng")
            if r.get("code"):
                raise ValueError("Lark không nhận App ID hoặc App Secret này. Dùng Feishu (bản Trung Quốc) thì điền chữ feishu vào ô cuối.")
            kept = cls.TOKENS[keys["id"] + keys["secret"]] = (r["tenant_access_token"], time.time() + r.get("expire", 7200) - 300)
        return kept[0]

    @classmethod
    def check(cls, keys):
        try:
            _, r, _ = call(cls.home(keys) + "/open-apis/bot/v3/info", None, {"Authorization": "Bearer " + cls.ticket(keys)})
        except OSError:
            return None
        if r.get("code"):
            raise ValueError("App này chưa bật tính năng Bot trong Lark Developer.")
        return str((r.get("bot") or {}).get("app_name") or "") if r else None

    def auth(self):
        return {"Authorization": "Bearer " + self.ticket(self.keys)}

    def ask(self, path, body=None, headers={}, timeout=30):
        try:
            code, r, _ = call(self.home(self.keys) + "/open-apis" + path, body, self.auth() | headers, timeout=timeout)
        except (OSError, ValueError):
            return {}, {"ok": False, "offline": True, "description": "Không kết nối được Lark"}
        return r.get("data") or {}, {"ok": True} if code == 200 and not r.get("code") else said(code if code != 200 else 400, str(r.get("msg") or "lỗi không rõ")[:200])

    def address(self):
        code, r, _ = call(self.home(self.keys) + "/callback/ws/endpoint", {"AppID": self.keys["id"], "AppSecret": self.keys["secret"]}, {"locale": "zh"})
        if not r:
            raise OSError("mất mạng")
        if r.get("code") or not (r.get("data") or {}).get("URL"):
            raise ValueError(f"Lark chưa cho kết nối: {str(r.get('msg'))[:200]}")
        data = r["data"]
        self.beat = max(int((data.get("ClientConfig") or {}).get("PingInterval") or 120), 5)
        found = urllib.parse.parse_qs(urllib.parse.urlsplit(data["URL"]).query).get("service_id", ["0"])[0]
        self.service = int(found) if found.isdigit() else 0
        return data["URL"]

    def talk(self):
        self.alive()
        parts, due = {}, 0
        while not self.off.is_set():
            if time.monotonic() - self.line.last > self.beat * 3:
                raise Closed()
            if time.monotonic() >= due:
                self.line.send(pack([(1, 0), (2, 0), (3, self.service), (4, 0), (5, pack([(1, b"type"), (2, b"ping")]))]))
                due = time.monotonic() + self.beat
            try:
                raw = self.line.recv(max(due - time.monotonic(), 0.1))
            except TimeoutError:
                continue
            if not isinstance(raw, bytes):
                continue
            frame = unpack(raw)
            pairs = [dict(unpack(v)) for n, v in frame if n == 5]
            head = {h[1].decode(): h.get(2, b"").decode() for h in pairs}
            if dict(frame).get(4) != 1 or head.get("type") != "event":
                continue
            body, total = dict(frame).get(8, b""), int(head.get("sum") or 1)
            if total > 1:  # tin dài được chia thành nhiều khung
                got = parts.setdefault(head["message_id"], {})
                got[int(head["seq"])] = body
                while len(parts) > 50:
                    parts.pop(next(iter(parts)))
                if len(got) < total:
                    continue
                body = b"".join(v for _, v in sorted(parts.pop(head["message_id"]).items()))
            # Báo đã nhận bằng chính khung đó, đổi phần nội dung.
            self.line.send(pack([f for f in frame if f[0] != 8] + [(5, pack([(1, b"biz_rt"), (2, b"1")])), (8, b'{"code":200}')]))
            self.take(self.read(json.loads(body)))

    def read(self, e):
        d = e.get("event") or {}
        m, who = d.get("message") or {}, d.get("sender") or {}
        if (e.get("header") or {}).get("event_type") != "im.message.receive_v1" or m.get("chat_type") != "p2p" or who.get("sender_type") != "user":
            return None
        c, kind = json.loads(m.get("content") or "{}"), m.get("message_type")
        out = {"user": m["chat_id"], "name": "Người dùng Lark", "id": m["message_id"], "at": int(m.get("create_time") or 0) / 1000, "text": str(c.get("text") or "").strip()}
        link = lambda key, sort: f"{self.home(self.keys)}/open-apis/im/v1/messages/{m['message_id']}/resources/{urllib.parse.quote(str(c[key]), safe='')}?type={sort}"
        if kind == "post":
            rows = c.get("content") or next((v.get("content") for v in c.values() if isinstance(v, dict)), []) or []
            out["text"] = "\n".join([str(c.get("title") or "")] + ["".join(str(i.get("text") or "") for i in row) for row in rows]).strip()
        elif kind == "image":
            out |= attached([{"url": link("image_key", "image"), "name": "anh.jpg", "size": None, "type": "image/jpeg"}])
        elif kind == "audio":
            out |= attached([{"url": link("file_key", "file"), "name": "tin-thoai.ogg", "size": None, "type": "audio/ogg"}])
        elif kind == "file":
            out |= attached([{"url": link("file_key", "file"), "name": c.get("file_name") or "file.txt", "size": None, "type": ""}])
        elif kind != "text":
            out["other"] = "loại tin này"
        return out

    def message(self, user, kind, content):
        return self.ask("/im/v1/messages?receive_id_type=chat_id", {"receive_id": user, "msg_type": kind, "content": json.dumps(content, ensure_ascii=False)})[1]

    def post(self, user, text):
        return self.message(user, "text", {"text": text})

    def show_typing(self, user):
        pass  # Lark không có dòng "đang gõ"

    def send_file(self, user, path):
        raw, image = path.read_bytes(), path.suffix.lower() in (".png", ".jpg", ".jpeg", ".webp", ".gif")
        body, kind = form_data({"image_type": "message"} if image else {"file_type": "stream", "file_name": path.name}, "image" if image else "file", path.name, raw)
        data, r = self.ask("/im/v1/images" if image else "/im/v1/files", body, {"Content-Type": kind}, 180)
        if r.get("ok"):
            key = "image_key" if image else "file_key"
            r = self.message(user, "image" if image else "file", {key: data.get(key)})
        if not r.get("ok"):
            raise ValueError(f"Lark không nhận file: {r['description']}")


# ---------- WhatsApp ----------

class WhatsApp(Wired):
    def auth(self):
        return {"Authorization": "Bearer " + self.keys["token"]}

    @classmethod
    def check(cls, keys):
        if not re.fullmatch(r"\d+", keys["phone"]):
            raise ValueError("Phone number ID chỉ gồm chữ số, không phải số điện thoại.")
        code, r, _ = call(f"{CHANNELS['whatsapp']['url']}/{keys['phone']}?fields=display_phone_number,verified_name", None, {"Authorization": "Bearer " + keys["token"]})
        if code and code != 200:
            raise ValueError("WhatsApp báo: " + str((r.get("error") or {}).get("message") or code)[:200])
        return f"{r.get('verified_name', '')} {r.get('display_phone_number', '')}".strip() if code else None

    def listen(self):  # không phải đi hỏi: Meta gọi vào, xem webhook()
        self.state = "on"
        self.note = "" if app.get_set("wa-hook") else "Gửi được, nhưng chưa nhận được tin: cần địa chỉ web công khai cho Meta gọi vào."

    def word(self):
        """Mã xác minh dán vào trang của Meta, tính từ App Secret nên không cần lưu riêng."""
        return hmac.new(self.keys["secret"].encode(), b"teo-xac-minh", "sha256").hexdigest()[:24]

    def hook(self, method, query, sign, raw):
        """Trả về (mã HTTP, chữ)."""
        if method == "GET":
            if query.get("hub.mode") == "subscribe" and hmac.compare_digest(query.get("hub.verify_token", "").encode(), self.word().encode()):
                app.put_set("wa-hook", app.now())
                self.alive()
                return 200, query.get("hub.challenge", "")
            return 403, "sai mã xác minh"
        want = "sha256=" + hmac.new(self.keys["secret"].encode(), raw, "sha256").hexdigest()
        if not hmac.compare_digest(sign.encode(), want.encode()):
            return 403, "sai chữ ký"
        for entry in json.loads(raw).get("entry") or []:
            for change in entry.get("changes") or []:
                v = change.get("value") or {}
                if (v.get("metadata") or {}).get("phone_number_id") != self.keys["phone"]:
                    continue
                names = {c.get("wa_id"): (c.get("profile") or {}).get("name", "") for c in v.get("contacts") or []}
                for m in v.get("messages") or []:
                    self.take(self.read(m, names))
        return 200, "ok"

    def read(self, m, names):
        kind, user = m.get("type"), m["from"]
        self.__dict__.setdefault("last", {})[user] = m["id"]
        body = m.get(kind) if isinstance(m.get(kind), dict) else {}
        out = {"user": user, "name": names.get(user) or user, "id": m["id"], "at": int(m.get("timestamp") or 0), "text": str(body.get("body") if kind == "text" else body.get("caption") or "").strip()}
        if kind in ("image", "audio", "document"):
            out |= attached([{"id": body["id"], "name": body.get("filename") or {"image": "anh.jpg", "audio": "tin-thoai.ogg"}.get(kind, "file.txt"), "size": None, "type": body.get("mime_type")}])
        elif kind != "text":
            out["other"] = "loại tin này"
        return out

    def error(self, code, r):
        e = r.get("error") or {}
        text = {131047: "Đã quá 24 giờ từ tin cuối của người này, WhatsApp không cho gửi nữa. Họ nhắn lại thì gửi được.", 190: "Mã truy cập WhatsApp đã hết hạn, dán mã mới.",
                131030: "Số này chưa có trong danh sách số thử của app Meta."}.get(e.get("code"), str(e.get("message") or f"HTTP {code}")[:200])
        return said(code, text)

    def push(self, **body):
        code, r, _ = call(f"{self.root}/{self.keys['phone']}/messages", {"messaging_product": "whatsapp", **body}, self.auth())
        return {"ok": True} if code == 200 else self.error(code, r)

    def post(self, user, text):
        return self.push(to=user, type="text", text={"body": text})

    def show_typing(self, user):
        if last := self.__dict__.setdefault("last", {}).pop(user, None):  # dòng "đang gõ" tự tắt sau 25 giây, xin một lần là đủ
            self.push(status="read", message_id=last, typing_indicator={"type": "text"})

    def fetch(self, f):
        code, r, _ = call(f"{self.root}/{f['id']}", None, self.auth())
        host = urllib.parse.urlsplit(str(r.get("url"))).hostname or ""
        if code != 200 or not host.endswith((".fbsbx.com", ".facebook.com", ".whatsapp.net")):
            raise ValueError("Không tải được file từ WhatsApp, gửi lại giúp Tèo.")
        return super().fetch({"url": r["url"]})

    def send_file(self, user, path):
        kind = {".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".mp3": "audio/mpeg", ".ogg": "audio/ogg", ".mp4": "video/mp4", ".pdf": "application/pdf"}.get(path.suffix.lower(), "text/plain")
        body, form = form_data({"messaging_product": "whatsapp", "type": kind}, "file", path.name, path.read_bytes(), kind)
        code, r, _ = call(f"{self.root}/{self.keys['phone']}/media", body, self.auth() | {"Content-Type": form}, timeout=180)
        if code == 200:
            sort = kind.split("/")[0] if kind.split("/")[0] in ("image", "audio", "video") else "document"
            r = self.push(to=user, type=sort, **{sort: {"id": r["id"], **({"filename": path.name} if sort == "document" else {})}})
        else:
            r = self.error(code, r)
        if not r.get("ok"):
            raise ValueError(f"WhatsApp không nhận file: {r['description']}")


def webhook(method, query, sign, raw):
    bot = channels.bots.get("whatsapp")
    return bot.hook(method, query, sign, raw) if bot else (404, "kênh WhatsApp đang tắt")


secret = lambda key, label, hint="": {"key": key, "label": label, "hint": hint, "secret": True}
CHANNELS.update({
    "lark": {"name": "Lark", "url": "https://open.larksuite.com", "limit": 3800, "cls": Lark,
             "fields": [{"key": "id", "label": "App ID", "hint": "cli_..."}, secret("secret", "App Secret"), {"key": "feishu", "label": "Dùng Feishu (bản Trung Quốc) thì gõ feishu, không thì để trống", "optional": True}]},
    "discord": {"name": "Discord", "url": "https://discord.com/api/v10", "limit": 1900, "cls": Discord, "fields": [secret("token", "Bot Token")]},
    "slack": {"name": "Slack", "url": "https://slack.com/api", "limit": 3900, "cls": Slack, "fields": [secret("bot", "Bot Token", "xoxb-..."), secret("app", "App Token", "xapp-...")]},
    "whatsapp": {"name": "WhatsApp", "url": "https://graph.facebook.com/v23.0", "limit": 4000, "cls": WhatsApp,
                 "fields": [{"key": "phone", "label": "Phone number ID"}, secret("token", "Mã truy cập (System User token)"), secret("secret", "App Secret")]},
})
