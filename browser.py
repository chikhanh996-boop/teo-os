"""Trình duyệt riêng của Tèo: Chrome hoặc Edge với hồ sơ riêng, điều khiển qua cổng DevTools. Bạn tự đăng nhập trong cửa sổ đó, Tèo không giữ mật khẩu."""
import base64
import contextlib
import json
import os
import socket
import struct
import subprocess
import threading
import time
import urllib.parse
import urllib.request

import files

app = None  # app.py gán vào lúc chạy
LOCK = threading.RLock()
LABEL = """const label=e=>{const secret=e.type==='password';const kind=e.tagName==='A'?'link':e.tagName==='SELECT'?'chọn':e.isContentEditable||e.tagName==='TEXTAREA'?'ô viết':e.tagName==='INPUT'&&!['button','submit','checkbox','radio','image','reset'].includes(e.type)?'ô nhập':e.type==='checkbox'||e.type==='radio'?'ô đánh dấu':'nút';
const name=(e.getAttribute('aria-label')||e.innerText||e.labels?.[0]?.innerText||e.placeholder||e.title||e.alt||e.name||'').replace(/\\s+/g,' ').trim().slice(0,90);
const value=!secret&&'value' in e&&!['ô đánh dấu','nút'].includes(kind)?String(e.tagName==='SELECT'?e.selectedOptions[0]?.text:e.value).slice(0,60):'';return `[${kind}] ${name}${value&&value!==name?' = '+value:''}${e.checked?' ✔':''}`};"""
READ = "(()=>{" + LABEL + """document.querySelectorAll('[data-teo]').forEach(e=>e.removeAttribute('data-teo'));const items=[];let n=0;
for(const e of document.querySelectorAll('a[href],button,input,textarea,select,summary,[role=button],[role=link],[role=tab],[role=menuitem],[role=checkbox],[role=option],[contenteditable=""],[contenteditable=true]')){
const r=e.getBoundingClientRect();if(r.width<3||r.height<3||e.type==='hidden'||e.type==='file'||getComputedStyle(e).visibility==='hidden')continue;if(++n>200)break;e.dataset.teo=n;items.push(n+'. '+label(e))}
return {url:location.href,title:document.title,text:(document.body?.innerText||'').replace(/\\n{3,}/g,'\\n\\n').slice(START,START+12000),left:Math.max(0,(document.body?.innerText||'').length-START-12000),items}})()"""
FIND = "(()=>{" + LABEL + """const e=document.querySelector('[data-teo="N"]');if(!e)return null;e.scrollIntoView({block:'center'});const r=e.getBoundingClientRect();
return {label:label(e),url:location.href,x:r.x+r.width/2,y:r.y+r.height/2,select:e.tagName==='SELECT',write:e.isContentEditable||e.tagName==='TEXTAREA',
secret:e.type==='password'||/cc-|password|one-time/.test(e.autocomplete||''),input:e.tagName==='INPUT'||e.tagName==='TEXTAREA'||e.isContentEditable}})()"""


class Tab:
    """WebSocket tối giản tới một tab: chỉ đủ cho giao thức DevTools trên chính máy này."""

    def __init__(self, url, page=True):
        u = urllib.parse.urlsplit(url)
        self.sock, self.count = socket.create_connection((u.hostname, u.port), 5), 0
        self.sock.settimeout(25)
        self.file = self.sock.makefile("rb")
        key = base64.b64encode(os.urandom(16)).decode()
        self.sock.sendall(f"GET {u.path} HTTP/1.1\r\nHost: {u.netloc}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: {key}\r\nSec-WebSocket-Version: 13\r\n\r\n".encode())
        if b"101" not in self.file.readline():
            raise OSError("trình duyệt không nhận kết nối")
        while self.file.readline() not in (b"\r\n", b""):
            pass
        if page:
            self.send("Page.enable")

    def frame(self, code, data):
        size, mask = len(data), os.urandom(4)
        head = bytes([0x80 | code]) + (bytes([0x80 | size]) if size < 126 else b"\xfe" + struct.pack(">H", size) if size < 65536 else b"\xff" + struct.pack(">Q", size))
        self.sock.sendall(head + mask + bytes(b ^ mask[i % 4] for i, b in enumerate(data)))

    def exact(self, n):
        data = self.file.read(n)
        if len(data) < n:
            raise OSError("trình duyệt đã đóng")
        return data

    def message(self):
        whole = b""
        while True:
            a, b = self.exact(2)
            size = b & 127
            size = struct.unpack(">H", self.exact(2))[0] if size == 126 else struct.unpack(">Q", self.exact(8))[0] if size == 127 else size
            data = self.exact(size)
            if a & 15 == 8:
                raise OSError("trình duyệt đã đóng tab")
            if a & 15 == 9:
                self.frame(10, data)
            elif a & 15 < 3:
                whole += data
                if a & 0x80:
                    return json.loads(whole)

    def post(self, method, **params):
        self.count += 1
        self.frame(1, json.dumps({"id": self.count, "method": method, "params": params}).encode())
        return self.count

    def send(self, method, **params):
        want = self.post(method, **params)
        while True:
            got = self.message()
            if got.get("method") == "Page.javascriptDialogOpening":  # hộp hỏi của trang: luôn chọn Huỷ, không thay người dùng đồng ý
                self.post("Page.handleJavaScriptDialog", accept=got["params"]["type"] == "beforeunload")
            if got.get("id") == want:
                if "error" in got:
                    raise ValueError(got["error"]["message"])
                return got["result"]

    def js(self, code):
        got = self.send("Runtime.evaluate", expression=code, returnByValue=True)
        if "exceptionDetails" in got:
            raise ValueError("trang chưa sẵn sàng, thử đọc lại")
        return got["result"].get("value")

    def settle(self):
        time.sleep(0.7)
        for _ in range(30):
            with contextlib.suppress(ValueError):
                if self.js("document.readyState") == "complete":
                    break
            time.sleep(0.3)

    def close(self):
        with contextlib.suppress(OSError):
            self.file.close()
            self.sock.close()


def http(path, method="GET"):
    port = (app.DATA / "browser/DevToolsActivePort").read_text().split()[0]
    with urllib.request.urlopen(urllib.request.Request(f"http://127.0.0.1:{port}{path}", method=method), timeout=3) as r:
        return json.load(r)


def running():
    try:
        return http("/json/version")
    except (OSError, ValueError, IndexError):
        return None


def start(url="about:blank", hidden=False):
    """Mở cửa sổ trình duyệt của Tèo nếu chưa mở."""
    with LOCK:
        if running():
            return False
        exe = next((p for base in (os.environ.get("ProgramFiles"), os.environ.get("ProgramFiles(x86)")) if base
                    for p in (os.path.join(base, r"Google\Chrome\Application\chrome.exe"), os.path.join(base, r"Microsoft\Edge\Application\msedge.exe")) if os.path.exists(p)), None)
        if not exe:
            raise ValueError("không thấy Chrome hay Edge trên máy")
        home = app.DATA / "browser"
        home.mkdir(exist_ok=True)
        (home / "DevToolsActivePort").unlink(missing_ok=True)
        more = ["--headless=new"] if hidden or os.environ.get("TEO_HEADLESS") else []
        subprocess.Popen([exe, f"--user-data-dir={home}", "--remote-debugging-port=0", "--no-first-run", "--no-default-browser-check", *more, url])
        for _ in range(60):
            time.sleep(0.25)
            if running():
                return True
        raise ValueError("trình duyệt không mở được")


def close():
    if found := running():
        with contextlib.suppress(OSError, ValueError):
            Tab(found["webSocketDebuggerUrl"], page=False).send("Browser.close")
        time.sleep(1)


@contextlib.contextmanager
def top():
    """Tab đang dùng gần nhất."""
    with LOCK:
        if not running():
            raise ValueError("trình duyệt của Tèo chưa mở, dùng do=open với một địa chỉ")
        pages = [p for p in http("/json/list") if p["type"] == "page" and not p["url"].startswith(("devtools:", "chrome-extension:"))]
        if not pages:
            pages = [http("/json/new?about:blank", "PUT")]
        tab = Tab(pages[0]["webSocketDebuggerUrl"])
        try:
            yield tab
        finally:
            tab.close()


def host(url):
    return urllib.parse.urlsplit(url).hostname or ""


def safe(url):
    """Trang trong máy hoặc mạng nhà (kể cả chính Tèo) thì không đọc, không bấm."""
    files.check_public(url)
    return url


def peek(url):
    """Chữ của một trang, xem bằng tài khoản đã đăng nhập trong trình duyệt của Tèo, ở tab riêng rồi đóng."""
    safe(url)
    with LOCK:  # giữ khoá cả lượt: người dùng bấm mở trình duyệt đúng lúc này thì chờ vài giây
        opened = start(hidden=True)
        try:
            tab = Tab(http("/json/new?about:blank", "PUT")["webSocketDebuggerUrl"])
            try:
                tab.send("Page.navigate", url=url)
                tab.settle()
                time.sleep(2)  # trang tự tải thêm chữ sau khi mở
                got = tab.js("({url: location.href, login: [...document.querySelectorAll('input[type=password]')].some(i => i.offsetParent), text: document.body.innerText.slice(0, 200000)})")
            finally:
                with contextlib.suppress(OSError, ValueError):
                    tab.send("Page.close")
                tab.close()
        finally:
            if opened:
                close()
    safe(got["url"])
    if got["login"]:
        raise ValueError("trang đòi đăng nhập, mở trình duyệt của Tèo và đăng nhập lại")
    text = "\n".join(filter(None, (x.strip() for x in got["text"].splitlines())))
    if not text:
        raise ValueError("trang không có chữ")
    return text


def look(n):
    """Tên thật của nút trên trang, để người dùng thấy trước khi đồng ý."""
    with top() as tab:
        found = tab.js(FIND.replace('"N"', f'"{int(n)}"'))
    if not found:
        raise ValueError("không có số này trên trang, đọc lại trang (do=read)")
    safe(found["url"])
    return found


def current():
    with top() as tab:
        return host(safe(tab.js("location.href")))


def page(tab, start_at=0):
    p = tab.js(READ.replace("START", str(max(0, int(start_at or 0)))))
    if not p["url"].startswith("http"):
        raise ValueError("trang đang trống hoặc không đọc được")
    safe(p["url"])
    return (f"Trang: {p['title']}\nĐịa chỉ: {p['url']}\n\n{p['text']}" + (f"\n(còn {p['left']} ký tự, đọc tiếp bằng start)" if p["left"] else "")
            + "\n\nBấm được:\n" + "\n".join(p["items"]))


def run(a, seen):
    """Làm một thao tác đã được phép. seen: nút người dùng đã nhìn thấy trên thẻ xin phép."""
    do = a.get("do")
    if do == "open":
        safe(a["url"])
        start()
    with top() as tab:
        if do == "open":
            got = tab.send("Page.navigate", url=a["url"])
            if got.get("errorText"):
                raise ValueError(f"không mở được trang: {got['errorText']}")
        elif do == "back":
            tab.js("history.back()")
        elif do == "scroll":
            tab.js("scrollBy(0,innerHeight*0.8)")
        elif do == "shot":
            safe(tab.js("location.href"))
            return "Ảnh chụp trang.", [("trình duyệt", tab.send("Page.captureScreenshot", format="jpeg", quality=60)["data"])]
        elif do in ("click", "type"):
            e = tab.js(FIND.replace('"N"', f'"{int(a["n"])}"'))
            if not e or (e["label"], host(e["url"])) != (seen["label"], host(seen["url"])):
                raise ValueError("trang vừa thay đổi, đọc lại rồi thử lại")
            if do == "type" and e["secret"]:
                raise ValueError("đây là ô mật khẩu hoặc thẻ, bảo người dùng tự gõ trong cửa sổ trình duyệt")
            if do == "type" and e["select"]:
                if not tab.js(f"""(()=>{{const e=document.querySelector('[data-teo="{int(a['n'])}"]'),o=[...e.options].find(o=>o.text.trim()==={json.dumps(str(a['text']).strip())});
                    if(!o)return false;e.value=o.value;e.dispatchEvent(new Event('input',{{bubbles:true}}));e.dispatchEvent(new Event('change',{{bubbles:true}}));return true}})()"""):
                    raise ValueError("danh sách không có lựa chọn này")
            elif do == "type" and not e["input"]:
                raise ValueError("đây không phải ô nhập")
            else:
                spot = {"x": e["x"], "y": e["y"], "button": "left", "clickCount": 1 if do == "click" else 3}
                tab.send("Input.dispatchMouseEvent", type="mousePressed", **spot)
                tab.send("Input.dispatchMouseEvent", type="mouseReleased", **spot)
                if do == "type":
                    tab.send("Input.insertText", text=str(a["text"])[:20_000])
                    if a.get("enter"):
                        for kind in ("keyDown", "keyUp"):
                            tab.send("Input.dispatchKeyEvent", type=kind, key="Enter", code="Enter", windowsVirtualKeyCode=13, **({"text": "\r"} if kind == "keyDown" else {}))
        elif do != "read":
            raise ValueError("browser chỉ có do: open, read, click, type, scroll, back, shot")
        if do != "read":
            with contextlib.suppress(OSError):  # bấm xong tab có thể tự đóng
                tab.settle()
    with top() as tab:  # bấm link có thể mở tab mới
        return page(tab, a.get("start"))


# ---------- Người dùng tự xem và bấm ngay trong trang Trình duyệt ----------
KEYS = {"Enter": 13, "Backspace": 8, "Tab": 9, "Escape": 27, "Delete": 46, "ArrowLeft": 37, "ArrowUp": 38, "ArrowRight": 39, "ArrowDown": 40, "Home": 36, "End": 35, "PageUp": 33, "PageDown": 34}


def tabs():
    if not running():
        return []
    return [{"id": p["id"], "title": p["title"] or p["url"], "url": p["url"]} for p in http("/json/list") if p["type"] == "page" and not p["url"].startswith(("devtools:", "chrome-extension:"))]


def view():
    with top() as tab:
        return base64.b64decode(tab.send("Page.captureScreenshot", format="jpeg", quality=65)["data"])


def hand(a):
    """Thao tác do chính người dùng làm, nên không hỏi phép và gõ được cả ô mật khẩu."""
    do = a.get("do")
    if do in ("tab", "close"):
        if a["id"] not in [t["id"] for t in tabs()]:
            raise ValueError("Tab này đã đóng")
        with contextlib.suppress(ValueError):  # Chrome trả lời bằng chữ thường, không phải JSON
            http(f"/json/{'activate' if do == 'tab' else 'close'}/{a['id']}")
        return
    if do == "new":
        http("/json/new?about:blank", "PUT")
        return
    with top() as tab:
        if do == "open":
            text = str(a["url"]).strip()
            url = text if text.startswith(("http://", "https://")) else "https://" + text if "." in text and " " not in text else "https://www.google.com/search?q=" + urllib.parse.quote(text)
            tab.send("Page.navigate", url=url)
        elif do in ("back", "forward", "reload"):
            tab.js({"back": "history.back()", "forward": "history.forward()", "reload": "location.reload()"}[do])
        elif do in ("click", "scroll"):
            w, h = tab.js("[innerWidth,innerHeight]")
            spot = {"x": min(max(float(a["x"]), 0), 1) * w, "y": min(max(float(a["y"]), 0), 1) * h}
            if do == "scroll":
                tab.send("Input.dispatchMouseEvent", type="mouseWheel", deltaX=0, deltaY=max(-2000, min(float(a["by"]), 2000)), **spot)
            else:
                for kind in ("mousePressed", "mouseReleased"):
                    tab.send("Input.dispatchMouseEvent", type=kind, button="left", clickCount=1, **spot)
        elif do == "text":
            tab.send("Input.insertText", text=str(a["text"])[:20_000])
        elif do == "key" and a["key"] in KEYS:
            for kind in ("keyDown", "keyUp"):
                tab.send("Input.dispatchKeyEvent", type=kind, key=a["key"], code=a["key"], windowsVirtualKeyCode=KEYS[a["key"]], **({"text": "\r"} if a["key"] == "Enter" and kind == "keyDown" else {}))
        else:
            raise ValueError("Không có thao tác này")
