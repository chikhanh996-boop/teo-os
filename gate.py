"""Cổng vào từ xa: mật khẩu, mã 2 lớp, thiết bị, thông báo đẩy, Tailscale và tự chạy cùng Windows."""
import base64
import contextlib
import hashlib
import hmac
import json
import os
import re
import secrets
import shutil
import struct
import subprocess
import sys
import threading
import time
import traceback
import urllib.parse
import winreg
from datetime import datetime, timedelta

import files
from qr import qr

app = None  # app.py gán vào, giống jobs.py

SCHEMA = """
CREATE TABLE IF NOT EXISTS staff(id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE NOT NULL COLLATE NOCASE, password TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sessions(id INTEGER PRIMARY KEY, token TEXT UNIQUE NOT NULL, device TEXT DEFAULT '', created TEXT DEFAULT '', seen TEXT DEFAULT '');
CREATE TABLE IF NOT EXISTS subs(id INTEGER PRIMARY KEY, session_id INTEGER NOT NULL REFERENCES sessions ON DELETE CASCADE, endpoint TEXT UNIQUE NOT NULL);
CREATE TABLE IF NOT EXISTS security(id INTEGER PRIMARY KEY, what TEXT NOT NULL, detail TEXT DEFAULT '', place TEXT DEFAULT '', created TEXT NOT NULL);
"""
DAYS = 90
HTTPS_PORT = 8443  # cổng 443 của Tailscale đang dành cho Javis
LOCK = threading.Lock()
wrong = {"count": 0, "until": 0.0}


def b64(raw):
    return base64.urlsafe_b64encode(raw).decode().rstrip("=")


def sha(text):
    return hashlib.sha256(text.encode()).hexdigest()


# ---------- Mật khẩu và mã 2 lớp ----------

def scrypt(password, salt):
    return hashlib.scrypt(password.encode(), salt=salt, n=2 ** 15, r=8, p=1, maxmem=2 ** 26)


def hashed(password):
    if len(password) < 8:
        raise ValueError("Mật khẩu cần ít nhất 8 ký tự")
    salt = secrets.token_bytes(16)
    return salt.hex() + ":" + scrypt(password, salt).hex()


def set_password(password):
    app.put_set("password", hashed(password))
    with app.db() as con:
        con.execute("DELETE FROM sessions")  # đổi mật khẩu thì mọi thiết bị phải đăng nhập lại
    wrong.update(count=0, until=0.0)


def password_ok(password, stored=None):
    salt, _, want = (app.get_set("password") if stored is None else stored).partition(":")
    return bool(want) and hmac.compare_digest(scrypt(password, bytes.fromhex(salt)).hex(), want)


def totp(secret, step):
    digest = hmac.new(base64.b32decode(secret), struct.pack(">Q", step), "sha1").digest()
    at = digest[-1] & 15
    return f"{(struct.unpack('>I', digest[at:at + 4])[0] & 0x7FFFFFFF) % 1_000_000:06d}"


def code_ok(code):
    """Nhận mã 6 số (mỗi mã một lần) hoặc một mã khôi phục."""
    code, secret = re.sub(r"[\s-]", "", code).lower(), app.load_secret("totp")
    step = int(time.time()) // 30
    for s in (step - 1, step, step + 1):
        if s > int(app.get_set("totp_used") or 0) and hmac.compare_digest(totp(secret, s).encode(), code.encode()):
            app.put_set("totp_used", str(s))
            return True
    left = json.loads(app.get_set("recovery") or "[]")
    if sha(code) in left:
        left.remove(sha(code))
        app.put_set("recovery", json.dumps(left))
        return True
    return False


def start_2fa():
    secret = base64.b32encode(secrets.token_bytes(20)).decode()
    app.save_secret("totp_new", secret)
    return {"secret": secret, "qr": qr(f"otpauth://totp/Teo%20OS?secret={secret}&issuer=Teo%20OS")}


def confirm_2fa(code):
    secret, step = app.load_secret("totp_new"), int(time.time()) // 30
    if not secret or not any(hmac.compare_digest(totp(secret, s).encode(), re.sub(r"\s", "", code).encode()) for s in (step - 1, step, step + 1)):
        raise ValueError("Mã chưa đúng. Xem lại mã đang hiện trên điện thoại và giờ của máy.")
    codes = [secrets.token_hex(5) for _ in range(8)]
    app.save_secret("totp", secret)
    app.save_secret("totp_new", "")
    app.put_set("totp_used", "")
    app.put_set("recovery", json.dumps([sha(c) for c in codes]))
    return {"codes": [c[:5] + "-" + c[5:] for c in codes]}


def stop_2fa():
    for k in ("totp", "totp_new", "recovery", "totp_used"):
        app.put_set(k, "")


# ---------- Đăng nhập ----------

def device_name(agent):
    kind = next((k for k in ("iPhone", "iPad", "Android", "Windows", "Mac", "Linux") if k in agent), "Thiết bị lạ")
    return kind + next((" · " + n for k, n in (("Edg", "Edge"), ("CriOS", "Chrome"), ("Firefox", "Firefox"), ("Chrome", "Chrome"), ("Safari", "Safari")) if k in agent), "")


def record(what, detail="", place="máy tính này"):
    """Nhật ký bảo mật, giữ 500 dòng. Không bao giờ ghi mật khẩu, mã hay token vào đây."""
    with app.db() as con:
        con.execute("INSERT INTO security(what,detail,place,created) VALUES(?,?,?,?)", (what[:200], str(detail)[:300], place, app.now()))
        con.execute("DELETE FROM security WHERE id<=(SELECT max(id)-500 FROM security)")


def describe(name, body):
    """Lệnh nào từ giao diện đáng ghi vào nhật ký, viết bằng lời. Không đáng ghi thì trả None."""
    def called(table):
        row = app.one(f"SELECT * FROM {table} WHERE id=?", body.get("id"))
        return row["name"] if row else ""
    on = lambda text, value: ("Bật " if value else "Tắt ") + text
    if name == "connection":
        act, value = body.get("action"), body.get("value")
        text = {"delete": "Xoá kết nối", "login": "Đăng nhập kết nối", "level": f"Đổi quyền kết nối thành {value}", "active": on("kết nối", value)}.get(act)
        return text and (text, called("connections"))
    if name == "person":
        return "Đổi quyền người nhắn tin", called("people")
    if name == "settings":
        return ("Đổi API key" if body["key"] else "Xoá API key", app.BRAINS[body["brain"]]["name"]) if "key" in body else ("Đổi địa chỉ bộ não tự thêm", body["url"]) if "url" in body else None
    if name == "channel":
        return ("Đổi token kênh" if "token" in body or "fields" in body else on("kênh nhắn tin", body.get("on"))), body.get("channel")
    simple = {"password": "Đặt mật khẩu", "staff": "Xoá nhân viên" if body.get("delete") else "Đổi mật khẩu nhân viên" if body.get("id") else "Thêm nhân viên", "hook": "Xoá lệnh tự chạy" if body.get("delete") else "Lưu lệnh tự chạy", "twofa-confirm": "Bật mã 2 lớp", "twofa-off": "Tắt mã 2 lớp", "logout": "Đăng xuất một thiết bị", "remote": on("link điện thoại", body.get("on")),
              "power": on("mục nâng cao", body.get("on")), "plugin": {"on": "Bật plugin", "delete": "Xoá plugin"}.get(body.get("do"), "Tắt plugin"),
              "token": "Xoá mã API hoặc webhook" if body.get("delete") else "Tạo mã API hoặc webhook", "restore": "Hoàn tác dữ liệu", "restart": "Khởi động lại Tèo", "connect": "Thêm kết nối", "github": "Đổi kết nối GitHub", "store-install": "Cài gói từ Store", "store-remove": "Gỡ gói Store", "folder": "Đổi thư mục làm việc"}
    detail = {"staff": "name", "hook": "name", "power": "key", "plugin": "name", "token": "name", "restore": "name", "connect": "service", "store-install": "id", "store-remove": "id", "folder": "path"}.get(name)
    return (simple[name], body.get(detail, "") if detail else "") if name in simple else None


# ---------- Nhân viên ----------
# Chỉ những thứ hộp thư khách cần. Thêm chức năng mới cho app thì nhân viên mặc định KHÔNG vào được.
STAFF_GET = {"gate", "customers", "talks", "bots"}
STAFF_DO = {"read", "reply", "draft", "mode", "seen", "info"}


def staff_may(method, path, raw):
    parts = path.strip("/").split("/")
    if len(parts) < 2 or parts[0] != "api":
        return False
    if method == "GET":
        return parts[1] in STAFF_GET
    if method != "POST":
        return False
    return path in ("/api/customer-file", "/api/leave") or path == "/api/customer" and json.loads(raw or b"{}").get("action") in STAFF_DO


def save_staff(body):
    if body.get("delete"):
        with app.db() as con:
            con.execute("DELETE FROM staff WHERE id=?", (int(body["id"]),))  # phiên đăng nhập mất theo
        return
    password = hashed(str(body["password"]))
    if body.get("id"):
        with app.db() as con:
            con.execute("UPDATE staff SET password=? WHERE id=?", (password, int(body["id"])))
            con.execute("DELETE FROM sessions WHERE staff_id=?", (int(body["id"]),))
        return
    name = str(body["name"]).strip()[:40]
    if not name:
        raise ValueError("Chưa ghi tên nhân viên")
    if app.one("SELECT 1 FROM staff WHERE name=?", name):
        raise ValueError("Đã có nhân viên tên này")
    with app.db() as con:
        con.execute("INSERT INTO staff(name,password) VALUES(?,?)", (name, password))


def login(password, code, agent, name=""):
    with LOCK:  # từng lượt một, để không ai dò song song vượt giới hạn
        if time.time() < wrong["until"]:
            raise ValueError(f"Nhập sai nhiều lần. Thử lại sau {int(wrong['until'] - time.time()) // 60 + 1} phút.")
        if not app.get_set("password"):
            raise ValueError("Chưa đặt mật khẩu. Mở Tèo trên máy tính, vào trang Tài khoản để đặt.")
        worker = app.one("SELECT * FROM staff WHERE name=?", name) if name else None
        good = password_ok(password, worker["password"] if worker else "") if name else password_ok(password)
        twofa = app.get_set("totp") and not name  # mã 2 lớp là của chủ
        if good and twofa and not code.strip():
            return {"need_code": True}
        if not good or twofa and not code_ok(code):
            wrong["count"] += 1
            record("Nhập sai " + ("mã 2 lớp" if good else "mật khẩu"), "", device_name(agent))
            if wrong["count"] >= 5:
                wrong.update(count=0, until=time.time() + 600)
                record("Khoá đăng nhập từ xa 10 phút", "Sai 5 lần")
                app.notify("⚠️ Có người nhập sai mật khẩu 5 lần", "Đăng nhập từ xa bị khoá 10 phút. Nếu không phải bạn, hãy đổi mật khẩu ở trang Tài khoản.", push=False)
            raise ValueError("Mã 2 lớp chưa đúng" if good else "Mật khẩu chưa đúng")
        wrong.update(count=0, until=0.0)
    token, name = secrets.token_urlsafe(32), device_name(agent) + (f" (nhân viên {worker['name']})" if worker else "")
    with app.db() as con:
        con.execute("INSERT INTO sessions(token,device,created,seen,staff_id) VALUES(?,?,?,?,?)", (sha(token), name, app.now(), app.now(), worker and worker["id"]))
    record("Đăng nhập", "", name)
    app.notify("📱 Đăng nhập mới: " + name, "Nếu không phải bạn, vào trang Tài khoản để đăng xuất thiết bị này và đổi mật khẩu.", push=False)
    return {"token": token}


def session_of(cookie):
    m = re.search(r"(?:^|;\s*)teo_session=([\w-]{20,})", cookie or "")
    s = m and app.one("SELECT s.*, t.name AS staff FROM sessions s LEFT JOIN staff t ON t.id=s.staff_id WHERE s.token=?", sha(m[1]))
    if not s:
        return None
    if s["seen"] < (datetime.now() - timedelta(days=DAYS)).strftime("%Y-%m-%dT%H:%M"):
        logout(s["id"])
        return None
    if s["seen"][:13] != app.now()[:13]:
        with app.db() as con:
            con.execute("UPDATE sessions SET seen=? WHERE id=?", (app.now(), s["id"]))
    return s


def logout(id_):
    with app.db() as con:
        con.execute("DELETE FROM sessions WHERE id=?", (id_,))


# ---------- Thông báo đẩy ----------
# Chỉ gửi một tiếng "gõ cửa" không kèm nội dung; điện thoại tự về hỏi Tèo. Apple và Google không đọc được tin nhắn.

P = 2 ** 256 - 2 ** 224 + 2 ** 192 + 2 ** 96 - 1
N = 0xFFFFFFFF00000000FFFFFFFFFFFFFFFFBCE6FAADA7179E84F3B9CAC2FC632551
G = (0x6B17D1F2E12C4247F8BCE6E563A440F277037D812DEB33A0F4A13945D898C296, 0x4FE342E2FE1A7F9B8EE7EB4A7C0F9E162BCE33576B315ECECBB6406837BF51F5)


def add(a, b):
    if not a or not b:
        return a or b
    if a[0] == b[0]:
        if a != b:
            return None
        k = 3 * (a[0] * a[0] - 1) * pow(2 * a[1], -1, P)
    else:
        k = (b[1] - a[1]) * pow(b[0] - a[0], -1, P)
    x = (k * k - a[0] - b[0]) % P
    return x, (k * (a[0] - x) - a[1]) % P


def times(k, point=G):
    out = None
    while k:
        if k & 1:
            out = add(out, point)
        point, k = add(point, point), k >> 1
    return out


def sign(key, data):
    """ECDSA P-256 SHA-256, dạng r||s như JWT ES256 cần."""
    z = int.from_bytes(hashlib.sha256(data).digest(), "big")
    while True:
        k = secrets.randbelow(N - 1) + 1
        r = times(k)[0] % N
        s = pow(k, -1, N) * (z + r * key) % N
        if r and s:
            return r.to_bytes(32, "big") + s.to_bytes(32, "big")


def push_key():
    """(khoá riêng, khoá công khai). Tạo một lần rồi giữ, đổi là mọi điện thoại phải bật lại thông báo."""
    with LOCK:
        if not app.get_set("push_key"):
            app.save_secret("push_key", str(secrets.randbelow(N - 1) + 1))
    key = int(app.load_secret("push_key"))
    x, y = times(key)
    return key, b64(b"\4" + x.to_bytes(32, "big") + y.to_bytes(32, "big"))


def token_for(endpoint):
    key, public = push_key()
    u = urllib.parse.urlsplit(endpoint)
    body = b64(b'{"typ":"JWT","alg":"ES256"}') + "." + b64(json.dumps(
        {"aud": f"{u.scheme}://{u.netloc}", "exp": int(time.time()) + 12 * 3600, "sub": "mailto:owner@example.com"}).encode())
    return f"vapid t={body}.{b64(sign(key, body.encode()))}, k={public}"


def knock(endpoint):
    """Trả về mã HTTP của dịch vụ đẩy."""
    done = subprocess.run(
        [os.path.join(os.environ["SystemRoot"], "System32", "curl.exe"), "-q", "-sS", "-g", "--noproxy", "*", "--proto", "=https", "--ssl-revoke-best-effort",
         "--max-time", "20", "--resolve", files.check_public(endpoint), "-X", "POST", "-H", "@-", "-o", "NUL", "-w", "%{http_code}", "--url", endpoint],
        input=f"TTL: 86400\nUrgency: high\nContent-Length: 0\nAuthorization: {token_for(endpoint)}\n".encode(),
        capture_output=True, timeout=30, creationflags=subprocess.CREATE_NO_WINDOW)
    return int(done.stdout or 0)


def push_all():
    for s in app.rows("SELECT * FROM subs"):
        try:
            code = knock(s["endpoint"])
            if code in (404, 410):  # điện thoại đã tắt thông báo hoặc gỡ app
                with app.db() as con:
                    con.execute("DELETE FROM subs WHERE id=?", (s["id"],))
            elif not 200 <= code < 300:
                print(app.now(), "thông báo đẩy bị từ chối, mã", code)
        except Exception:  # noqa: BLE001 - một điện thoại hỏng không được chặn điện thoại khác
            traceback.print_exc()


def subscribe(session, endpoint):
    if not endpoint.startswith("https://") or len(endpoint) > 1000:
        raise ValueError("Địa chỉ thông báo không hợp lệ")
    files.check_public(endpoint)
    with app.db() as con:
        con.execute("DELETE FROM subs WHERE session_id=? OR endpoint=?", (session["id"], endpoint))
        con.execute("INSERT INTO subs(session_id,endpoint) VALUES(?,?)", (session["id"], endpoint))


# ---------- Tailscale ----------

def tailscale(*args):
    exe = shutil.which("tailscale") or r"C:\Program Files\Tailscale\tailscale.exe"
    if not os.path.exists(exe):
        raise ValueError("Máy này chưa cài Tailscale")
    try:
        done = subprocess.run([exe, *args], capture_output=True, stdin=subprocess.DEVNULL, timeout=25, creationflags=subprocess.CREATE_NO_WINDOW)
    except subprocess.TimeoutExpired as e:
        text = ((e.stdout or b"") + (e.stderr or b"")).decode("utf-8", "replace").strip()
        raise ValueError("Tailscale chưa trả lời. " + text[:300]) from None
    if done.returncode:
        raise ValueError("Tailscale báo lỗi: " + (done.stderr or done.stdout).decode("utf-8", "replace").strip()[:300])
    return done.stdout.decode("utf-8", "replace")


def serving(host):
    """Cổng từ xa đang trỏ vào đâu, "" là chưa mở."""
    web = (json.loads(tailscale("serve", "status", "--json") or "{}").get("Web") or {}).get(host) or {}
    return ((web.get("Handlers") or {}).get("/") or {}).get("Proxy", "")


def remote(on=None):
    """Xem, bật hoặc tắt link cho điện thoại. Chỉ thiết bị trong mạng Tailscale của bạn mở được."""
    info = json.loads(tailscale("status", "--json"))
    if info.get("BackendState") != "Running":
        raise ValueError("Tailscale chưa đăng nhập hoặc đang tắt")
    host = f"{info['Self']['DNSName'].rstrip('.')}:{HTTPS_PORT}"
    target = f"http://127.0.0.1:{app.PORT + 1}"
    current = serving(host)
    if on is not None:
        if current and current != target:
            raise ValueError(f"Cổng {HTTPS_PORT} của Tailscale đang được app khác dùng ({current})")
        if on and not current:
            tailscale("serve", "--bg", f"--https={HTTPS_PORT}", target)
        elif not on and current:
            tailscale("serve", f"--https={HTTPS_PORT}", "off")
        current = serving(host)
        app.put_set("remote_host", host if on else "")
    url = "https://" + host if current == target else ""
    return {"url": url, "qr": qr(url) if url else []}


# ---------- Tự chạy cùng Windows ----------

RUN = r"Software\Microsoft\Windows\CurrentVersion\Run"


def autostart(on=None):
    with winreg.CreateKeyEx(winreg.HKEY_CURRENT_USER, RUN, 0, winreg.KEY_READ | winreg.KEY_WRITE) as key:
        if on:
            exe = os.path.join(sys.base_prefix, "pythonw.exe")
            winreg.SetValueEx(key, "TeoOS", 0, winreg.REG_SZ, f'"{exe}" "{app.ROOT / "app.py"}"')
        elif on is False:
            with contextlib.suppress(FileNotFoundError):
                winreg.DeleteValue(key, "TeoOS")
        try:
            return str(app.ROOT / "app.py") in winreg.QueryValueEx(key, "TeoOS")[0]
        except FileNotFoundError:
            return False


def status(session, is_remote):
    if session and session["staff_id"]:
        return {"remote": True, "staff": session["staff"]}
    out = {"remote": is_remote, "password": bool(app.get_set("password")), "twofa": bool(app.get_set("totp")), "me": session and session["id"],
           "devices": app.rows("SELECT s.id,s.device,s.created,s.seen,EXISTS(SELECT 1 FROM subs WHERE session_id=s.id) AS push FROM sessions s ORDER BY s.seen DESC")}
    if is_remote:
        return {**out, "push_key": push_key()[1]}
    try:
        link = remote()
    except (ValueError, KeyError) as e:
        link = {"url": "", "qr": [], "problem": str(e)}
    return {**out, "workers": app.rows("SELECT id,name FROM staff ORDER BY name"), "link": link, "autostart": autostart(), "codes_left": len(json.loads(app.get_set("recovery") or "[]"))}


def handle(name, body, session):
    """Các lệnh của trang Tài khoản. Tên trong LOCAL_ONLY chỉ chạy được khi ngồi trước máy tính."""
    if name == "password":
        set_password(str(body["password"]))
    elif name == "staff":
        save_staff(body)
    elif name == "leave" and session:
        logout(session["id"])
    elif name == "twofa-start":
        return start_2fa()
    elif name == "twofa-confirm":
        return confirm_2fa(str(body["code"]))
    elif name == "twofa-off":
        stop_2fa()
    elif name == "remote":
        if body["on"] and not app.get_set("password"):
            raise ValueError("Đặt mật khẩu trước rồi mới mở link")
        return remote(bool(body["on"]))
    elif name == "autostart":
        return {"on": autostart(bool(body["on"]))}
    elif name == "logout":
        logout(int(body.get("id") or session["id"]))
    elif name == "push-on":
        if not session:
            raise ValueError("Bật thông báo trên chính điện thoại")
        subscribe(session, str(body["endpoint"]))
    elif name == "push-off" and session:
        with app.db() as con:
            con.execute("DELETE FROM subs WHERE session_id=?", (session["id"],))
    elif name == "push-test":
        app.notify("👋 Tèo gõ cửa thử", "Thấy dòng này trên điện thoại là thông báo đã chạy.")
    else:
        raise ValueError("Không có chức năng này")
    return {"ok": True}


LOCAL_ONLY = {"password", "staff", "twofa-start", "twofa-confirm", "twofa-off", "remote", "autostart"}
