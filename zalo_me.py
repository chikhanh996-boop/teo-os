"""Zalo cá nhân: đăng nhập bằng quét mã QR, rồi dùng chung một phiên cho trang Ứng dụng và cho bot.

Chạy chương trình javis-zalo (MIT, blogminhquy) trong một thư mục nhà riêng, nên không đụng tới phiên Zalo của app khác trên máy.
Đây không phải cách chính thức của Zalo: tài khoản có thể bị khoá.
"""
import atexit
import base64
import contextlib
import json
import os
import re
import shutil
import subprocess
import threading
import traceback

import connect

app = None  # app.py gán
LOCAL_ONLY = {"zalo-me", "zalo-qr"}
PACK = "https://git.javisos.com/javis-zalo/archive/v1.18.0.tar.gz"
WAIT = 150  # giây chờ quét mã, quá thì phải lấy mã mới
# javis-zalo mở thêm một trang web có mã QR cho cả mạng trong nhà; ép nó chỉ nghe trên máy này.
ONLY_HERE = ('const s=require("net").Server.prototype,l=s.listen;s.listen=function(p,h,...a){return l.call(this,p,typeof h==="string"?"127.0.0.1":h,...a)};')
lock = threading.RLock()
state = {"step": "", "note": "", "n": 0}  # step: "" | install | wait | qr | join
held = {"qr": b"", "login": None, "program": None}


def home():
    return app.DATA / "zalo"


def tool():
    return app.DATA / "tools" / "javis-zalo"


def entry():
    return tool() / "node_modules" / "javis-zalo" / "src" / "index.js"


def command(*args):
    return ["node", "-r", str(home() / "only-here.cjs"), str(entry()), *args]


def who():
    """Tài khoản đang đăng nhập: {"id", "name"}, hoặc None."""
    raw = app.get_set("zalo_me")
    return json.loads(raw) if raw else None


def env():
    home().mkdir(parents=True, exist_ok=True)
    (home() / "only-here.cjs").write_text(ONLY_HERE, encoding="utf-8")
    return {"HOME": str(home()), "USERPROFILE": str(home())}


def install():
    node, npm = shutil.which("node"), shutil.which("npm")
    if not node or not npm:
        raise ValueError("Máy chưa có Node.js. Cài bản LTS ở nodejs.org rồi mở lại Tèo.")
    version = subprocess.run([node, "--version"], capture_output=True, text=True, timeout=30, creationflags=app.NO_WINDOW).stdout
    if int((re.match(r"v(\d+)", version) or [0, 0])[1]) < 20:
        raise ValueError(f"Cần Node.js 20 trở lên, máy đang có {version.strip()}.")
    if entry().exists():
        return
    tool().mkdir(parents=True, exist_ok=True)
    r = subprocess.run([npm, "install", "--prefix", str(tool()), "--ignore-scripts", "--omit=dev", "--no-audit", "--no-fund", PACK],
                       capture_output=True, encoding="utf-8", errors="replace", timeout=400, creationflags=app.NO_WINDOW)
    if r.returncode or not entry().exists():
        raise ValueError("Chưa tải được chương trình Zalo: " + (r.stderr or r.stdout)[-300:])


# ---------- Đăng nhập ----------

def login():
    with lock:
        if state["step"]:
            return
        state.update(step="install", note="")
        held["qr"] = b""
        turn = held["login"] = {"off": False, "p": None}
    threading.Thread(target=sign_in, args=(turn,), daemon=True).start()


def sign_in(turn):
    note = ""
    try:
        install()
        stop()  # hai phiên cùng một tài khoản sẽ giành nhau
        with lock:
            if turn["off"]:
                return
            state["step"] = "wait"
            p = turn["p"] = subprocess.Popen(command("--json", "login", "-q", "18931"), stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                                             env={**os.environ, **env(), "ZALO_JSON_MODE": "1"}, encoding="utf-8", errors="replace", creationflags=app.NO_WINDOW)
        timer = threading.Timer(WAIT, app.power.kill, [p])
        timer.start()
        try:
            me = follow(p, turn)
        finally:
            timer.cancel()
            app.power.kill(p)
        if turn["off"]:
            return
        if not me:
            raise ValueError("Mã QR đã hết hạn, bấm lấy mã mới.")
        app.put_set("zalo_me", json.dumps(me))
        state["step"] = "join"
        join()
    except (ValueError, OSError, subprocess.TimeoutExpired) as e:
        note = "" if turn["off"] else str(e)[:400]
    except Exception:  # noqa: BLE001 - trang đang chờ phải biết là hỏng
        traceback.print_exc()
        note = "Lỗi trong app, thử lại giúp mình"
    finally:
        with lock:
            if held["login"] is turn:
                state.update(step="", note=note)
                held.update(login=None, qr=b"")


def follow(p, turn):
    for line in p.stdout:
        try:
            e = json.loads(line)
        except ValueError:
            continue
        kind = e.get("event") if isinstance(e, dict) else None
        if kind == "qr" and not turn["off"]:
            held["qr"] = base64.b64decode(str(e["image"]).split(",")[-1])
            state.update(step="qr", n=state["n"] + 1)
        elif kind == "login_success":
            return {"id": str(e.get("ownId") or ""), "name": str(e.get("name") or "")}
        elif kind == "login_error":
            raise ValueError(f"Zalo báo lỗi: {e.get('message')}")


def join():
    """Vừa đăng nhập xong: có sẵn thẻ kết nối, và bot đang bật thì nối lại."""
    row = app.one("SELECT id FROM connections WHERE service='zalo'")
    if row:
        connect.handle("connection", {"id": row["id"], "action": "test"})
    else:
        connect.add({"service": "zalo"})
    again()


def again():
    for b in app.rows("SELECT id FROM bots WHERE channel='zalome'"):
        app.customers.restart(b["id"])


def cancel():
    with lock:
        turn = held["login"]
        if turn:
            turn["off"] = True
            state.update(step="", note="")
            held.update(login=None, qr=b"")
    if turn and turn["p"]:
        app.power.kill(turn["p"])


def logout():
    cancel()
    stop()
    app.put_set("zalo_me", "")
    for c in app.rows("SELECT id FROM connections WHERE service='zalo'"):
        connect.delete(c["id"])
    again()
    shutil.rmtree(home(), ignore_errors=True)
    if (home() / ".zalo-agent-cli").exists():
        raise ValueError(f"Đã ngắt, nhưng chưa xoá hết phiên đăng nhập. Tắt Tèo rồi xoá thư mục {home()}")


# ---------- Phiên đang chạy ----------

def program():
    with lock:
        if state["step"] in ("install", "wait", "qr"):
            raise ValueError("Zalo đang chờ quét mã QR")
        if not who():
            raise connect.NeedLogin("chưa đăng nhập Zalo cá nhân, bấm Quét mã QR ở thẻ Zalo Agent")
        old = held["program"]
        if not old or old.p.poll() is not None:
            old = held["program"] = connect.Program({"command": " ".join(f'"{w}"' for w in command("mcp", "start")), "set": env()})
        return old


def stop():
    with lock:
        old, held["program"] = held["program"], None
    if old:
        old.stop()


atexit.register(stop)


def call(name, **args):
    r = program().ask("tools/call", {"name": name, "arguments": args})
    text = "".join(str(c.get("text") or "") for c in r.get("content") or [])
    if r.get("isError"):
        raise ValueError(text[:300] or "Zalo báo lỗi")
    with contextlib.suppress(ValueError):
        return json.loads(text)
    return {"text": text}


def outbox():
    path = home() / ".zalo-agent-cli" / "outbox"
    path.mkdir(parents=True, exist_ok=True)
    return path


def status():
    return {"who": who(), **state}


def handle(body):
    {"login": login, "cancel": cancel, "logout": logout}[body["action"]]()
    return status()
