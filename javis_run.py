"""Chạy phần công cụ (plugin.py) của một gói Store trong một chương trình riêng.

Gói viết cho lõi Javis nên cần vài mô-đun của Javis: ở đây dựng lại đúng những hàm các gói đó gọi, đọc dữ liệu của Tèo.
Nhận một JSON ở stdin, trả kết quả ở dòng cuối của stdout, sau mã `mark` để không lẫn với chữ gói tự in ra.
Không nạp mô-đun nào của Tèo: chương trình này chỉ biết những gì power.py đưa cho nó.
"""
import ast
import asyncio
import inspect
import json
import re
import socket
import sqlite3
import ssl
import sys
import time
import types
import urllib.error
import urllib.parse
import urllib.request
import uuid
from datetime import datetime, timedelta
from pathlib import Path


# ---------- httpx, vừa đủ cho các gói ----------
class HTTPError(Exception):
    pass


class ConnectError(HTTPError):
    """Chưa nối được tới máy chủ, nên chắc chắn yêu cầu chưa đi."""


class ConnectTimeout(ConnectError):
    pass


class ReadError(HTTPError):
    """Đứt giữa chừng: có thể máy chủ đã nhận, gói không được tự gửi lại lệnh ghi."""


class ReadTimeout(ReadError):
    pass


class Response:
    def __init__(self, code, content, headers):
        self.status_code, self.content, self.headers = code, content, headers

    @property
    def text(self):
        return self.content.decode("utf-8", "replace")

    def json(self):
        return json.loads(self.content)


class Redirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        new = super().redirect_request(req, fp, code, msg, headers, newurl)
        if new and urllib.parse.urlsplit(newurl)[:2] != urllib.parse.urlsplit(req.full_url)[:2]:
            for name in ("Authorization", "Cookie"):  # khoá không đi theo sang nơi khác
                new.remove_header(name)
        return new


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def plain(value):
    return str(value).lower() if isinstance(value, bool) else "" if value is None else value


class AsyncClient:
    def __init__(self, timeout=30, follow_redirects=False, **_):
        self.timeout = timeout
        self.opener = urllib.request.build_opener(Redirect if follow_redirects else NoRedirect)

    async def __aenter__(self):
        return self

    async def __aexit__(self, *_):
        return None

    async def get(self, url, **more):
        return await self.request("GET", url, **more)

    async def post(self, url, **more):
        return await self.request("POST", url, **more)

    async def request(self, method, url, params=None, json=None, files=None, headers=None):
        if params:
            query = {k: [plain(x) for x in v] if isinstance(v, (list, tuple)) else plain(v) for k, v in params.items()}
            url += ("&" if "?" in url else "?") + urllib.parse.urlencode(query, doseq=True)
        head, body = dict(headers or {}), None
        if files:
            edge = uuid.uuid4().hex
            body = b"".join(f'--{edge}\r\nContent-Disposition: form-data; name="{k}"\r\n\r\n'.encode() + (v[1] if isinstance(v[1], bytes) else str(v[1]).encode()) + b"\r\n"
                            for k, v in files.items()) + f"--{edge}--\r\n".encode()
            head["Content-Type"] = "multipart/form-data; boundary=" + edge
        elif json is not None:
            body = globals()["json"].dumps(json, ensure_ascii=False).encode()
            head["Content-Type"] = "application/json"
        return await asyncio.to_thread(self.send, urllib.request.Request(url, body, {"User-Agent": "Mozilla/5.0", **head}, method=method))

    def send(self, req):
        try:
            with self.opener.open(req, timeout=self.timeout) as r:
                return Response(r.status, r.read(), dict(r.headers))
        except urllib.error.HTTPError as e:
            return Response(e.code, e.read(), dict(e.headers))
        except OSError as e:
            why = getattr(e, "reason", e)
            if isinstance(why, (socket.gaierror, ConnectionRefusedError, ssl.SSLCertVerificationError)):
                raise ConnectError(str(why)) from None
            raise (ReadTimeout if isinstance(why, TimeoutError) else ReadError)(str(why)) from None


# ---------- Kho khách, đọc từ trang Chatbot của Tèo ----------
NAMES = {"telegram": "Telegram", "zalo": "Zalo Bot", "messenger": "Messenger", "shopee": "Shopee", "tiktokshop": "TikTok Shop"}
WHO = {"customer": "customer", "ai": "bot", "you": "human"}


class Customers:
    """Ở Tèo mỗi khách có đúng một cuộc chat, nên id khách cũng là id hội thoại."""

    def __init__(self, path):
        self.con = sqlite3.connect(path, timeout=15)
        self.con.row_factory = sqlite3.Row

    def talk(self, r):
        return {"id": r["id"], "sender_type": WHO.get(r["who"], r["who"]), "sender_name": "", "created_at": stamp(r["created"]), "message_type": "text", "text": r["text"], "metadata": {}}

    def find(self, channel="", tag="", q="", days=0, bot_id="", limit=50, id_=0):
        like = f"%{q}%"
        since = f"{datetime.now() - timedelta(days=days):%Y-%m-%dT%H:%M:%S}" if days else ""
        found = self.con.execute(
            "SELECT c.*, b.name AS bot, b.channel, (SELECT COUNT(*) FROM talks WHERE customer_id=c.id) AS n, (SELECT MIN(created) FROM talks WHERE customer_id=c.id) AS first, "
            "(SELECT MAX(id) FROM talks WHERE customer_id=c.id) AS tail FROM customers c JOIN bots b ON b.id=c.bot_id WHERE (?='' OR b.channel=?) AND (?='' OR c.bot_id=?) AND (?=0 OR c.id=?) "
            "AND c.last>=? AND (?='' OR c.name LIKE ? OR c.phone LIKE ? OR c.email LIKE ? OR c.note LIKE ? OR c.user LIKE ?) ORDER BY c.last DESC",
            (channel, channel, str(bot_id), str(bot_id), id_, id_, since, q, *[like] * 5)).fetchall()
        out = []
        for r in found:
            tags = [t.strip() for t in r["tags"].split(",") if t.strip()]
            if tag and tag.lower() not in [t.lower() for t in tags]:
                continue
            tail = self.con.execute("SELECT * FROM talks WHERE id=?", (r["tail"],)).fetchone()
            note = "\n".join(x for x in (r["note"], r["phone"] and "SĐT: " + r["phone"], r["email"] and "Email: " + r["email"]) if x)
            last = stamp(tail["created"]) if tail else stamp(r["last"])
            out.append({"id": r["id"], "name": r["name"], "channel": r["channel"], "channel_label": NAMES.get(r["channel"], r["channel"]), "account_name": r["bot"],
                        "external_user_id": r["user"], "tags": tags, "note": note, "so_tin": r["n"], "first_seen_at": stamp(r["first"]), "last_seen_at": last,
                        "title": r["name"], "customer_name": r["name"], "external_chat_id": r["user"], "bot_id": r["bot_id"], "chat_type": "private", "mode": r["mode"], "customer_id": r["id"],
                        "last_message": tail["text"] if tail else "", "last_sender_type": WHO.get(tail["who"], "") if tail else "", "last_message_at": last,
                        "unread_count": r["unread"], "message_count": r["n"], "customer_tags": tags})
            if len(out) >= limit:
                break
        return out

    def module(self):
        m = types.ModuleType("conversations")
        one = lambda id_: next(iter(self.find(id_=int(id_))), None) if int(id_) else None
        m.danh_sach_khach = lambda channel="", tag="", q="", days=0, limit=50: self.find(channel, tag, q, days, limit=limit)
        m.danh_sach = lambda channel="", bot_id="", q="", limit=50: self.find(channel, q=q, bot_id=bot_id, limit=limit)
        m.khach = m.chi_tiet = one
        m.hoi_thoai_cua_khach = lambda id_: [c for c in [one(id_)] if c]
        m.tin_nhan = lambda id_, limit=50: [self.talk(r) for r in reversed(self.con.execute("SELECT * FROM talks WHERE customer_id=? ORDER BY id DESC LIMIT ?", (int(id_), limit)).fetchall())]
        m.tim_tin = lambda q, channel="", limit=40: [self.talk(r) | {"conversation_id": r["customer_id"], "customer_name": r["name"], "channel": r["channel"]} for r in self.con.execute(
            "SELECT t.*, c.name, b.channel FROM talks t JOIN customers c ON c.id=t.customer_id JOIN bots b ON b.id=c.bot_id WHERE t.text LIKE ? AND (?='' OR b.channel=?) ORDER BY t.id DESC LIMIT ?",
            (f"%{q}%", channel, channel, limit))]
        m.cho_tra_loi = self.waiting
        m.thong_ke = lambda bot_id="", channel="": self.counts(self.find(channel, bot_id=bot_id, limit=10**9))
        m.thong_ke_khach = self.stats
        m.dat_tag_khach = self.set_tags
        m.dat_ghi_chu_khach = lambda id_, text: self.write("UPDATE customers SET note=? WHERE id=?", text[:2000], int(id_))
        return m

    def write(self, sql, *values):
        with self.con:
            self.con.execute(sql, values)

    def set_tags(self, id_, tags):
        tags = list(dict.fromkeys(t.replace(",", " ").strip()[:40] for t in tags if t.strip()))[:30]
        self.write("UPDATE customers SET tags=? WHERE id=?", ", ".join(tags), int(id_))
        return tags

    def waiting(self, hours=2, limit=50, channel=""):
        edge = time.time() - hours * 3600
        found = [c for c in self.find(channel, limit=10**9) if c["last_sender_type"] == "customer" and c["last_message_at"] <= edge and c["mode"] != "off"]
        return sorted(found, key=lambda c: c["last_message_at"])[:limit]

    def counts(self, found):
        return {"hoi_thoai": len(found), "tin_nhan": sum(c["message_count"] for c in found), "chua_doc": sum(c["unread_count"] > 0 for c in found)}

    def stats(self, days=7, channel=""):
        found, new, tags = self.find(channel, limit=10**9), {}, {}
        for c in found:
            for t in c["tags"]:
                tags[t] = tags.get(t, 0) + 1
            if c["first_seen_at"] > time.time() - days * 86400:
                day = f"{datetime.fromtimestamp(c['first_seen_at']):%Y-%m-%d}"
                new[day] = new.get(day, 0) + 1
        return {"khach": len(found), "khach_moi_theo_ngay": dict(sorted(new.items())), "theo_tag": tags, "cho_tra_loi": len(self.waiting(2, 10**9, channel))}


def stamp(text):
    return datetime.fromisoformat(text).timestamp() if text else 0.0


# ---------- Chạy ----------
class Kept(dict):
    """Từ điển ghi ngay ra đĩa. Gói lên đơn dùng nó để nhớ đơn vừa tạo, mất trí nhớ này là có thể tạo trùng đơn thật."""

    def __init__(self, path):
        super().__init__(ast.literal_eval(path.read_text(encoding="utf-8")) if path.exists() else {})
        self.path = path

    def __setitem__(self, key, value):
        super().__setitem__(key, value)
        self.path.write_text(repr(dict(self)), encoding="utf-8")


class Context:
    def __init__(self, order):
        self.vault_root, self.data_dir, self.slug, self.tools = Path(order["folder"]), Path(order["data"]), order["slug"], {}
        self.data_dir.mkdir(parents=True, exist_ok=True)

    def register_tool(self, name, description, handler, min_mode="full", schema=None, **_):
        self.tools[name] = {"name": name, "about": description, "schema": schema or {}, "needs": {"readonly": "read", "safe": "draft"}.get(min_mode, "full"), "handler": handler}


def modules(order, patch):
    """Các mô-đun Javis mà gói sẽ import."""
    made = {n: types.ModuleType(n) for n in ("httpx", "mcp_store", "winproc")}
    for kind in (AsyncClient, HTTPError, ConnectError, ConnectTimeout, ReadError, ReadTimeout):
        setattr(made["httpx"], kind.__name__, kind)
    made["mcp_store"].list_connections = lambda: [{k: v for k, v in c.items() if k != "secrets"} for c in order["conns"]]
    made["mcp_store"].connection_secrets = lambda id_: next((dict(c["secrets"]) for c in order["conns"] if c["id"] == id_), {})
    made["mcp_store"].update_connection = lambda id_, change: patch.setdefault(str(id_), {}).update(change["fields"])
    made["winproc"].kwargs_no_window = lambda: {"creationflags": 0x08000000}
    made["winproc"].kill_tree = lambda pid: __import__("subprocess").run(["taskkill", "/F", "/T", "/PID", str(pid)], capture_output=True, creationflags=0x08000000)
    if order.get("db"):
        made["conversations"] = Customers(order["db"]).module()
    return made


def main():
    order = json.loads(sys.stdin.buffer.read())
    sys.path.pop(0)  # thư mục của Tèo: gói không được nạp nhầm mô-đun của app
    patch, out = {}, {}
    try:
        sys.modules.update(modules(order, patch))
        place = Path(order["place"]) / "plugin.py"
        pack = types.ModuleType("goi_store")
        pack.__file__ = str(place)
        sys.modules["goi_store"] = pack
        exec(compile(place.read_bytes(), str(place), "exec"), pack.__dict__)
        ctx = Context(order)
        if hasattr(pack, "_vua_tao"):
            pack._vua_tao = Kept(ctx.data_dir / "vua-tao.txt")
        pack.register(ctx)
        if order["do"] == "tools":
            out["tools"] = [{k: v for k, v in t.items() if k != "handler"} for t in ctx.tools.values()]
        else:
            said = ctx.tools[order["tool"]]["handler"](order["args"], ctx)
            if inspect.isawaitable(said):
                said = asyncio.run(wait(said))
            said = said if isinstance(said, str) else json.dumps(said, ensure_ascii=False, default=str)
            out["text"] = re.sub(r"\bJavis( OS)?\b", "Tèo", said.replace("trang Kết nối", "trang Ứng dụng"))[:40_000]
    except Exception as e:  # noqa: BLE001 - gói của người khác, hỏng kiểu gì cũng phải báo lại được
        out["error"] = f"{type(e).__name__}: {e}"[:1500]
    print("\n" + order["mark"] + json.dumps(out | {"patch": patch}, ensure_ascii=False), flush=True)


async def wait(what):
    return await what


if __name__ == "__main__":
    main()
