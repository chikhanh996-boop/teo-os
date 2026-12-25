"""Tay chân của Tèo: đọc, tìm, viết file trong MỘT thư mục, và đọc trang web người dùng đã đưa link."""
import contextlib
import functools
import html.parser
import ipaddress
import json
import os
import re
import socket
import subprocess
import sys
import tempfile
import time
import unicodedata
import urllib.parse
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path

WRITABLE = {".md", ".txt", ".csv", ".json", ".srt"}
READABLE = WRITABLE | {".docx", ".pdf", ".xlsx", ".xls"}
IMAGES = {".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif"}
SOUNDS = {".mp3": "audio/mpeg", ".m4a": "audio/mp4", ".ogg": "audio/ogg", ".oga": "audio/ogg", ".wav": "audio/wav"}
MEDIA = {**IMAGES, **SOUNDS}
VIEW = {**MEDIA, ".mp4": "video/mp4", ".mov": "video/mp4", ".webm": "video/webm", ".pdf": "application/pdf"}
CAN_READ = "Tèo đọc được file văn bản (.txt, .md, .csv, .json, .srt), Word (.docx), Excel (.xlsx, .xls) và PDF"
CAN_TAKE = CAN_READ + ", ảnh (.jpg, .png, .webp, .gif), âm thanh (.mp3, .m4a, .ogg, .wav)"
SKIP_DIRS = {"node_modules", "__pycache__"}
MAX_CHARS = 40_000


class Scanned(ValueError):
    """PDF chỉ có ảnh chụp, không có chữ."""


def fold(text):
    text = unicodedata.normalize("NFD", str(text).lower().replace("đ", "d"))
    return "".join(c for c in text if not unicodedata.combining(c))


def safe_path(base, rel):
    """Đường dẫn nằm trong base, kể cả khi có .., ổ đĩa khác, hay lối tắt trỏ ra ngoài."""
    if ":" in str(rel):
        raise ValueError("chỉ dùng đường dẫn tính từ thư mục làm việc")
    base = Path(base).resolve()
    path = (base / str(rel or "").lstrip("/\\")).resolve()
    if not path.is_relative_to(base):
        raise ValueError("file nằm ngoài thư mục làm việc")
    return path


def list_files(base, rel=""):
    folder = safe_path(base, rel)
    if not folder.is_dir():
        raise ValueError("không có thư mục này")
    out = []
    for e in sorted(os.scandir(folder), key=lambda e: (not e.is_dir(), e.name.lower())):
        if not e.name.startswith(".") and e.name not in SKIP_DIRS:
            out.append({"path": Path(e.path).relative_to(Path(base).resolve()).as_posix(), "dir": e.is_dir(), "size": 0 if e.is_dir() else e.stat().st_size})
    return out[:500]


def run_reader(*args):
    try:
        done = subprocess.run([sys.executable, "-I", str(Path(__file__).with_name("reader.py")), *args], capture_output=True, stdin=subprocess.DEVNULL,
                              timeout=60, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
        return json.loads(done.stdout)
    except subprocess.TimeoutExpired:
        return {"error": "file phức tạp quá, đọc hơn một phút chưa xong"}
    except ValueError:
        return {"error": "không đọc được file này"}


@functools.lru_cache(maxsize=200)
def parse(path, changed, size):
    """Đọc PDF, Excel. Nhớ kết quả (kể cả lỗi) tới khi file đổi, vì mỗi lần đọc mất vài giây."""
    return run_reader(path)


def read_text(path):
    if not path.is_file():
        raise ValueError("không có file này")
    if path.stat().st_size > 20_000_000:
        raise ValueError("file quá lớn (trên 20 MB)")
    if path.suffix.lower() == ".docx":
        w = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
        try:
            with zipfile.ZipFile(path) as z:
                if z.getinfo("word/document.xml").file_size > 50_000_000:
                    raise ValueError("file Word quá lớn")
                root = ET.fromstring(z.read("word/document.xml"))
        except (zipfile.BadZipFile, KeyError, ET.ParseError):
            raise ValueError("file Word bị hỏng") from None
        return "\n".join("".join(t.text or "" for t in p.iter(w + "t")) for p in root.iter(w + "p"))
    if path.suffix.lower() in (".pdf", ".xlsx", ".xls"):
        info = path.stat()
        got = parse(str(path), info.st_mtime_ns, info.st_size)
        if "error" in got:
            raise (Scanned if got.get("scan") else ValueError)(got["error"])
        return got["text"]
    raw = path.read_bytes()
    if raw[:2] in (b"\xff\xfe", b"\xfe\xff"):
        return raw.decode("utf-16", "replace")
    if b"\0" in raw[:4000]:
        raise ValueError("chưa đọc được loại file này. " + CAN_READ)
    return raw.decode("utf-8-sig", "replace")


def read_file(base, rel, start=0):
    text, start = read_text(safe_path(base, rel)), max(0, int(start or 0))
    part = text[start:start + MAX_CHARS]
    end = start + len(part)
    return part + (f"\n[còn {len(text) - end} ký tự, đọc tiếp với start={end}]" if end < len(text) else "")


def search_files(base, query):
    # shortcut: quét lại đĩa mỗi lần tìm, tối đa 5.000 file; lập chỉ mục khi thư mục lớn hơn
    words, found, seen, stop = fold(query).split(), [], 0, time.monotonic() + 25
    if not words:
        raise ValueError("chưa có từ cần tìm")
    root = Path(base).resolve()
    for here, dirs, names in os.walk(root):
        dirs[:] = [d for d in dirs if not d.startswith(".") and d not in SKIP_DIRS]
        for name in names:
            seen += 1
            if seen > 5000 or len(found) >= 30:
                return found
            path, line = Path(here) / name, ""
            hit = all(w in fold(name) for w in words)
            if not hit and path.suffix.lower() in READABLE:
                slow = path.suffix.lower() in (".pdf", ".xlsx", ".xls")
                try:
                    if time.monotonic() < stop if slow else path.stat().st_size < 2_000_000:
                        line = next((s for s in read_text(path).splitlines() if all(w in fold(s) for w in words)), "")
                except (OSError, ValueError):
                    continue
            if hit or line:
                found.append({"path": path.relative_to(root).as_posix(), "line": line.strip()[:200]})
    return found


def write_file(base, rel, content, backup):
    path = safe_path(base, rel)
    if path.suffix.lower() not in WRITABLE:
        raise ValueError("chỉ viết được file " + ", ".join(sorted(WRITABLE)))
    if not isinstance(content, str):
        raise ValueError("thiếu nội dung")
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(path.name + ".teo-tmp")
    tmp.write_text(content, encoding="utf-8", newline="\n")
    old = path.exists()
    if old:
        backup.mkdir(parents=True, exist_ok=True)
        (backup / f"{time.time_ns()}-{path.name}").write_bytes(path.read_bytes())
    os.replace(tmp, path)
    return old


def save_upload(base, name, raw, place=None):
    name = re.sub(r'[<>:"/\\|?*\x00-\x1f]', "_", name).strip(". ")[-120:]
    if Path(name).suffix.lower() not in READABLE | set(MEDIA):
        raise ValueError(CAN_TAKE)
    return save_new(base, "da-gui" if place is None else place, name, raw)


def save_new(base, place, name, raw):
    """Lưu file mới, trùng tên thì thêm số, không bao giờ đè."""
    folder = safe_path(base, place)
    folder.mkdir(parents=True, exist_ok=True)
    path, n = folder / name, 1
    while True:
        try:
            with open(path, "xb") as f:
                f.write(raw)
            return path.relative_to(Path(base).resolve()).as_posix()
        except FileExistsError:
            n += 1
            path = folder / f"{Path(name).stem} ({n}){Path(name).suffix}"


# ---------- Trang Tài liệu: sửa, đổi tên, xoá ----------
def stamp(path):
    return str(path.stat().st_mtime_ns)


def open_file(base, rel):
    """Chữ trong file. Có "stamp" nghĩa là sửa được: đúng loại, không quá lớn, và mở ra không mất ký tự nào."""
    path = safe_path(base, rel)
    if path.suffix.lower() in WRITABLE and path.is_file() and path.stat().st_size < 1_000_000:
        with contextlib.suppress(UnicodeDecodeError):
            mark = stamp(path)
            return {"text": path.read_bytes().decode("utf-8-sig"), "stamp": mark}
    return {"text": read_file(base, rel)}


def new_name(base, folder, name):
    name = str(name or "").strip()
    if not name or re.search(r'[<>:"/\\|?*\x00-\x1f]', name) or name.startswith(".") or name.endswith("."):
        raise ValueError("tên không hợp lệ, đừng dùng các ký tự < > : \" / \\ | ? *")
    path = safe_path(base, folder) / name
    if path.exists():
        raise ValueError("tên này đã có rồi")
    return path


def change(base, body, backup):
    act, root = body["do"], Path(base).resolve()
    path = safe_path(root, body["path"])
    if act == "save":
        if body.get("stamp") != stamp(path):
            raise ValueError("file vừa bị chỗ khác sửa. Chép phần bạn viết ra chỗ khác rồi mở lại file")
        write_file(root, body["path"], body["text"], backup)
        return {"stamp": stamp(path)}
    if act in ("mkdir", "new"):
        made = new_name(root, body["path"], body["name"])
        if act == "mkdir":
            made.mkdir()
        elif made.suffix.lower() in WRITABLE:
            made.open("x").close()
        else:
            raise ValueError("tên file phải kết thúc bằng " + ", ".join(sorted(WRITABLE)))
        return {"path": made.relative_to(root).as_posix()}
    if path == root or not path.exists():
        raise ValueError("không có mục này")
    if act == "rename":
        made = new_name(root, path.parent.relative_to(root).as_posix(), body["name"])
        if path.is_file() and made.suffix.lower() != path.suffix.lower():
            raise ValueError(f"giữ nguyên đuôi {path.suffix}, đổi đuôi là file không mở được")
        path.rename(made)
        return {"path": made.relative_to(root).as_posix()}
    if act == "delete":
        recycle(path)
        return {"ok": True}
    raise ValueError("Không có thao tác này")


def recycle(path):
    """Bỏ vào Thùng rác của Windows. Ổ không có thùng rác thì Windows hỏi lại trên màn hình trước khi xoá hẳn."""
    import ctypes
    from ctypes import wintypes

    class Op(ctypes.Structure):
        _fields_ = [("hwnd", wintypes.HWND), ("func", wintypes.UINT), ("source", wintypes.LPCWSTR), ("to", wintypes.LPCWSTR), ("flags", ctypes.c_ushort),
                    ("aborted", wintypes.BOOL), ("names", ctypes.c_void_p), ("title", wintypes.LPCWSTR)]
    names = ctypes.create_unicode_buffer(str(path) + "\0")  # Windows đòi hai ký tự rỗng ở cuối
    op = Op(func=3, source=ctypes.cast(names, wintypes.LPCWSTR), flags=0x40 | 0x10 | 0x4 | 0x400 | 0x4000)
    code = ctypes.windll.shell32.SHFileOperationW(ctypes.byref(op))
    if code or op.aborted or path.exists():
        raise ValueError("chưa xoá được, có thể file đang mở ở chương trình khác")


def zip_folder(base, rel, out):
    folder, total = safe_path(base, rel), 0
    if not folder.is_dir():
        raise ValueError("không có thư mục này")
    with zipfile.ZipFile(out, "w", zipfile.ZIP_STORED) as z:
        for here, dirs, names in os.walk(folder):
            dirs[:] = [d for d in dirs if not d.startswith(".") and d not in SKIP_DIRS]
            for name in names:
                path = Path(here) / name
                if not path.resolve().is_relative_to(Path(base).resolve()):  # lối tắt trỏ ra ngoài
                    continue
                total += path.stat().st_size
                if total > 2_000_000_000:
                    raise ValueError("thư mục trên 2 GB, hãy chép bằng Explorer")
                z.write(path, path.relative_to(folder))
    return folder.name


# ---------- Web ----------

def find_urls(text):
    return {u.rstrip(".,;:!?)]}'\"") for u in re.findall(r"https?://[^\s<>\"`]+", text)}


def check_public(url):
    """Chặn link trỏ vào máy này hoặc thiết bị trong nhà (modem, Javis, chính Tèo). Trả về địa chỉ đã kiểm."""
    u = urllib.parse.urlsplit(url)
    if u.scheme not in ("http", "https") or not u.hostname:
        raise ValueError("link không hợp lệ")
    port = u.port or (443 if u.scheme == "https" else 80)
    ips = sorted({info[4][0].split("%")[0] for info in socket.getaddrinfo(u.hostname, port, type=socket.SOCK_STREAM)})
    if not all(ipaddress.ip_address(ip).is_global for ip in ips):
        raise ValueError("không đọc địa chỉ trong mạng nội bộ")
    return f"{u.hostname}:{port}:" + ",".join(f"[{ip}]" if ":" in ip else ip for ip in ips)


class PageText(html.parser.HTMLParser):
    HIDDEN = {"script", "style", "noscript", "svg", "template"}
    BLOCK = {"p", "div", "br", "li", "h1", "h2", "h3", "h4", "tr", "section", "article", "title"}

    def __init__(self):
        super().__init__()
        self.out, self.hidden = [], 0

    def handle_starttag(self, tag, attrs):
        self.hidden += tag in self.HIDDEN
        if tag in self.BLOCK:
            self.out.append("\n")

    def handle_endtag(self, tag):
        self.hidden = max(0, self.hidden - (tag in self.HIDDEN))

    def handle_data(self, data):
        if not self.hidden:
            self.out.append(data)


def curl(url, limit=3_000_000, seconds=20):
    # curl có sẵn trong Windows dùng kho chứng chỉ của hệ thống; Python thì hay thiếu chứng chỉ gốc.
    # --resolve: nối đúng địa chỉ vừa kiểm, tên miền đổi hướng giữa chừng cũng không lọt vào mạng nhà.
    done = subprocess.run(
        [os.path.join(os.environ["SystemRoot"], "System32", "curl.exe"), "-q", "-sS", "-g", "--compressed", "--noproxy", "*", "--proto", "=http,https",
         "--ssl-revoke-best-effort", "--max-time", str(seconds), "--max-filesize", str(limit), "--resolve", check_public(url),
         "-A", "Mozilla/5.0 (compatible; personal-assistant)", "-w", "%{stderr}\n%{http_code}\n%{redirect_url}\n%{content_type}", "--url", url],
        capture_output=True, stdin=subprocess.DEVNULL, timeout=seconds + 10, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
    error, code, target, kind = done.stderr.decode("utf-8", "replace").replace("\r", "").rsplit("\n", 3)
    if done.returncode and not done.stdout:
        raise ValueError("không tải được trang: " + (error.strip() or f"mã {done.returncode}")[:200])
    return done.stdout[:limit], int(code), target, kind


def youtube_id(url):
    u = urllib.parse.urlsplit(url)
    host = (u.hostname or "").removeprefix("www.").removeprefix("m.")
    parts = u.path.strip("/").split("/")
    if host == "youtu.be":
        id_ = parts[0]
    elif host in ("youtube.com", "music.youtube.com"):
        id_ = parts[1] if len(parts) > 1 and parts[0] in ("shorts", "live", "embed") else dict(urllib.parse.parse_qsl(u.query)).get("v", "")
    else:
        return ""
    return id_ if re.fullmatch(r"[\w-]{11}", id_) else ""


def yt_dlp(id_, *args, within=90):
    return subprocess.run([sys.executable, "-P", "-m", "yt_dlp", "--ignore-config", "--no-playlist", "--no-warnings", *args, "--", "https://www.youtube.com/watch?v=" + id_],
                          capture_output=True, stdin=subprocess.DEVNULL, timeout=within, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))


@functools.lru_cache(maxsize=20)
def listen_to(id_):
    """Video không có phụ đề: tải riêng phần tiếng về chỗ tạm rồi tự nghe trên máy."""
    import media
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp:
        yt_dlp(id_, "-f", "ba[ext=m4a]/ba/b", "--max-filesize", "300M", "-o", str(Path(tmp) / "tieng.%(ext)s"), within=300)
        got = next(Path(tmp).glob("tieng.*"), None)
        if not got or got.suffix == ".part":
            raise ValueError("không tải được phần tiếng")
        return media.hear(got, lang=None, times=True)


def youtube(id_, listen=False):
    """Tên và phụ đề của video. Ưu tiên phụ đề người làm, tiếng Việt rồi tới tiếng Anh."""
    done = yt_dlp(id_, "-J")
    try:
        v = json.loads(done.stdout)
        if not isinstance(v, dict):  # video đã xoá: yt-dlp in ra null
            raise ValueError
    except ValueError:
        why = done.stderr.decode("utf-8", "replace").strip().rsplit("\n", 1)[-1]
        raise ValueError("YouTube không cho xem video này: " + (why.removeprefix("ERROR: ")[:200] or "không rõ lý do")) from None
    head = f"Video YouTube: {v.get('title')}\nKênh: {v.get('channel')}\nDài: {clock(v.get('duration') or 0)}\n"
    made, auto = v.get("subtitles") or {}, v.get("automatic_captions") or {}
    made = {k: t for k, t in made.items() if k != "live_chat"}
    spoken = [k for k in auto if k.endswith("-orig")]
    tracks = [(made, k) for want in ("vi", "en", "") for k in made if k.startswith(want)] + [(auto, k) for k in spoken + ["vi", "en"] if k in auto]
    for where, lang in tracks:
        link = next((t["url"] for t in where[lang] if t.get("ext") == "json3"), None)
        if not link:
            continue
        raw, code, *_ = curl(link)
        if code != 200:
            continue
        out, last = [], -60
        for e in json.loads(raw).get("events") or []:
            line = "".join(s.get("utf8") or "" for s in e.get("segs") or []).replace("\n", " ").strip()
            at = (e.get("tStartMs") or 0) // 1000
            if line:
                if at - last >= 60:
                    out.append(f"\n[{clock(at)}]")
                    last = at
                out.append(line)
        if out:
            text = " ".join(out).strip()
            return f"{head}Phụ đề ({lang}{', máy tự nghe nên có thể sai' if where is auto else ''}):\n{text[:3 * MAX_CHARS]}" + ("\n[phụ đề dài quá nên chỉ đọc tới đây]" if len(text) > 3 * MAX_CHARS else "")
    why = ""
    if listen and 0 < (v.get("duration") or 0) <= 5400:  # video trực tiếp thì không có độ dài
        try:
            if text := listen_to(id_):
                return f"{head}Không có phụ đề, đây là lời máy tự nghe nên có thể sai:\n{text[:3 * MAX_CHARS]}"
            why = "Tèo đã nghe thử nhưng không thấy lời nói. "
        except (ValueError, OSError, subprocess.TimeoutExpired) as e:
            why = f"Tèo cũng không tự nghe được ({e}). "
    return head + f"{why}Video này không lấy được phụ đề nên KHÔNG biết nội dung lời nói. Chỉ có phần mô tả của kênh:\n{str(v.get('description') or '(trống)')[:3000]}"


def clock(seconds):
    m, s = divmod(int(seconds), 60)
    return f"{m // 60}:{m % 60:02}:{s:02}" if m >= 60 else f"{m}:{s:02}"


def fetch(url, listen=False):
    """listen: video YouTube không có phụ đề thì tự nghe, mất vài phút."""
    if id_ := youtube_id(url):
        return youtube(id_, listen)
    for _ in range(6):
        raw, code, target, full_kind = curl(url)
        if not target:
            break
        url = target
    else:
        raise ValueError("trang chuyển hướng quá nhiều lần")
    if code >= 400:
        raise ValueError(f"trang báo lỗi {code}")
    kind = full_kind.split(";")[0].strip().lower() or "text/html"
    charset = (re.search(r"charset=[\"']?([\w-]+)", full_kind + " " + raw[:2000].decode("latin-1"), re.I) or [None, "utf-8"])[1]
    if not (kind.startswith("text/") or kind in ("application/json", "application/xhtml+xml", "application/xml")):
        raise ValueError(f"link này không phải trang chữ ({kind})")
    try:
        text = raw.decode(charset, "replace")
    except LookupError:
        text = raw.decode("utf-8", "replace")
    if "html" in kind:
        page = PageText()
        page.feed(text)
        text = "".join(page.out)
    text = re.sub(r"[ \t\r\f\v\u00a0]+", " ", text)
    text = re.sub(r"\s*\n\s*", "\n", text).strip()
    return text[:MAX_CHARS] or "(trang không có chữ, có thể nội dung chỉ hiện khi chạy trong trình duyệt)"
