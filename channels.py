"""Nhắn tin với Tèo qua Telegram và Zalo Bot (kênh khác nằm ở channels_more.py). Tèo tự đi hỏi tin mới nên không cần mở cổng nào ra Internet."""
import collections
import http.client
import json
import re
import secrets
import threading
import time
import traceback
import urllib.error
import urllib.request
import uuid
from datetime import datetime
from pathlib import Path

import files

app = None  # app.py gán vào lúc nạp

SCHEMA = """
CREATE TABLE IF NOT EXISTS people(id INTEGER PRIMARY KEY, channel TEXT NOT NULL, user TEXT NOT NULL, name TEXT DEFAULT '', code TEXT DEFAULT '',
  allowed INTEGER DEFAULT 0, alerts INTEGER DEFAULT 0, created TEXT NOT NULL, UNIQUE(channel,user));
"""
CHANNELS = {
    "telegram": {"name": "Telegram", "url": "https://api.telegram.org", "limit": 4096},
    "zalo": {"name": "Zalo Bot", "url": "https://bot-api.zaloplatforms.com", "limit": 2000},
}
LOCAL_ONLY = {"channel", "person", "channel-tools"}  # ai được nhắn với Tèo chỉ đổi được khi ngồi trước máy tính
MAX_FILE = 20_000_000
WAIT = 25  # giây chờ tin mỗi lượt hỏi
ZALO_FILES = {".pdf", ".doc", ".docx", ".xls", ".xlsx", ".ppt", ".pptx", ".rtf", ".txt", ".csv", ".zip", ".png", ".jpg", ".jpeg", ".gif", ".webp", ".mp3", ".m4a", ".aac", ".wav", ".mp4", ".mov"}
HELP = """Tèo đây! Cứ nhắn như chat bình thường, gửi ảnh, tin thoại, file văn bản, Word, Excel hay PDF cũng được. Lệnh nhanh:
/new - bắt đầu cuộc chat mới
/stop - dừng câu đang làm
/status - xem Tèo đang thế nào
/model - xem hoặc đổi bộ não AI
/note nội dung - lưu ghi chú"""
MENU = [("new", "Cuộc chat mới"), ("stop", "Dừng câu đang làm"), ("status", "Xem trạng thái"), ("model", "Đổi bộ não AI"), ("note", "Lưu ghi chú"), ("help", "Hướng dẫn")]

bots, lock = {}, threading.Lock()


# ---------- Gọi máy chủ Telegram, Zalo ----------

def request(req, timeout):
    """Luôn trả về dict kiểu {"ok":..., "result":...}; lỗi mạng có thêm "offline". Không để lộ token trong câu lỗi."""
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            data = json.load(r)
    except urllib.error.HTTPError as e:
        try:
            data = json.loads(e.read())
        except (ValueError, OSError, http.client.HTTPException):
            data = None
        if not isinstance(data, dict):
            data = {"ok": False, "error_code": e.code, "description": f"HTTP {e.code}"}
    except (OSError, http.client.HTTPException, ValueError) as e:
        return {"ok": False, "offline": True, "description": f"Không kết nối được ({type(e).__name__})"}
    return data if isinstance(data, dict) else {"ok": False, "description": "Câu trả lời lạ"}


def api(channel, token, method, within=30, **params):
    return request(urllib.request.Request(f"{CHANNELS[channel]['url']}/bot{token}/{method}", json.dumps(params).encode(), {"Content-Type": "application/json"}), within)


def form_data(fields, field, name, raw, kind="application/octet-stream"):
    """Gói một file kèm vài ô chữ theo kiểu multipart. Trả về (nội dung, Content-Type)."""
    mark = uuid.uuid4().hex
    name = re.sub(r'["\r\n]', "_", name)
    body = b"".join(f'--{mark}\r\nContent-Disposition: form-data; name="{k}"\r\n\r\n{v}\r\n'.encode() for k, v in fields.items())
    body += f'--{mark}\r\nContent-Disposition: form-data; name="{field}"; filename="{name}"\r\nContent-Type: {kind}\r\n\r\n'.encode() + raw + f"\r\n--{mark}--\r\n".encode()
    return body, f"multipart/form-data; boundary={mark}"


def upload(channel, token, method, fields, field, name, raw):
    body, kind = form_data(fields, field, name, raw)
    return request(urllib.request.Request(f"{CHANNELS[channel]['url']}/bot{token}/{method}", body, {"Content-Type": kind}), 180)


def plain(text):
    """Hai app này hiện chữ thường, nên bỏ các dấu markdown."""
    text = re.sub(r"^\[chọn: (.+)\]$", lambda m: "Trả lời bằng số hoặc gõ lại:\n" + "\n".join(f"{i}. {o}" for i, o in enumerate(m[1].split(" | "), 1)), text, flags=re.M)
    text = re.sub(r"^```\w*\n?", "", text, flags=re.M)
    text = re.sub(r"^#{1,6} +", "", text, flags=re.M)
    text = re.sub(r"\*\*(.+?)\*\*", r"\1", text)
    text = re.sub(r"^_\((.+)\)_$", r"(\1)", text, flags=re.M)
    return re.sub(r"^(\s*)[-*] ", r"\1• ", text, flags=re.M).strip()


def split(text, limit):
    """Cắt ở chỗ xuống dòng hoặc dấu cách. Đếm kiểu UTF-16 như Telegram: một emoji tính là 2."""
    out = []
    while text:
        size, end = 0, len(text)
        for i, c in enumerate(text):
            size += 2 if ord(c) > 0xFFFF else 1
            if size > limit:
                end = i
                break
        if end < len(text):
            cut = max(text.rfind("\n", 0, end), text.rfind(" ", 0, end))
            end = cut if cut > end // 2 else end
        out.append(text[:end].rstrip())
        text = text[end:].lstrip()
    return [t for t in out if t]


# ---------- Bot ----------

class Bot:
    menu = MENU

    def __init__(self, channel, token):
        self.channel, self.token = channel, token
        self.off = threading.Event()
        self.limit = CHANNELS.get(channel, {"limit": 2000})["limit"]
        self.state, self.note, self.trouble, self.name = "starting", "", "", ""
        self.seen = collections.deque(maxlen=500)
        self.lines, self.running, self.told = {}, {}, {}  # người -> tin đang chờ, cờ dừng của câu đang làm, lần cuối gửi mã
        threading.Thread(target=self.run, daemon=True).start()

    def api(self, method, within=30, **params):
        return api(self.channel, self.token, method, within, **params)

    def run(self):
        try:
            if self.hello():
                self.listen()
        except Exception:  # noqa: BLE001 - phải hiện ra trên trang Kênh Admin chứ không chết lặng
            traceback.print_exc()
            self.state, self.note = "error", "Lỗi trong app, tắt rồi bật lại kênh"

    def hello(self):
        while not self.off.is_set():
            r = self.api("getMe")
            if r.get("ok"):
                me = r.get("result") or {}
                self.name = str(me.get("username") or me.get("display_name") or me.get("account_name") or "")
                if self.channel == "telegram" and self.menu:
                    self.api("setMyCommands", commands=[{"command": c, "description": d} for c, d in self.menu])
                return True
            if self.failed(r):
                return False
        return False

    def failed(self, r):
        """Ghi lại lỗi rồi nghỉ. Trả về True khi token hỏng, thử lại cũng vô ích."""
        code = r.get("error_code")
        if code in (401, 404):
            self.state, self.note = "error", "Token không đúng hoặc đã bị thay. Dán lại token mới."
            return True
        pause = 10
        if code == 409:
            self.note = "Bot này đang được một app khác dùng. Mỗi app cần một bot riêng: tạo bot mới cho Tèo, hoặc tắt bot ở app kia."
        elif code == 429:
            pause = min(int((r.get("parameters") or {}).get("retry_after") or 60), 600)
            self.note = "Bị giới hạn tạm thời, Tèo sẽ tự thử lại."
        else:
            self.note = str(r.get("description") or "Lỗi không rõ")[:200] + ". Tèo sẽ tự thử lại."
        self.state = "error"
        self.off.wait(pause)
        return False

    def listen(self):
        offset = 0
        while not self.off.is_set():
            began = time.monotonic()
            if self.channel == "telegram":
                r = self.api("getUpdates", WAIT + 15, timeout=WAIT, offset=offset, allowed_updates=["message"])
            else:
                r = self.api("getUpdates", WAIT + 15, timeout=str(WAIT))
            if self.off.is_set():
                return
            idle = r.get("error_code") == 408  # Zalo báo "hết giờ chờ" khi không có tin, không phải lỗi
            if not r.get("ok") and not idle:
                if self.failed(r):
                    return
                continue
            self.state, self.note = "on", ""
            result = r.get("result") or []
            events = result if isinstance(result, list) else [result]
            for e in events:
                if not isinstance(e, dict):
                    continue
                if self.channel == "telegram":
                    offset = max(offset, e.get("update_id", 0) + 1)
                try:
                    if m := (read_telegram if self.channel == "telegram" else read_zalo)(e):
                        self.receive(m)
                except Exception:  # noqa: BLE001 - một tin lạ không được làm chết cả kênh
                    traceback.print_exc()
            if not events and time.monotonic() - began < 1:  # máy chủ trả lời ngay mà không có gì: đừng hỏi dồn dập
                self.off.wait(1)

    # ----- Nhận tin -----

    def receive(self, m):
        if m.get("crowd") or m["id"] in self.seen:  # trong nhóm thì ai cũng ra lệnh được
            return
        self.seen.append(m["id"])
        p = person(self.channel, m["user"], m["name"])
        if not p["allowed"]:
            if time.monotonic() - self.told.get(p["id"], -99) > 60:  # người lạ nhắn dồn cũng chỉ nhận một câu mỗi phút
                self.told[p["id"]] = time.monotonic()
                self.send(p["user"], f"Mã ghép nối của bạn: {p['code']}\n\nTrên máy tính, mở Tèo OS, vào trang Kênh Admin, thấy đúng mã này thì bấm Cho phép. Sau đó nhắn lại nhé.")
            return
        word = m["text"].split(None, 1)[0].split("@")[0].lower() if m["text"] else ""
        if word == "/stop":
            with lock:
                waiting, flag = self.lines.pop(p["id"], None), self.running.pop(p["id"], None)
            if flag:
                flag.set()
            return self.send(p["user"], "⏹ Đã dừng." if flag or waiting else "Tèo có đang làm gì đâu.")
        with lock:
            line = self.lines.get(p["id"])
            if fresh := line is None:
                line = self.lines[p["id"]] = collections.deque()
            full = len(line) >= 10
            if not full:
                line.append(m)
        if full:
            return self.send(p["user"], "Nhiều tin quá, Tèo chưa nhận tin vừa rồi. Chờ xong rồi gửi lại, hoặc gõ /stop.")
        if fresh:
            threading.Thread(target=self.serve, args=(p["id"], line), daemon=True).start()
        else:
            self.send(p["user"], "⏳ Tèo đang làm câu trước, xong sẽ tới câu này. Gõ /stop để dừng.")

    def serve(self, person_id, line):
        """Làm lần lượt từng tin của một người. /stop gỡ hàng này đi nên luồng cũ tự nghỉ."""
        while True:
            with lock:
                if self.lines.get(person_id) is not line:
                    return
                if not line or self.off.is_set():
                    del self.lines[person_id]
                    return
                m, flag = line.popleft(), threading.Event()
                self.running[person_id] = flag
            p = app.one("SELECT * FROM people WHERE id=? AND allowed=1", person_id)  # có thể vừa bị gỡ quyền
            try:
                if p:
                    self.answer(p, m, flag)
            except Exception as e:  # noqa: BLE001 - người nhắn phải luôn biết là hỏng
                if not isinstance(e, (app.BrainError, ValueError)):
                    traceback.print_exc()
                self.send(m["user"], f"⚠️ {e}")
            finally:
                with lock:
                    if self.running.get(person_id) is flag:
                        del self.running[person_id]

    def answer(self, p, m, flag):
        text = m["text"]
        if m.get("other") and not m.get("file"):
            return self.send(p["user"], f"Tèo chưa xem được {m['other']}. Bạn gõ chữ, gửi ảnh, tin thoại hoặc file nhé.")
        if m.get("voice"):
            heard = app.media.hear_raw(self.download(m["file"]))
            if not heard:
                return self.send(p["user"], "Tèo không nghe ra chữ nào, bạn nói lại giúp nhé.")
            self.send(p["user"], f"🎤 Tèo nghe: {heard}")
            text = f"{text}\n{heard}".strip()
        elif m.get("file"):
            path = files.save_upload(app.folder(), m["file"]["name"], self.download(m["file"]))
            text = f"{text or ('Xem ảnh này giúp mình.' if m.get('other') else 'Đọc file này rồi tóm tắt giúp mình.')}\n[file: {path}]"
        if not text:
            return None
        if reply := self.command(p, text):
            return self.send(p["user"], reply)
        if late := m["at"] and time.time() - m["at"] > 600:
            text = f"(Tin gửi lúc {datetime.fromtimestamp(m['at']):%H:%M %d/%m}, lúc đó Tèo chưa trả lời được)\n{text}"
        chat_id = current_chat(p)
        note = None
        if self.channel == "telegram":
            note = (self.api("sendMessage", chat_id=p["user"], text="🤔 Tèo đang nghĩ...", disable_notification=True).get("result") or {}).get("message_id")
        done = threading.Event()
        threading.Thread(target=self.typing, args=(p["user"], done), daemon=True).start()
        final, shown, trail = "", time.monotonic(), []
        try:
            for event in app.chat_turn(chat_id, text, flag.is_set):
                if "error" in event:
                    final = "⚠️ " + event["error"]
                elif "done" in event:
                    final = event["done"]
                if "step" in event and event["step"] not in trail:
                    trail.append(event["step"])
                if note and "step" in event and time.monotonic() - shown > 2.5:  # Telegram chặn nếu sửa tin quá dày
                    shown = time.monotonic()
                    self.api("editMessageText", chat_id=p["user"], message_id=note, text="⏳ " + plain(event["step"])[:300])
        finally:
            done.set()
            if note:
                self.api("deleteMessage", chat_id=p["user"], message_id=note)
        if final and not flag.is_set():
            if trail and app.get_set("show_tools"):
                final += "\n\nĐã dùng:\n" + "\n".join("- " + t[:100] for t in trail[-8:])
            self.deliver(p["user"], ("(Trả lời tin cũ)\n" if late else "") + final)
        return None

    def command(self, p, text):
        """Trả về câu đáp nếu là lệnh nhanh; None thì đưa cho AI (kể cả /ten-skill)."""
        word, _, rest = text.partition(" ")
        word, rest = word.split("@")[0].lower(), rest.strip()
        if word in ("/start", "/help"):
            return HELP
        if word in ("/new", "/reset"):
            new_chat(p)
            return "🆕 Cuộc chat mới. Tèo nghe đây."
        if word in ("/note", "/notes"):
            if not rest:
                return "Gõ nội dung sau lệnh, ví dụ: /note ý tưởng phim con khỉ"
            app.insert("notes", {"title": rest.splitlines()[0][:80], "body": rest})
            return "📝 Đã lưu ghi chú."
        if word == "/status":
            brain, board = app.current_brain(), app.one("SELECT COALESCE(SUM(status='running'),0) AS r, COALESCE(SUM(status='queued'),0) AS q FROM jobs")
            return f"✅ Tèo đang chạy\nBộ não: {app.BRAINS[brain]['name']} {app.model_of(brain)}\nViệc nền: {board['r']} đang làm, {board['q']} đang chờ"
        if word == "/model":
            ready = [b for b in app.BRAINS if app.ready(b)]
            if not rest:
                return "Đang dùng: " + app.current_brain() + "\nĐổi bằng cách nhắn:\n" + "\n".join(f"/model {b}" for b in ready)
            if rest.lower() not in ready:
                return "Không có hoặc chưa có key cho bộ não này. Dùng được: " + ", ".join(ready)
            app.put_set("brain", rest.lower())
            return f"🧠 Đã đổi sang {app.BRAINS[rest.lower()]['name']}."
        return None

    def typing(self, user, done):
        while not done.is_set():
            self.show_typing(user)
            done.wait(4.5)

    def show_typing(self, user):
        self.api("sendChatAction", chat_id=user, action="typing")

    def download(self, f):
        if (f["size"] or 0) > MAX_FILE:
            raise ValueError("File quá 20 MB, bot không tải về được.")
        if Path(f["name"]).suffix.lower() not in files.READABLE | set(files.MEDIA):
            raise ValueError(files.CAN_TAKE + ".")
        raw = self.fetch(f)
        if len(raw) > MAX_FILE:
            raise ValueError("File quá 20 MB, bot không tải về được.")
        return raw

    def fetch(self, f):
        url = f.get("url")
        if self.channel == "telegram":
            path = (self.api("getFile", file_id=f["id"]).get("result") or {}).get("file_path")
            if not path:
                raise ValueError("Không tải được file từ Telegram, gửi lại giúp Tèo.")
            url = f"{CHANNELS['telegram']['url']}/file/bot{self.token}/{path}"
        else:
            files.check_public(url)
        try:
            with urllib.request.urlopen(url, timeout=60) as r:
                return r.read(MAX_FILE + 1)
        except (OSError, http.client.HTTPException, ValueError):  # câu lỗi gốc có thể chứa token
            raise ValueError("Không tải được file, gửi lại giúp Tèo.") from None

    # ----- Gửi tin -----

    def post(self, user, text):
        return self.api("sendMessage", chat_id=user, text=text)

    def close(self):
        """Kênh giữ kết nối mở thì đóng ngay ở đây."""

    def send(self, user, text):
        for piece in split(plain(text), self.limit):
            for attempt in range(3):
                r = self.post(user, piece)
                if r.get("ok"):
                    self.trouble = ""
                    break
                if r.get("error_code") == 429 and self.channel == "zalo":
                    self.trouble = "Zalo báo bot đã hết hạn mức tin nhắn của tháng."
                    return r
                if attempt == 2 or not (r.get("offline") or r.get("error_code") in (429, 500, 502, 503)):
                    self.trouble = "Có tin chưa gửi được: " + str(r.get("description"))[:200]
                    return r
                self.off.wait(min(float((r.get("parameters") or {}).get("retry_after") or 3), 60))
        return {"ok": True}

    def deliver(self, user, text):
        """Gửi câu trả lời cho chủ, kèm ảnh và tin thoại nằm trong đó. Bot trả lời khách không dùng hàm này."""
        media = list(dict.fromkeys(app.media.EMBED.findall(text)))[:8]
        r = self.send(user, app.media.EMBED.sub("", text))
        for rel in media:
            try:
                path = files.safe_path(app.folder(), rel)
                if path.is_file():
                    self.send_file(user, path)
            except (ValueError, OSError) as e:
                self.send(user, f"⚠️ Chưa gửi được {rel}: {e}")
        return r

    def send_file(self, user, path):
        raw, name = path.read_bytes(), path.name
        if len(raw) > 50_000_000:
            raise ValueError("file quá 50 MB")
        if self.channel == "zalo" and path.suffix.lower() not in ZALO_FILES:
            name += ".txt"  # Zalo không nhận .md, .srt, .json
        method, field = ("sendDocument", "document") if self.channel == "telegram" else ("sendFile", "file")
        kind = path.suffix.lower()
        if kind in files.IMAGES and kind != ".gif" and len(raw) < 10_000_000:
            method, field = "sendPhoto", "photo"
        elif kind in (".mp3", ".ogg", ".oga", ".m4a") and self.channel == "telegram":
            method, field = "sendVoice", "voice"
        elif kind == ".aac" and self.channel == "zalo":  # tin thoại Zalo chỉ nhận đuôi này
            method, field = "sendVoice", "voice"
        r = upload(self.channel, self.token, method, {"chat_id": user}, field, name, raw)
        if not r.get("ok"):
            raise ValueError(f"{CHANNELS[self.channel]['name']} không nhận file: {r.get('description')}")


def read_telegram(e):
    m = e.get("message") or {}
    chat, who = m.get("chat") or {}, m.get("from") or {}
    if chat.get("type") != "private" or who.get("is_bot"):  # trong nhóm thì ai cũng ra lệnh được, nên chỉ nhận chat riêng
        return None
    out = {"user": str(chat["id"]), "name": " ".join(filter(None, [who.get("first_name"), who.get("last_name")])), "id": m["message_id"],
           "at": m.get("date") or 0, "text": (m.get("text") or m.get("caption") or "").strip()}
    out["id"] = f"{out['user']}:{out['id']}"  # Telegram đánh số tin riêng theo từng cuộc chat
    if d := m.get("document"):
        out["file"] = {"id": d["file_id"], "name": d.get("file_name") or "file.txt", "size": d.get("file_size")}
    elif not m.get("text"):
        out["other"] = "ảnh" if m.get("photo") else "tin thoại" if m.get("voice") or m.get("audio") else "video" if m.get("video") or m.get("video_note") else "loại tin này"
        big = (m.get("photo") or [{}])[-1]  # Telegram xếp từ nhỏ tới lớn
        if big.get("file_id"):
            out["file"] = {"id": big["file_id"], "name": "anh.jpg", "size": big.get("file_size")}
        elif (d := m.get("voice") or m.get("audio") or {}).get("file_id"):
            out["voice"], out["file"] = True, {"id": d["file_id"], "name": "tin-thoai.ogg", "size": d.get("file_size")}
    return out


def read_zalo(e):
    m, kind = e.get("message") or {}, str(e.get("event_name"))
    chat, who = m.get("chat") or {}, m.get("from") or {}
    crowd = str(chat.get("chat_type")).upper().startswith("GROUP")
    if not chat.get("id") or not crowd and chat.get("chat_type") != "PRIVATE" or who.get("is_bot"):
        return None
    out = {"user": str(chat["id"]), "name": str(who.get("display_name") or ""), "crowd": crowd, "title": str(chat.get("name") or chat.get("title") or ""), "id": m.get("message_id"), "at": (m.get("date") or 0) / 1000,
           "text": str(m.get("text") or m.get("caption") or "").strip()}
    if kind == "message.link.received" and m.get("link_url"):
        if m["link_url"] not in out["text"]:
            out["text"] = f"{out['text']}\n{m['link_url']}".strip()
    elif kind == "message.file.received" and m.get("file_url"):
        out["file"] = {"url": m["file_url"], "name": m.get("file_name") or "file.txt", "size": m.get("file_size")}
    elif kind != "message.text.received":
        out["other"] = {"message.image.received": "ảnh", "message.voice.received": "tin thoại", "message.sticker.received": "sticker"}.get(kind, "loại tin này")
        # Tài liệu Zalo không ghi tên trường của ảnh và tin thoại nên thử các tên thường gặp.
        names = {"message.image.received": ("photo_url", "photo", "image_url", "url"), "message.voice.received": ("voice_url", "voice", "audio_url", "url")}.get(kind, ())
        if link := next((m[n] for n in names if isinstance(m.get(n), str) and m[n].startswith("https://")), None):
            voice = kind == "message.voice.received"
            out["voice"], out["file"] = voice, {"url": link, "name": "tin-thoai.ogg" if voice else "anh.jpg", "size": None}
    return out


# ---------- Người được nhắn ----------

def person(channel, user, name):
    with app.db() as con:
        con.execute("INSERT INTO people(channel,user,name,code,created) VALUES(?,?,?,?,?) ON CONFLICT(channel,user) DO UPDATE SET name=excluded.name",
                    (channel, user, name[:60], f"{secrets.randbelow(9000) + 1000}", app.now()))
        # Bot ai cũng tìm ra được: chỉ giữ 20 người chờ gần nhất.
        con.execute("DELETE FROM people WHERE allowed=0 AND channel=? AND user!=? AND id NOT IN (SELECT id FROM people WHERE allowed=0 AND channel=? ORDER BY id DESC LIMIT 20)", (channel, user, channel))
    return app.one("SELECT * FROM people WHERE channel=? AND user=?", channel, user)


def new_chat(p):
    with app.db() as con:
        return con.execute("INSERT INTO chats(title,person_id) VALUES(?,?)", (f"📨 {CHANNELS[p['channel']]['name']}: {p['name']}", p["id"])).lastrowid


def current_chat(p):
    return app.one("SELECT MAX(id) AS id FROM chats WHERE person_id=?", p["id"])["id"] or new_chat(p)


def owner_of(chat_id):
    return app.one("SELECT p.* FROM chats c JOIN people p ON p.id=c.person_id WHERE c.id=? AND p.allowed=1", chat_id)


def hint(chat_id):
    """Lời dặn thêm cho AI khi đang nhắn qua Telegram hoặc Zalo."""
    p = owner_of(chat_id)
    return p and (f"# Đang nhắn qua {CHANNELS[p['channel']]['name']}\nNgười dùng ({p['name']}) đọc trên điện thoại: trả lời gọn, không dùng bảng. "
                  "Có thêm lệnh send_file: path (gửi một file trong thư mục làm việc vào cuộc chat này; file vừa viết thì đặt send_file sau write_file).")


def send_file(chat_id, path):
    p = chat_id and owner_of(chat_id)
    bot = p and bots.get(p["channel"])
    if not bot:
        raise ValueError("chỉ gửi file được khi đang nhắn qua kênh như Telegram, Zalo")
    found = files.safe_path(app.folder(), path)
    if not found.is_file():
        raise ValueError("không có file này")
    bot.send_file(p["user"], found)


def broadcast(text, chat_id=None):
    """Gửi thông báo tới người đã nhờ (qua cuộc chat của họ) và những người bật nhận mọi thông báo."""
    for p in app.rows("SELECT * FROM people WHERE allowed=1 AND (alerts=1 OR id=(SELECT person_id FROM chats WHERE id=?))", chat_id):
        if bot := bots.get(p["channel"]):
            threading.Thread(target=bot.deliver, args=(p["user"], text), daemon=True).start()


# ---------- Bật tắt và trang Kênh Admin ----------

def restart(channel):
    with lock:
        old = bots.pop(channel, None)
        if old:
            old.off.set()
            old.close()
            for flag in old.running.values():
                flag.set()
        token = app.load_secret("token:" + channel)
        if token and app.get_set("on:" + channel):
            bots[channel] = CHANNELS[channel].get("cls", Bot)(channel, token)


def start():
    for channel in CHANNELS:
        try:
            restart(channel)
        except OSError:  # token mã hoá bởi tài khoản Windows khác: không được làm Tèo không mở lên
            traceback.print_exc()


def keys_of(channel):
    try:
        return json.loads(app.load_secret("token:" + channel) or "{}")
    except (OSError, ValueError):  # khoá mã hoá bởi tài khoản Windows khác
        return {}


def status():
    out = []
    host = app.get_set("remote_host")
    hook = f"https://{host}/hook/whatsapp" if host else ""
    for c, v in CHANNELS.items():
        bot, kept = bots.get(c), keys_of(c) if "fields" in v else {}
        out.append({"id": c, "name": v["name"], "token": bool(app.get_set("token:" + c)), "on": bool(app.get_set("on:" + c)),
                    "state": bot.state if bot else "off", "note": (bot.note or bot.trouble) if bot else "", "bot": bot.name if bot else "", "tools": bool(app.get_set("show_tools")),
                    "fields": [f | {"have": f["key"] in kept and (True if f.get("secret") else kept[f["key"]])} for f in v.get("fields", [])],
                    **({"hook": hook, "word": bot.word() if bot else ""} if c == "whatsapp" else {}), "people": app.rows("SELECT id,name,code,allowed,alerts FROM people WHERE channel=? ORDER BY allowed,id DESC", c)})
    return out


def handle(name, body):
    if name == "channel":
        channel = body["channel"]
        if channel not in CHANNELS:
            raise ValueError("Không có kênh này")
        if "fields" in body:
            keys = keys_of(channel) | {k: v for k, v in ((f["key"], str(body["fields"].get(f["key"]) or "").strip()) for f in CHANNELS[channel]["fields"]) if v}
            for f in CHANNELS[channel]["fields"]:
                if f.get("optional") and not f.get("secret"):
                    keys[f["key"]] = str(body["fields"].get(f["key"]) or "").strip()
                elif not keys.get(f["key"]):
                    raise ValueError(f"Chưa điền {f['label']}")
            CHANNELS[channel]["cls"].check(keys)
            app.save_secret("token:" + channel, json.dumps(keys))
        elif "fields" in CHANNELS[channel] and body.get("token") == "":
            app.save_secret("token:" + channel, "")
        elif "token" in body:
            token = str(body["token"]).strip()
            if token and not re.fullmatch(r"\d+:[A-Za-z0-9_.=+-]+", token):
                raise ValueError("Token không đúng dạng. Chép nguyên dòng dạng 123456789:ABCdef...")
            if token and api(channel, token, "getMe").get("error_code") in (401, 404):
                raise ValueError(f"{CHANNELS[channel]['name']} không nhận token này. Kiểm tra xem có dán nhầm token của app kia không.")
            if token and app.customers.taken(channel, token):
                raise ValueError("Token này đang dùng cho chatbot trả lời khách. Tạo một bot khác để nhắn riêng với Tèo.")
            app.save_secret("token:" + channel, token)
        app.put_set("on:" + channel, "1" if body["on"] and app.get_set("token:" + channel) else "")
        restart(channel)
    elif name == "person":
        p = app.one("SELECT * FROM people WHERE id=?", int(body["id"]))
        if not p:
            raise ValueError("Không còn người này")
        bot = bots.get(p["channel"])
        with app.db() as con:
            if body.get("remove"):
                con.execute("DELETE FROM people WHERE id=?", (p["id"],))
            elif "alerts" in body:
                con.execute("UPDATE people SET alerts=? WHERE id=?", (int(bool(body["alerts"])), p["id"]))
            elif body.get("allow"):
                # Người đầu tiên gần như chắc chắn là chủ máy nên nhận luôn thông báo.
                con.execute("UPDATE people SET allowed=1, alerts=NOT EXISTS(SELECT 1 FROM people WHERE channel=? AND allowed=1) WHERE id=? AND allowed=0", (p["channel"], p["id"]))
        if body.get("remove") and bot:
            with lock:
                bot.lines.pop(p["id"], None)
                flag = bot.running.pop(p["id"], None)
            if flag:
                flag.set()
        elif body.get("allow") and bot:
            threading.Thread(target=bot.send, args=(p["user"], "✅ Xong, từ giờ mình nói chuyện được rồi.\n\n" + HELP), daemon=True).start()
    elif name == "channel-tools":
        app.put_set("show_tools", "1" if body["on"] else "")
    elif name == "channel-test":
        bot, found = bots.get(body["channel"]), app.rows("SELECT * FROM people WHERE channel=? AND allowed=1", body["channel"])
        if not bot or not found:
            raise ValueError("Bật kênh và cho phép ít nhất một người trước đã")
        for p in found:
            r = bot.send(p["user"], "👋 Tèo gõ cửa thử. Thấy dòng này là gửi được tin.")
            if not r.get("ok"):
                raise ValueError(f"Chưa gửi được cho {p['name']}: {r.get('description')}")
    return {"ok": True}
