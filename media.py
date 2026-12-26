"""Mắt, tai, miệng của Tèo: xem ảnh, vẽ ảnh, nghe và đọc thành tiếng, phụ đề YouTube."""
import base64
import contextlib
import functools
import io
import json
import os
import re
import subprocess
import tempfile
import threading
import urllib.error
import urllib.parse
import urllib.request
import uuid
from datetime import datetime
from pathlib import Path

import files

app = None  # app.py gán vào lúc nạp

NO_WINDOW = getattr(subprocess, "CREATE_NO_WINDOW", 0)
# Hai bộ giọng nói cài sẵn trên máy này; máy khác thì đổi đường dẫn bằng biến môi trường.
PYTHON = {"hear": os.environ.get("TEO_HEAR") or str(Path.home() / ".venvs/whisper/Scripts/python.exe"),
          "speak": os.environ.get("TEO_SPEAK") or str(Path.home() / "local thoại/.venv/Scripts/python.exe")}
ELEVEN = "https://api.elevenlabs.io"
PAINTERS = {"openai": {"name": "GPT Image (OpenAI)", "model": "gpt-image-2.6-flare", "url": "https://api.openai.com/v1/images"},
            "gemini": {"name": "Nano Banana (Google Gemini)", "model": "gemini-nano-banana-2.1", "url": "https://generativelanguage.googleapis.com/v1/models"}}
RATIOS = {"1:1": "1024x1024", "9:16": "864x1536", "16:9": "1536x864", "2:3": "1024x1536", "3:2": "1536x1024"}
EMBED = re.compile(r"!\[[^\]\n]*\]\(([^\n]+?\.(?:%s))\)" % "|".join(s[1:] for s in files.MEDIA), re.I)
ATTACHED = re.compile(r"\[file: ([^\n]+?\.(?:%s))\]" % "|".join(s[1:] for s in files.IMAGES), re.I)


# ---------- Xem ảnh ----------

@functools.lru_cache(maxsize=40)
def shrink(path, changed):
    """Ảnh gửi cho AI: xoay đúng chiều, thu về cỡ AI thật sự nhìn, trả về JPEG base64."""
    try:
        from PIL import Image, ImageOps
    except ImportError:
        raise ValueError("máy thiếu thư viện Pillow nên chưa xem được ảnh") from None
    try:
        with Image.open(path) as im:
            im = ImageOps.exif_transpose(im).convert("RGBA")
            im.thumbnail((1568, 1568))
            flat = Image.new("RGB", im.size, "white")
            flat.paste(im, mask=im.getchannel("A"))
    except (OSError, SyntaxError, Image.DecompressionBombError):
        raise ValueError("ảnh bị hỏng hoặc quá lớn") from None
    out = io.BytesIO()
    flat.save(out, "JPEG", quality=88)
    return base64.b64encode(out.getvalue()).decode()


def picture(base, rel):
    path = files.safe_path(base, rel)
    if not path.is_file():
        raise ValueError("không có ảnh này")
    return str(rel), shrink(str(path), path.stat().st_mtime_ns)


def attached(base, text):
    """Ảnh người dùng gửi kèm trong một tin nhắn. Ảnh đã xoá hay hỏng thì bỏ qua."""
    out = []
    for rel in ATTACHED.findall(text)[:8]:
        with contextlib.suppress(ValueError, OSError):
            out.append(picture(base, rel))
    return out


def read(base, rel, start=0):
    """Đọc mọi loại file cho AI. Trả về (chữ, [(tên, ảnh)])."""
    path = files.safe_path(base, rel)
    kind = path.suffix.lower()
    if kind in files.IMAGES:
        return f"(ảnh {rel} kèm theo)", [picture(base, rel)]
    if kind in files.SOUNDS:
        return "(chữ nghe được từ file âm thanh, có thể sai vài từ)\n" + hear(path), []
    try:
        return files.read_file(base, rel, start), []
    except files.Scanned:
        got = files.run_reader(str(path), str(max(0, int(start or 0))))
        if "error" in got:
            raise ValueError(got["error"]) from None
        end = got["start"] + len(got["pages"])
        more = f", còn nữa, đọc tiếp với start={end}" if end < got["total"] else ""
        return f"(PDF là ảnh chụp, kèm theo ảnh trang {got['start'] + 1} tới {end} trên {got['total']}{more})", [
            (f"trang {got['start'] + i}", p) for i, p in enumerate(got["pages"], 1)]


# ---------- Vẽ ảnh ----------

def send(url, headers, body, within):
    """Gọi dịch vụ ngoài, lỗi thì nói rõ lý do. Không bao giờ để lộ key."""
    try:
        with urllib.request.urlopen(urllib.request.Request(url, body, {"User-Agent": "TeoOS/1.0", **headers}), timeout=within) as r:
            return r.read()
    except urllib.error.HTTPError as e:
        text = e.read().decode("utf-8", "replace")
        with contextlib.suppress(ValueError, KeyError, TypeError, AttributeError):
            data = json.loads(text)
            why = data.get("error") or data["detail"]
            text = why if isinstance(why, str) else why["message"]
        raise ValueError(f"dịch vụ báo lỗi {e.code}: {str(text)[:300]}") from None
    except OSError as e:
        raise ValueError(f"không kết nối được dịch vụ ({type(e).__name__})") from None


def painter():
    chosen = app.get_set("painter")
    for p in [chosen] if chosen in PAINTERS else PAINTERS:
        if app.get_set("key:" + p):
            return p
    raise ValueError("vẽ ảnh cần API key của OpenAI hoặc Gemini (tính tiền theo ảnh). Vào Cài đặt để dán key")


def draw(prompt, ratio="", refs=(), place="anh", name=""):
    """Vẽ một ảnh, lưu vào thư mục làm việc, trả về đường dẫn. refs là ảnh mẫu trong thư mục làm việc."""
    if not str(prompt or "").strip():
        raise ValueError("chưa có mô tả ảnh")
    who, base = painter(), app.folder()
    ratio = ratio if ratio in RATIOS else ""
    key, model = app.load_key(who), app.get_set("paint_model:" + who) or PAINTERS[who]["model"]
    given = [picture(base, r)[1] for r in list(refs or [])[:8]]
    url = PAINTERS[who]["url"]
    if who == "openai":
        fields = {"model": model, "prompt": prompt, "size": RATIOS.get(ratio, "auto")}
        head = {"Authorization": "Bearer " + key}
        if given:
            mark = uuid.uuid4().hex
            body = b"".join(f'--{mark}\r\nContent-Disposition: form-data; name="{k}"\r\n\r\n{v}\r\n'.encode() for k, v in fields.items())
            body += b"".join(f'--{mark}\r\nContent-Disposition: form-data; name="image[]"; filename="{i}.jpg"\r\nContent-Type: image/jpeg\r\n\r\n'.encode()
                             + base64.b64decode(g) + b"\r\n" for i, g in enumerate(given))
            raw = send(url + "/edits", {**head, "Content-Type": "multipart/form-data; boundary=" + mark}, body + f"--{mark}--\r\n".encode(), 300)
        else:
            raw = send(url + "/generations", {**head, "Content-Type": "application/json"}, json.dumps(fields).encode(), 300)
        found = [d["b64_json"] for d in json.loads(raw).get("data") or [] if d.get("b64_json")]
    else:
        body = {"contents": [{"parts": [{"text": prompt}, *({"inlineData": {"mimeType": "image/jpeg", "data": g}} for g in given)]}],
                "generationConfig": {"responseModalities": ["TEXT", "IMAGE"], **({"imageConfig": {"aspectRatio": ratio}} if ratio else {})}}
        raw = send(f"{url}/{urllib.parse.quote(model)}:generateContent", {"x-goog-api-key": key, "Content-Type": "application/json"}, json.dumps(body).encode(), 300)
        parts = [p for c in json.loads(raw).get("candidates") or [] for p in (c.get("content") or {}).get("parts") or []]
        found = [p["inlineData"]["data"] for p in parts if p.get("inlineData") and not p.get("thought")]
    if not found:
        raise ValueError("dịch vụ không trả ảnh, có thể mô tả bị từ chối. Sửa mô tả rồi thử lại")
    image = base64.b64decode(found[0])
    kind = ".jpg" if image[:2] == b"\xff\xd8" else ".webp" if image[8:12] == b"WEBP" else ".png"
    return files.save_new(base, place, (app.jobs.slug(name or prompt)[:50].strip("-") or "anh") + kind, image)


def draw_shot(id_):
    s = app.one("SELECT s.*, e.num AS ep, e.project_id FROM shots s JOIN episodes e ON e.id=s.episode_id WHERE s.id=?", id_)
    if not s:
        raise ValueError("Không còn cảnh này")
    if not s["image_prompt"].strip():
        raise ValueError("Cảnh này chưa có prompt ảnh")
    refs = samples(s["project_id"])[:8]
    prompt = ("Giữ đúng khuôn mặt, tóc và trang phục nhân vật trong các ảnh mẫu kèm theo.\n\n" if refs else "") + s["image_prompt"]
    path = draw(prompt, app.get_set("paint_ratio", "9:16"), refs, f"phim/phim-{s['project_id']}/tap-{s['ep']}", f"canh-{s['num']}")
    with app.db() as con:
        con.execute("UPDATE shots SET image=?, status=CASE status WHEN 'todo' THEN 'image' ELSE status END WHERE id=?", (path, id_))
    return {"image": path, "refs": len(refs)}


def samples(film):
    """Ảnh mẫu nhân vật của một phim."""
    place = f"phim/phim-{film}/mau"
    folder = files.safe_path(app.folder(), place)
    return [f"{place}/{p.name}" for p in sorted(folder.iterdir()) if p.suffix.lower() in files.IMAGES] if folder.is_dir() else []


def add_sample(film, name, raw):
    if not app.one("SELECT id FROM projects WHERE id=?", film):
        raise ValueError("Không còn phim này")
    name = re.sub(r'[\x00-\x1f<>:"/\\|?*\[\]]', "_", name).strip(" .")
    if Path(name).suffix.lower() not in files.IMAGES:
        raise ValueError("Ảnh mẫu phải là file .png, .jpg hoặc .webp")
    return files.save_new(app.folder(), f"phim/phim-{film}/mau", name, raw)


# ---------- Nghe và đọc, chạy ngay trên máy ----------

class Worker:
    """Giữ một tiến trình voice.py có sẵn model trong bộ nhớ. Nghỉ 10 phút thì tắt để trả card đồ hoạ cho việc khác."""

    def __init__(self, kind):
        self.kind, self.proc, self.lock, self.rest = kind, None, threading.Lock(), None

    def ready(self):
        return Path(PYTHON[self.kind]).is_file()

    def stop(self, proc):
        if proc:
            proc.kill()

    def start(self):
        if not self.ready():
            raise ValueError("máy chưa cài bộ " + {"hear": "nghe giọng nói (faster-whisper)", "speak": "đọc tiếng Việt (VieNeu)"}[self.kind])
        self.proc = subprocess.Popen([PYTHON[self.kind], "-u", str(Path(__file__).with_name("voice.py")), self.kind], stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                     stderr=subprocess.DEVNULL, encoding="utf-8", creationflags=NO_WINDOW, env={**os.environ, "HF_HUB_OFFLINE": "1", "PYTHONIOENCODING": "utf-8"})
        hello = self.line(120)
        if hello.get("voices"):
            app.put_set("voices", json.dumps(hello["voices"], ensure_ascii=False))

    def line(self, within):
        dog = threading.Timer(within, self.stop, (self.proc,))
        dog.start()
        try:
            text = self.proc.stdout.readline()
        finally:
            dog.cancel()
        if not text:
            self.stop(self.proc)
            self.proc = None
            raise ValueError("bộ giọng nói trên máy bị dừng, thử lại giúp Tèo")
        return json.loads(text)

    def ask(self, within=300, **job):
        with self.lock:
            if self.rest:
                self.rest.cancel()
            if not self.proc or self.proc.poll() is not None:
                self.start()
            try:
                if job:
                    try:
                        self.proc.stdin.write(json.dumps(job) + "\n")
                        self.proc.stdin.flush()
                    except OSError:  # vừa bị tắt giữa chừng
                        self.start()
                        self.proc.stdin.write(json.dumps(job) + "\n")
                        self.proc.stdin.flush()
                    got = self.line(within)
                    if "error" in got:
                        raise ValueError(got["error"])
                    return got
                return {}
            finally:
                self.rest = threading.Timer(600, self.sleep)
                self.rest.daemon = True
                self.rest.start()

    def sleep(self):
        if self.lock.acquire(blocking=False):  # đang có việc thì thôi, xong việc sẽ hẹn giờ lại
            try:
                self.stop(self.proc)
                self.proc = None
            finally:
                self.lock.release()


workers = {k: Worker(k) for k in PYTHON}
JUNK = re.compile(r"ghiền mì gõ|la la school|để không bỏ lỡ những video hấp dẫn", re.I)  # câu whisper hay bịa ra khi chỉ có tiếng ồn


def hear(path, **how):
    text = workers["hear"].ask(900, path=str(path), **how)["text"].strip()
    return "" if JUNK.search(text) and len(text) < 120 else text


def hear_raw(raw):
    if not raw:
        raise ValueError("Chưa có âm thanh")
    with tempfile.TemporaryDirectory() as tmp:
        path = Path(tmp) / "noi.bin"
        path.write_bytes(raw)
        return hear(path)


def clean(text):
    """Bỏ những thứ mắt thấy thì tiện mà tai nghe thì khó chịu."""
    text = re.sub(r"```.*?(```|$)", " ", text, flags=re.S)
    text = re.sub(r"^\[(chọn|mục tiêu): .+\]$", "", EMBED.sub(" ", text), flags=re.M)
    text = re.sub(r"\[([^\]\n]+)\]\(\S+?\)", r"\1", text)
    text = re.sub(r"https?://\S+", "đường link", text)
    text = re.sub(r"^\s*(#{1,6}|[-*•]|>)\s+", "", text, flags=re.M)
    text = re.sub(r"[*_`|\[\]~]+", " ", text)
    text = re.sub(r"[\u2190-\u2bff\ufe0f\u200d\U0001f000-\U0001faff]", " ", text)
    return re.sub(r"[ \t]+", " ", re.sub(r"\s*\n\s*", "\n", text)).strip()


def engine():
    return app.get_set("voice_engine") or ("local" if workers["speak"].ready() else "browser")


def speak(text):
    """Chữ thành MP3."""
    text = clean(str(text))[:4000]
    if not re.search(r"\w", text):
        raise ValueError("Không có chữ nào để đọc")
    if engine() == "eleven":
        voice = app.get_set("voice:eleven")
        if not voice:
            raise ValueError("Chưa chọn giọng ElevenLabs trong Cài đặt")
        return send(f"{ELEVEN}/v1/text-to-speech/{urllib.parse.quote(voice, safe='')}?output_format=mp3_44100_128", {"xi-api-key": app.load_key("eleven"), "Content-Type": "application/json"},
                    json.dumps({"text": text, "model_id": "eleven_v4"}).encode(), 120)
    if engine() == "browser":
        raise ValueError("Đang chọn giọng của trình duyệt nên Tèo không tạo được file tiếng. Đổi giọng trong Cài đặt")
    with tempfile.TemporaryDirectory() as tmp:
        wav = Path(tmp) / "doc.wav"
        workers["speak"].ask(text=text, voice=app.get_set("voice:local"), out=str(wav))
        return to_mp3(wav)


def ffmpeg(*args, raw=b""):
    try:
        done = subprocess.run(["ffmpeg", "-v", "error", *args, "-"], capture_output=True, input=raw, timeout=120, creationflags=NO_WINDOW)
    except FileNotFoundError:
        raise ValueError("máy chưa có ffmpeg") from None
    if done.returncode:
        raise ValueError("không tạo được file tiếng")
    return done.stdout


def to_mp3(wav):
    return ffmpeg("-i", str(wav), "-b:a", "96k", "-f", "mp3")


def to_aac(mp3):
    return ffmpeg("-i", "-", "-ac", "1", "-b:a", "64k", "-f", "adts", raw=mp3)


def note(text):
    if len(str(text)) > 1000:
        raise ValueError("tin thoại dài tối đa 1.000 ký tự")
    return files.save_new(app.folder(), "giong-noi", f"tin-thoai-{datetime.now():%Y%m%d-%H%M%S}.mp3", speak(text))


def eleven_voices():
    got = json.loads(send(ELEVEN + "/v2/voices?page_size=100", {"xi-api-key": app.load_key("eleven")}, None, 30))
    return [[v["voice_id"], v["name"]] for v in got.get("voices") or []]


# ---------- Cài đặt ----------

def status():
    who = {p: {"id": p, "name": v["name"], "ready": bool(app.get_set("key:" + p)), "model": app.get_set("paint_model:" + p) or v["model"]} for p, v in PAINTERS.items()}
    return {"engine": engine(), "hear": workers["hear"].ready(), "local": workers["speak"].ready(), "eleven": bool(app.get_set("key:eleven")),
            "voices": json.loads(app.get_set("voices") or "[]"), "voice": {e: app.get_set("voice:" + e) for e in ("local", "eleven")},
            "painter": app.get_set("painter"), "painters": list(who.values()), "ratio": app.get_set("paint_ratio", "9:16"), "ratios": list(RATIOS)}


def handle(name, body):
    if name == "warm":
        def wake(w):
            with contextlib.suppress(ValueError):
                w.ask()
        for kind in ["hear"] + ["speak"] * (engine() == "local"):
            threading.Thread(target=wake, args=(workers[kind],), daemon=True).start()
        return {"ok": True}
    if name == "eleven-voices":
        return eleven_voices()
    allowed = {"engine": ("voice_engine", ("local", "eleven", "browser")), "painter": ("painter", ("", *PAINTERS)), "ratio": ("paint_ratio", tuple(RATIOS))}
    for k, v in body.items():
        if k in allowed:
            if v not in allowed[k][1]:
                raise ValueError("Lựa chọn không hợp lệ")
            app.put_set(allowed[k][0], v)
        elif k in ("voice:local", "voice:eleven", "paint_model:openai", "paint_model:gemini"):
            app.put_set(k, str(v).strip()[:100])
        elif k == "eleven_key":
            app.save_key("eleven", str(v).strip())
    return {"ok": True}
