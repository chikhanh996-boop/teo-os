"""Chatbot trả lời khách trên Shopee và TikTok Shop.

Tèo tự đi hỏi tin mới nên không cần địa chỉ web công khai. Khoá của app và phiên của shop nằm chung trong ô bí mật bot:<id>.
Cách ký và đường dẫn API tham khảo gói javis.shopee-chat và javis.tiktok-shop-chat (MIT).
"""
import hashlib
import hmac
import json
import re
import threading
import time
import traceback
import urllib.parse
import urllib.request

from channels import request
from customers import EVERY, Messenger, done, set_mode

app = None  # app.py gán vào lúc nạp
SHOPEE = "https://partner.shopeemobile.com"
TIKTOK, TIKTOK_LOGIN, TIKTOK_PAGE = "https://open-api.tiktokglobalshop.com", "https://auth.tiktok-shops.com", "https://services.tiktokshop.com/open/authorize"
EARLY = 900  # gia hạn trước khi phiên hết bấy nhiêu giây
RENEW = threading.Lock()  # mã gia hạn chỉ dùng được một lần, hai luồng cùng gia hạn là mất đăng nhập


def bad(code, text):
    return {"ok": False, "error_code": code, "description": str(text)[:300]}


def hmac_hex(key, text):
    return hmac.new(key.encode(), text.encode(), hashlib.sha256).hexdigest()


class Market(Messenger):
    def send_file(self, user, path):
        raise ValueError("Kênh này chưa gửi được file từ Tèo, bạn gửi trong app bán hàng giúp nhé")

    """Phần chung: giữ phiên, vòng đọc tin, nhận ra tin nhân viên tự trả lời."""

    def __init__(self, row, token):
        self.keys = json.loads(token)
        super().__init__(row, token)

    # Gói con tự viết: page_url, first, renew, call, name_of, talks, messages, say
    def signed_in(self, seen=None):
        """Phiên còn dùng được. seen: phiên vừa bị từ chối, phải thay bằng phiên khác."""
        with RENEW:
            kept = json.loads(app.load_secret(f"bot:{self.id}") or "{}")
            if not kept or self.off.is_set() and not kept.get("access"):
                raise PermissionError("bot này không còn")
            if kept["access"] == seen or kept["until"] < time.time() + EARLY:
                kept |= self.renew(kept)
                app.save_secret(f"bot:{self.id}", json.dumps(kept))
            self.keys = kept
        return kept

    def ask(self, method, path, body=None, within=30, **query):
        """Gọi API bằng phiên của shop. Bị từ chối vì phiên cũ thì gia hạn rồi thử lại đúng một lần."""
        try:
            kept = self.signed_in()
            r = self.call(kept, method, path, body, within, **query)
            if r.get("error_code") == 401:
                r = self.call(self.signed_in(kept["access"]), method, path, body, within, **query)
            return r
        except PermissionError as e:
            return bad(401, e)
        except ValueError as e:
            return bad(500, e)

    def api(self, method, within=30, **p):
        if method == "getMe":
            return self.name_of()
        if method == "sendMessage":
            return self.say(p["chat_id"], p["text"])
        return {"ok": True}  # hai sàn không có dấu đang gõ

    def listen(self):
        seen = {}
        while not self.off.is_set():
            r = self.talks()
            if not r.get("ok"):
                if self.failed(r):
                    self.note = "Shop cần đồng ý lại. Mở bot này và làm lại bước đăng nhập shop."
                    return
                continue
            self.state, self.note = "on", ""
            for talk in r["talks"]:
                if self.off.is_set():
                    return
                if seen.get(talk["id"]) != talk["last"]:
                    try:
                        if self.read(talk):
                            seen[talk["id"]] = talk["last"]
                    except Exception:  # noqa: BLE001 - một cuộc chat lạ không được làm chết cả kênh
                        traceback.print_exc()
                        seen[talk["id"]] = talk["last"]
            self.off.wait(EVERY)

    def read(self, talk):
        r = self.messages(talk)
        if not r.get("ok"):
            return False
        for m in sorted(r["messages"], key=lambda m: m["at"]):
            if m["at"] < self.since or not m["who"]:
                continue
            if m["who"] == "customer":
                self.receive({"user": talk["user"], "name": talk["name"], "id": m["id"], "at": m["at"], "text": m["text"], **({} if m["text"] else {"other": m["other"]})})
            elif m["text"] and not self.mine(talk["user"], m["text"]):
                id_, _ = self.save(talk["user"], talk["name"], "you", m["text"], m["id"], m["at"])
                if id_:  # nhân viên vừa trả lời trong app của sàn: bot nhường
                    done(id_)
                    set_mode(id_, "human")
        return True


class Shopee(Market):
    AUTH = {"error_auth", "invalid_access_token", "invalid_acceess_token", "error_sign"}
    KINDS = {"image": "ảnh", "video": "video", "sticker": "sticker", "item": "một sản phẩm", "order": "một đơn hàng"}

    def __init__(self, row, token):
        super().__init__(row, token)
        self.limit = 500

    @staticmethod
    def page_url(keys, back, state):
        path, now = "/api/v2/shop/auth_partner", int(time.time())
        return f"{SHOPEE}{path}?" + urllib.parse.urlencode({"partner_id": keys["app"], "timestamp": now, "sign": hmac_hex(keys["secret"], f"{keys['app']}{path}{now}"), "redirect": back})

    @staticmethod
    def session(keys, path, **body):
        now = int(time.time())
        url = f"{SHOPEE}{path}?" + urllib.parse.urlencode({"partner_id": keys["app"], "timestamp": now, "sign": hmac_hex(keys["secret"], f"{keys['app']}{path}{now}")})
        r = request(urllib.request.Request(url, json.dumps(body | {"partner_id": int(keys["app"])}).encode(), {"Content-Type": "application/json"}), 30)
        if r.get("offline"):
            raise ValueError(r["description"])
        if r.get("error") or not r.get("access_token"):
            raise PermissionError(f"Shopee từ chối: {r.get('message') or r.get('error') or r.get('description')}"[:300])
        return {"access": r["access_token"], "refresh": r["refresh_token"], "until": time.time() + float(r.get("expire_in") or 14400)}

    @classmethod
    def first(cls, keys, back):
        if not back.get("code") or not str(back.get("shop_id")).isdigit():
            raise ValueError("Địa chỉ vừa dán không có mã của Shopee. Đăng nhập tài khoản chính của shop rồi chép nguyên thanh địa chỉ.")
        return cls.session(keys, "/api/v2/auth/token/get", code=back["code"], shop_id=int(back["shop_id"])) | {"shop": back["shop_id"]}

    def renew(self, kept):
        return self.session(kept, "/api/v2/auth/access_token/get", refresh_token=kept["refresh"], shop_id=int(kept["shop"]))

    def call(self, kept, method, path, body, within, **query):
        now = int(time.time())
        sign = hmac_hex(kept["secret"], f"{kept['app']}{path}{now}{kept['access']}{kept['shop']}")
        url = f"{SHOPEE}{path}?" + urllib.parse.urlencode({"partner_id": kept["app"], "timestamp": now, "access_token": kept["access"], "shop_id": kept["shop"], "sign": sign, **query})
        r = request(urllib.request.Request(url, json.dumps(body).encode() if body else None, {"Content-Type": "application/json"}, method=method), within)
        if r.get("ok") is False:
            return r
        if r.get("error"):
            code = 401 if r["error"] in self.AUTH else 429 if "limit" in str(r["error"]) else 400
            return bad(code, r.get("message") or r["error"])
        return {"ok": True, "data": r.get("response") or r}

    def name_of(self):
        r = self.ask("GET", "/api/v2/shop/get_shop_info")
        return r | {"result": {"display_name": r["data"].get("shop_name")}} if r.get("ok") else r

    def talks(self):
        r = self.ask("GET", "/api/v2/sellerchat/get_conversation_list", direction="older", type="all", page_size=25)
        return r | {"talks": [{"id": c["conversation_id"], "last": c.get("latest_message_id"), "user": str(c["to_id"]), "name": str(c.get("to_name") or "")}
                              for c in r["data"].get("conversations") or []]} if r.get("ok") else r

    def messages(self, talk):
        r = self.ask("GET", "/api/v2/sellerchat/get_message", conversation_id=talk["id"], page_size=25)
        if not r.get("ok"):
            return r
        out = []
        for m in r["data"].get("messages") or []:
            # Trả lời tự động của Shopee cũng đứng tên shop, đừng tưởng đó là nhân viên.
            robot = re.search(r"auto|faq|bot|robot|system", str(m.get("source") or ""), re.I)
            who = "customer" if str(m.get("from_shop_id") or 0) != str(self.keys["shop"]) else "" if robot else "shop"
            out.append({"id": m["message_id"], "at": float(m["created_timestamp"]), "who": who, "other": self.KINDS.get(m.get("message_type"), "loại tin này"),
                        "text": str((m.get("content") or {}).get("text") or "").strip() if m.get("message_type") == "text" else ""})
        return r | {"messages": out}

    def say(self, user, text):
        return self.ask("POST", "/api/v2/sellerchat/send_message", {"to_id": int(user), "message_type": "text", "content": {"text": text}})


class TikTokShop(Market):
    AUTH = {105001, 105002, 105003, 105004, 105005, 106001, 106002, 36009004}

    @staticmethod
    def page_url(keys, back, state):
        return f"{TIKTOK_PAGE}?" + urllib.parse.urlencode({"service_id": keys["service"], "state": state})

    @staticmethod
    def session(keys, path, **query):
        r = request(urllib.request.Request(f"{TIKTOK_LOGIN}{path}?" + urllib.parse.urlencode({"app_key": keys["app"], "app_secret": keys["secret"], **query})), 30)
        if r.get("offline"):
            raise ValueError(r["description"])
        if r.get("code") != 0 or not (r.get("data") or {}).get("access_token"):
            raise PermissionError(f"TikTok Shop từ chối: {r.get('message') or r.get('description')}"[:300])
        return {"access": r["data"]["access_token"], "refresh": r["data"]["refresh_token"], "until": float(r["data"]["access_token_expire_in"])}

    @classmethod
    def first(cls, keys, back):
        if not back.get("code"):
            raise ValueError("Địa chỉ vừa dán không có mã của TikTok Shop. Bấm đồng ý xong rồi chép nguyên thanh địa chỉ.")
        kept = keys | cls.session(keys, "/api/v2/token/get", auth_code=back["code"], grant_type="authorized_code")
        r = cls.call(cls, kept, "GET", "/authorization/202309/shops", None, 30)
        shops = r["data"].get("shops") if r.get("ok") else None
        if not shops:
            raise ValueError("Không đọc được shop nào từ tài khoản này: " + str(r.get("description") or "chưa có shop"))
        return {k: kept[k] for k in ("access", "refresh", "until")} | {"shop": str(shops[0]["id"]), "cipher": shops[0]["cipher"], "title": shops[0].get("name", "")}

    def renew(self, kept):
        return self.session(kept, "/api/v2/token/refresh", refresh_token=kept["refresh"], grant_type="refresh_token")

    def call(self, kept, method, path, body, within, **query):
        query |= {"app_key": kept["app"], "timestamp": int(time.time()), **({"shop_cipher": kept["cipher"]} if "cipher" in kept else {})}
        raw = json.dumps(body, ensure_ascii=False) if body else ""
        sign = hmac_hex(kept["secret"], kept["secret"] + path + "".join(f"{k}{query[k]}" for k in sorted(query)) + raw + kept["secret"])
        r = request(urllib.request.Request(f"{TIKTOK}{path}?" + urllib.parse.urlencode(query | {"sign": sign}), raw.encode() or None,
                                           {"Content-Type": "application/json", "x-tts-access-token": kept["access"]}, method=method), within)
        if r.get("code") == 0:
            return {"ok": True, "data": r.get("data") or {}}
        return r if r.get("ok") is False else bad(401 if r.get("code") in self.AUTH else 400, r.get("message") or r.get("code"))

    def name_of(self):
        r = self.ask("GET", "/customer_service/202309/conversations", page_size=20)
        return r | {"result": {"display_name": self.keys.get("title")}} if r.get("ok") else r

    def talks(self):
        r = self.ask("GET", "/customer_service/202309/conversations", page_size=20)
        if not r.get("ok"):
            return r
        out = []
        for c in r["data"].get("conversations") or []:
            who = next((p for p in c.get("participants") or [] if p.get("role") == "BUYER"), {})
            out.append({"id": str(c["id"]), "last": (c.get("latest_message") or {}).get("id"), "user": str(c["id"]), "name": str(who.get("nickname") or "")})
        return r | {"talks": out}

    def path(self, talk):
        return f"/customer_service/202309/conversations/{urllib.parse.quote(str(talk), safe='')}/messages"

    def messages(self, talk):
        r = self.ask("GET", self.path(talk["id"]), page_size=20, sort_order="DESC", sort_field="create_time")
        if not r.get("ok"):
            return r
        out = []
        for m in r["data"].get("messages") or []:
            try:
                said = json.loads(m.get("content") or "{}")
            except ValueError:
                said = {}
            text = str(said.get("content") or "").strip() if m.get("type") == "TEXT" and isinstance(said, dict) else ""
            who = {"BUYER": "customer", "SHOP": "shop", "CUSTOMER_SERVICE": "shop"}.get((m.get("sender") or {}).get("role"), "")
            out.append({"id": str(m["id"]), "at": float(m["create_time"]), "who": who, "text": text, "other": {"IMAGE": "ảnh", "VIDEO": "video"}.get(m.get("type"), "loại tin này")})
        return r | {"messages": out}

    def say(self, user, text):
        return self.ask("POST", self.path(user), {"type": "TEXT", "content": json.dumps({"content": text}, ensure_ascii=False)})


KINDS = {"shopee": Shopee, "tiktokshop": TikTokShop}


def clean(channel, fields):
    keys = {k: str(fields.get(k) or "").strip() for k in ("app", "secret", "service")}
    if not re.fullmatch(r"\d{1,20}" if channel == "shopee" else r"[\w.-]{1,100}", keys["app"]) or not keys["secret"]:
        raise ValueError("Điền đủ mã app và khoá app")
    if channel == "tiktokshop" and not re.fullmatch(r"\d{5,30}", keys["service"]):
        raise ValueError("Service ID là dãy số trong trang app của TikTok Shop")
    return keys


def link(body):
    """Địa chỉ trang đồng ý của sàn, người dùng tự mở và tự bấm."""
    back = str(body["fields"].get("back") or "").strip()
    if body["channel"] == "shopee" and not back.startswith("https://"):
        raise ValueError("Địa chỉ quay về phải bắt đầu bằng https:// và giống trong app Shopee")
    return {"url": KINDS[body["channel"]].page_url(clean(body["channel"], body["fields"]), back, "teo")}


def token(channel, fields, id_):
    """Đổi địa chỉ người dùng dán về thành phiên của shop. Trả về chuỗi cất vào ô bí mật."""
    keys = clean(channel, fields)
    back = dict(urllib.parse.parse_qsl(urllib.parse.urlsplit(str(fields.get("answer") or "").strip()).query))
    try:
        keys |= KINDS[channel].first(keys, back)
    except PermissionError as e:
        raise ValueError(str(e)) from None
    for b in app.rows("SELECT id FROM bots WHERE channel=? AND id!=?", channel, id_ or 0):
        if json.loads(app.load_secret(f"bot:{b['id']}") or "{}").get("shop") == keys["shop"]:
            raise ValueError("Shop này đang có một chatbot khác trả lời")
    return json.dumps(keys)
