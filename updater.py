"""Cập nhật Tèo từ GitHub hoặc từ file ZIP. Chỉ thay mã, không bao giờ đụng thư mục data."""
import ast
import io
import shutil
import subprocess
import sys
import threading
import urllib.request
import zipfile
from datetime import datetime
from pathlib import PurePosixPath

app = None  # app.py gán vào lúc chạy
LOCAL_ONLY = {"update-zip", "update-check", "update-web", "restart"}
MAX = 60_000_000
RAW = "https://raw.githubusercontent.com/chikhanh996-boop/teo-os/main/VERSION"
ZIP = "https://github.com/chikhanh996-boop/teo-os/archive/refs/heads/main.zip"


def get(url, limit):
    try:
        with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "teo-os"}), timeout=60) as r:
            raw = r.read(limit + 1)
    except OSError:
        raise ValueError("Không tải được từ GitHub. Kiểm tra mạng rồi thử lại") from None
    if len(raw) > limit:
        raise ValueError("Gói này quá lớn, không phải bản Tèo OS")
    return raw


def version(text):
    """File VERSION: dòng đầu là số bản, phần sau là có gì mới."""
    first, _, news = text.partition("\n")
    if not first.strip().isdecimal():
        raise ValueError("Không đọc được số bản trên GitHub")
    return int(first), news.strip()[:2000]


def check():
    mine = version((app.ROOT / "VERSION").read_text(encoding="utf-8"))[0]
    new, news = version(get(RAW, 10_000).decode("utf-8", "replace"))
    return {"mine": mine, "new": new, "news": news, "ready": new > mine}


def from_web():
    if not check()["ready"]:  # máy đang có bản mới hơn thì đừng chép bản cũ đè lên
        return {"changed": 0, "libs": False}
    return install(get(ZIP, MAX))


def unpack(raw):
    """Đọc và kiểm cả gói trước khi ghi bất cứ thứ gì. Trả về {đường dẫn: nội dung}."""
    try:
        z = zipfile.ZipFile(io.BytesIO(raw))
    except zipfile.BadZipFile:
        raise ValueError("File này không phải ZIP") from None
    items = [i for i in z.infolist() if not i.is_dir()]
    if sum(i.file_size for i in items) > MAX or len(items) > 5000:
        raise ValueError("Gói này quá lớn, không phải bản Tèo OS")
    main = min((PurePosixPath(i.filename) for i in items if PurePosixPath(i.filename).name == "app.py"), key=lambda p: len(p.parts), default=None)
    if not main:
        raise ValueError("Trong ZIP không có Tèo OS")
    out = {}
    for i in items:
        path = PurePosixPath(i.filename)
        if not path.is_relative_to(main.parent):
            continue
        rel = path.relative_to(main.parent)
        if rel.is_absolute() or any(p in ("..", "") or ":" in p or "\\" in p for p in rel.parts):
            raise ValueError("ZIP có đường dẫn lạ, không cài")
        if rel.parts[0].lower().rstrip(". ") in ("data", ".git", "__pycache__"):
            continue
        out[rel.as_posix()] = z.read(i)
    if b'"teo-os"' not in out["app.py"] or "static/index.html" not in out:
        raise ValueError("ZIP này không phải Tèo OS")
    for name, data in out.items():
        if name.endswith(".py"):
            try:
                ast.parse(data)
            except (SyntaxError, ValueError):
                raise ValueError(f"File {name} trong ZIP bị hỏng, tải lại rồi thử") from None
    return out


def install(raw):
    if app.one("SELECT id FROM jobs WHERE status='running'"):
        raise ValueError("Có việc nền đang chạy, chờ xong hoặc dừng nó trước")
    new = unpack(raw)
    changed = {n: d for n, d in new.items() if not (app.ROOT / n).is_file() or (app.ROOT / n).read_bytes() != d}
    if not changed:
        return {"changed": 0, "libs": False}
    app.backup_db()
    keep = app.DATA / "backup-code" / f"{datetime.now():%Y-%m-%d-%H%M%S}"
    old = [n for n in changed if (app.ROOT / n).is_file()]
    for n in old:
        (keep / n).parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(app.ROOT / n, keep / n)
    try:
        for n, data in changed.items():
            (app.ROOT / n).parent.mkdir(parents=True, exist_ok=True)
            (app.ROOT / n).write_bytes(data)
    except OSError as e:  # nửa cũ nửa mới thì không chạy được, nên trả lại hết
        for n in old:
            shutil.copy2(keep / n, app.ROOT / n)
        raise ValueError(f"Không ghi được file mới, đã giữ bản cũ: {e}") from None
    return {"changed": len(changed), "libs": "requirements.txt" in changed}


def restart():
    code = "import subprocess,sys,time; time.sleep(2); subprocess.Popen(sys.argv[1:])"
    subprocess.Popen([sys.executable, "-c", code, sys.executable, str(app.ROOT / "app.py")], cwd=app.ROOT, creationflags=app.NO_WINDOW)
    threading.Timer(0.5, app.leave).start()
    return {"ok": True}
