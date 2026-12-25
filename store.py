"""Store: xem danh mục gói công khai của Javis OS, tải về, cho người dùng xem bên trong rồi mới cài.

Gói chỉ thành chữ trong Tèo: kỹ năng, trợ lý, quy trình, và thẻ kết nối. Mã kèm trong gói không bao giờ tự chạy lúc cài.
"""
import hashlib
import io
import json
import re
import shutil
import sys
import threading
import time
import zipfile
from pathlib import Path, PurePosixPath

import connect
import extra
import files
import jobs

sys.path.append(str(Path(__file__).resolve().parent / "lib"))
import yaml  # noqa: E402

app = None  # app.py gán vào lúc chạy
SCHEMA = """
CREATE TABLE IF NOT EXISTS packs(id TEXT PRIMARY KEY, name TEXT, kind TEXT, version TEXT, source TEXT, made TEXT DEFAULT '{}', services TEXT DEFAULT '{}', created TEXT);
"""
LOCAL_ONLY = {"store-look", "store-install", "store-remove", "store-refresh"}
HOMES = ("https://git.javisos.com/javis-store/raw/", "https://raw.githubusercontent.com/blogminhquy/javis-store/main/")
FRESH = 12 * 3600
MAX_ZIP, MAX_OPEN, MAX_FILES = 20_000_000, 80_000_000, 3000
CODE = {".py", ".js", ".mjs", ".cjs", ".ts", ".sh", ".ps1", ".bat", ".cmd", ".rb", ".exe", ".dll"}
ID = re.compile(r"[a-z0-9]+(?:[._-][a-z0-9]+)*")
LOCK = threading.Lock()
LOOKED = {}  # gói vừa mở ra cho xem, chờ người dùng bấm Cài
GOOGLE = "Tèo có sẵn thẻ Google ở trang Ứng dụng, dùng thẻ đó."
READY = "Tèo đã có sẵn dịch vụ này ở trang Ứng dụng."
OWN_LOGIN = "Kết nối này cần kiểu đăng nhập riêng của Javis, Tèo chưa làm được."
# Gói biết trước là không cài được, để khỏi mời bấm rồi mới báo.
RISKY = "Cách đăng nhập quét mã QR của gói này dễ làm tài khoản bị khoá, nên Tèo không mang sang."
NOT_HERE = {"javis.google-workspace": GOOGLE, "javis.google-tasks": GOOGLE, "javis.google-sheets": GOOGLE, "javis.gmail": GOOGLE, "javis.google-calendar": GOOGLE,
            **dict.fromkeys(["javis.shopify", "javis.meta-ads-graph", "javis.composio", "javis.google-ads", "javis.google-analytics", "javis.notebooklm", "javis.google-tag-manager", "javis.zalo"], READY),
            **dict.fromkeys(["javis.shopee-chat", "javis.tiktok-shop-chat"], "Tèo đã có sẵn kênh này: trang Chatbot, bấm Tạo chatbot rồi chọn kênh."),
            "javis.whatsapp": RISKY + " WhatsApp chính thức có ở trang Kênh Admin.", "javis.wechat": RISKY,
            "javis.google-keep": "Google không cho app khác vào Keep bằng cách an toàn. Gói này cần một mã mở được cả tài khoản Google của bạn, nên Tèo không mang sang.",
            "javis.gate": "Gói này cần địa chỉ web công khai. Tèo có sẵn API và webhook ở trang Hệ thống."}
# Gói có mã đã thử chạy được qua javis_run.py → các kết nối có sẵn của Tèo mà gói cần.
RUNS_HERE = {"javis.pricing": [], "javis.facebook-monitor": [], "javis.crm": [], "javis.tts-dropship": [], "javis.cloudflare-deploy": ["cloudflare"]}


# ---------- Danh mục ----------
def grab(rel, limit=MAX_ZIP):
    """Tải một file của kho. Nơi thứ nhất hỏng thì hỏi nơi thứ hai, cùng nội dung."""
    error = ""
    for home in HOMES:
        try:
            raw, code, _, _ = files.curl(home + rel, limit, 90)
            if code == 200:
                return raw
            error = f"kho báo lỗi {code}"
        except (ValueError, OSError) as e:
            error = str(e)
    raise ValueError("chưa tải được từ kho: " + error)


def catalogue(renew=False):
    kept = app.DATA / "store" / "index.json"
    old = kept.exists()
    if renew or not old or time.time() - kept.stat().st_mtime > FRESH:
        try:
            raw = grab("index.json")
            if not isinstance(json.loads(raw)["packs"], list):
                raise ValueError("danh mục hỏng")
            kept.parent.mkdir(exist_ok=True)
            kept.write_bytes(raw)
        except (ValueError, KeyError, TypeError):
            if renew or not old:
                raise ValueError("Chưa tải được danh mục Store, kiểm tra mạng rồi bấm Làm mới") from None
    return [p for p in json.loads(kept.read_bytes())["packs"] if ID.fullmatch(str(p.get("id"))) and re.fullmatch(r"dist/[\w.-]+\.zip", p["download"]["url"])]


def say(value):
    return str((value.get("vi") or value.get("en") or "") if isinstance(value, dict) else value or "")


def web(url):
    return url if str(url).startswith("https://") else ""


def why_not(p):
    if p["kind"] in ("tool", "bundle") and p["id"] not in RUNS_HERE and p["id"] not in NOT_HERE:
        return "Gói này viết riêng cho lõi của Javis nên không chạy được trong Tèo."
    return NOT_HERE.get(p["id"], "")


def status():
    have = {r["id"]: r["version"] for r in app.rows("SELECT id,version FROM packs")}
    out = []
    for p in catalogue():
        author, up = p.get("author") or {}, p.get("upstream") or {}
        out.append({"id": p["id"], "kind": p["kind"], "name": say(p["name"]), "about": say(p.get("description")), "version": p["version"], "author": author.get("name", ""),
                    "group": say(p.get("category_label")) or "Khác", "code": p.get("tier") == "code", "updated": p.get("updated", ""), "license": p.get("license") or "",
                    "source": web(p.get("source") or p.get("homepage")), "repo": up.get("repo", ""), "synced": up.get("synced", ""),
                    "size": p["download"]["size"], "icon": bool(p.get("icon")), "no": why_not(p), "have": have.get(p["id"], "")})
    known = {p["id"] for p in out}
    mine = [r | {"no": "", "have": r["version"], "group": "Từ tệp .zip", "about": "Gói bạn cài từ tệp.", "author": "", "code": False, "icon": False, "gone": True}
            for r in app.rows("SELECT id,name,kind,version FROM packs") if r["id"] not in known]
    return {"packs": mine + out}


def icon(pack_id):
    """Hình của gói, tải một lần rồi giữ lại. Trang không được phép tự tải hình từ internet."""
    kept = app.DATA / "store" / "icons" / pack_id
    if ID.fullmatch(pack_id) and not kept.exists():
        path = next((p["icon"] for p in catalogue() if p["id"] == pack_id and re.fullmatch(r"packs/[\w./-]+", str(p.get("icon"))) and ".." not in p["icon"]), None)
        if path:
            raw = grab(path, 1_000_000)
            kept.parent.mkdir(parents=True, exist_ok=True)
            kept.write_bytes(raw)
    raw = kept.read_bytes() if ID.fullmatch(pack_id) and kept.exists() else b""
    kind = "image/png" if raw[:4] == b"\x89PNG" else "image/jpeg" if raw[:2] == b"\xff\xd8" else "image/webp" if raw[8:12] == b"WEBP" else ""
    if not kind:
        raise ValueError("Gói này không có hình")
    return raw, kind


# ---------- Mở gói ra xem ----------
def split_md(raw):
    """Tách phần khai báo đầu file .md và nội dung."""
    text = raw.decode("utf-8-sig", "replace").replace("\r\n", "\n")
    head = re.match(r"---\n(.*?)\n---[ \t]*(?:\n|$)", text, re.S)
    if not head:
        return {}, text.strip()
    try:
        meta = yaml.safe_load(head[1])
    except (yaml.YAMLError, ValueError):  # nhiều tác giả viết dấu hai chấm mà quên ngoặc kép
        meta = {k: v.strip(" \"'") for k, v in re.findall(r"^(name|description|slug|role): *(.+)$", head[1], re.M)}
    return meta if isinstance(meta, dict) else {}, text[head.end():].strip()


def open_zip(raw):
    """Đọc hết gói vào bộ nhớ, có giới hạn. Đường dẫn lạ thì từ chối cả gói."""
    if len(raw) > MAX_ZIP:
        raise ValueError("Gói quá lớn (trên 20 MB)")
    try:
        with zipfile.ZipFile(io.BytesIO(raw)) as z:
            items = [i for i in z.infolist() if not i.is_dir()]
            if len(items) > MAX_FILES or sum(i.file_size for i in items) > MAX_OPEN:
                raise ValueError("Gói quá lớn khi bung ra")
            for i in items:
                if re.search(r'[\\:*?"<>|\x00-\x1f]', i.filename) or any(p.strip(". ") == "" or p != p.rstrip(". ") for p in i.filename.split("/")):
                    raise ValueError("Gói có đường dẫn không an toàn: " + i.filename[:100])
            return {i.filename: z.read(i) for i in items}
    except (zipfile.BadZipFile, RuntimeError, NotImplementedError, zipfile.zlib.error):
        raise ValueError("File .zip này bị hỏng hoặc có mật khẩu") from None


def read_pack(raw, listed=None):
    data = open_zip(raw)
    sheet = next((n for n in sorted(data, key=len) if n.rsplit("/", 1)[-1] == "javis-pack.yaml"), None)
    root = sheet[:-len("javis-pack.yaml")] if sheet else ""
    try:
        about = yaml.safe_load(data[sheet].decode("utf-8", "replace")) if sheet else {}
    except yaml.YAMLError:
        raise ValueError("Gói này khai báo sai định dạng") from None
    about = about if isinstance(about, dict) else {}
    pack = {"id": listed["id"] if listed else "", "name": say(listed["name"] if listed else about.get("name")), "kind": listed["kind"] if listed else "skill",
            "version": str(listed["version"] if listed else about.get("version") or "1"), "license": str((listed or about).get("license") or ""),
            "skills": [], "roles": [], "flows": [], "services": {}, "plugins": [], "scripts": [], "notes": []}
    homes = sorted((n[:-len("SKILL.md")] for n in data if n.startswith(root) and n.rsplit("/", 1)[-1] == "SKILL.md"), key=len)
    homes = [h for i, h in enumerate(homes) if not any(h.startswith(o) for o in homes[:i])]
    for h in sorted(homes):
        meta, body = split_md(data[h + "SKILL.md"])
        folder = PurePosixPath(h).name
        inside = {n[len(h):]: v for n, v in data.items() if n.startswith(h) and n != h + "SKILL.md"}
        pack["skills"].append({"name": str(meta.get("name") or folder or "Kỹ năng mới")[:120], "description": str(meta.get("description") or "")[:1024], "body": body, "files": inside})
        pack["scripts"] += [f"{folder}/{n}" for n in inside if PurePosixPath(n).suffix.lower() in CODE]
    for n in sorted(data):
        if re.fullmatch(re.escape(root) + r"agents/[^/]+\.md", n):
            meta, body = split_md(data[n])
            role = str(meta.get("role") or meta.get("description") or "")
            emoji = str(meta.get("emoji") or "")
            pack["roles"].append({"slug": str(meta.get("slug") or PurePosixPath(n).stem), "name": str(meta.get("name") or PurePosixPath(n).stem)[:120],
                                  "avatar": emoji if len(emoji) <= 12 else "", "prompt": f"{role}\n\n{body}".strip(), "skills": [str(s) for s in meta.get("skills") or []]})
        elif re.fullmatch(re.escape(root) + r"workflows/[^/]+\.md", n):
            meta, _ = split_md(data[n])
            steps = [s for s in meta.get("steps") or [] if isinstance(s, dict)]
            if steps:
                pack["flows"].append({"name": str(meta.get("name") or PurePosixPath(n).stem)[:120], "description": str(meta.get("description") or ""), "steps": steps})
        elif re.fullmatch(re.escape(root) + r"connectors/[^/]+\.json", n):
            made = json.loads(data[n])
            try:
                key, service = as_service(made, pack["id"] in RUNS_HERE)
                pack["services"][key] = service
            except ValueError as e:
                pack["notes"].append(f"{say(made.get('name'))}: {e}")
    if pack["id"] in RUNS_HERE:
        for n in sorted(data):
            if found := re.fullmatch(re.escape(root) + r"plugins/([a-z0-9-]+)/plugin\.py", n):
                home = n[:-len("plugin.py")]
                meta = yaml.safe_load(data.get(home + "plugin.yaml", b"{}").decode("utf-8", "replace")) or {}
                pack["plugins"].append({"slug": found[1], "name": str(meta.get("name") or found[1]), "description": str(meta.get("description") or pack["name"]).replace("Javis", "Tèo"),
                                        "files": {m[len(home):]: v for m, v in data.items() if m.startswith(home)}})
        pack["notes"].append("Cài xong, công cụ của gói vẫn TẮT. Vào trang Công cụ xem mã rồi bật.")
    elif any(n.startswith((root + "plugins/", root + "channels/")) for n in data):
        pack["notes"].append("Phần công cụ viết cho lõi Javis được bỏ qua, Tèo không chạy nó.")
    if not listed:
        first = (pack["skills"] + pack["roles"] + pack["flows"] + [{"name": s["name"]} for s in pack["services"].values()] + [{"name": ""}])[0]["name"]
        pack["name"] = pack["name"] or first
        pack["id"] = "tep." + (jobs.slug(pack["name"]) or "goi")
        pack["kind"] = "skill" if pack["skills"] else "workflow" if pack["flows"] else "agent" if pack["roles"] else "connector"
    if not (pack["skills"] or pack["roles"] or pack["flows"] or pack["services"] or pack["plugins"]):
        raise ValueError("Gói này không có gì Tèo cài được. " + " ".join(pack["notes"]) if pack["notes"] else "Trong file không thấy kỹ năng (SKILL.md), trợ lý hay quy trình nào")
    return pack


def as_service(c, with_code=False):
    """Đổi khai báo kết nối của Javis sang thẻ dịch vụ của Tèo. with_code: gói tự gọi dịch vụ bằng mã, thẻ chỉ giữ khoá."""
    auth, shop = c.get("auth") or {}, c.get("transport")
    asked = [f for f in auth.get("fields") or [] if isinstance(f, dict)]
    steps = [[s["text"], s.get("link_label") or "Mở trang", s["link"]] if web(s.get("link")) else s["text"] for s in auth.get("steps") or [] if isinstance(s, dict) and s.get("text")]
    steps += [[s["label"], "Mở trang", s["url"]] for s in (auth.get("setup") or {}).get("links", []) if web(s.get("url"))] if not steps else []
    steps = steps or [line for line in say(auth.get("guide")).split("\n") if line.strip()][:12]
    # Lời hướng dẫn viết cho Javis, đổi tên cho khỏi nhầm.
    ours = lambda t: re.sub(r"\bJavis( OS)?\b", "Tèo", t)
    steps = [[ours(s[0]), ours(s[1]), s[2]] if isinstance(s, list) else ours(s) for s in steps]
    logo = str(c.get("icon") or "").rsplit("/", 1)[-1]
    logo = logo if (app.ROOT / "static" / "logos" / logo).is_file() else ""
    service = {"name": say(c.get("name"))[:60], "group": say(c.get("category"))[:40] or "Khác", "logo": logo, "about": ours(say(c.get("description"))), "steps": steps, "warn": "Thẻ này cài từ Store, chưa được thử với tài khoản thật. Chỉ nối dịch vụ bạn tin.",
               "fields": [{"key": f["key"], "label": ours(say(f.get("label")) or f["key"]), "hint": ours(say(f.get("placeholder")))[:120], "optional": bool(f.get("optional")), "secret": not re.search(r"(_id|_url|email|retailer|agent)$", f["key"])} for f in asked]}
    if with_code and shop == "http" and not c.get("url") and auth.get("type") == "apikey":
        service |= {"kind": "keys", "warn": "Thẻ này giữ khoá cho công cụ của gói. Tèo không thử khoá lúc nối, hãy nhờ Tèo dùng thử một lần ngay sau đó."}
    elif shop == "stdio":
        if auth.get("type") not in ("apikey", "none") or c.get("isolate_home") or any(not f.get("env") for f in asked):
            raise ValueError(OWN_LOGIN)
        words = [str(c["command"]), *map(str, c.get("args") or [])]
        if words[0] not in ("npx", "uvx") or any(re.search(r"[\s\"'&|^%]", w) for w in words):
            raise ValueError("Lệnh chạy của kết nối này không an toàn.")
        for f, shown in zip(asked, service["fields"]):
            if "json" in shown["label"].lower() and re.search(r"(CREDENTIALS|PATH)$", f["env"]):
                shown |= {"label": "Đường dẫn tới file JSON của service account", "hint": r"C:\...\khoa.json", "secret": False}
        need = "Node.js" if words[0] == "npx" else "uv"
        service |= {"kind": "stdio", "command": " ".join(words), "set": {str(k): str(v) for k, v in (c.get("env") or {}).items()}, "env": {f["key"]: f["env"] for f in asked},
                    "warn": f"Kết nối này tải và chạy một chương trình trên máy bạn, với quyền của bạn, và cần cài {need} trước. Mức quyền của Tèo không ngăn được nó. Chỉ dùng thứ bạn tin."}
    elif shop == "http":
        url = c.get("url") or c.get("url_template") or ""
        hole = re.fullmatch(r"\{(\w+)\}(/[\w/.-]*)", url)
        if not hole:
            connect.safe_url(url or "không có")
        if auth.get("type") == "oauth":
            service["kind"] = "oauth"
            if auth.get("authorize_url"):
                scope = str(auth.get("scope_sep") or " ").join(auth.get("scopes") or [])
                own = auth.get("scope_param")
                service |= {"authorize_url": connect.safe_url(auth["authorize_url"]), "token_url": connect.safe_url(auth["token_url"]), "scope": "" if own else scope,
                            "extra": {**(auth.get("authorize_params") or {}), **({own: scope} if own else {})},
                            "steps": ["Tạo app trên trang của dịch vụ, dán địa chỉ quay về này vào app: {redirect}", *steps]}
            elif asked:
                raise ValueError(OWN_LOGIN)
        else:
            head = next((f["header"] for f in asked if f.get("header")), "")
            if ":" not in head:
                raise ValueError(OWN_LOGIN)
            service |= {"kind": "key", "header": head}
        service["url"] = url
        if hole:
            service["url_from"] = [hole[1], hole[2]]
        if str(url).split("/")[2:3] and url.split("/")[2].endswith(".googleapis.com"):
            service["stateless"] = True
    else:
        raise ValueError(OWN_LOGIN)
    return str(c["id"]), service


def show(pack):
    """Những gì người dùng cần thấy trước khi bấm Cài."""
    count = sum(len(pack[k]) for k in ("skills", "roles", "flows", "services", "plugins"))
    notes = pack["notes"] + ([f"Gói này thêm một lúc {count} mục. Nên cài từng gói lẻ để danh sách của bạn gọn hơn."] if count > 60 else [])
    old = app.one("SELECT version FROM packs WHERE id=?", pack["id"])
    return {k: pack[k] for k in ("id", "name", "kind", "version", "license")} | {
        "items": [[label, [i["name"] for i in (pack[k].values() if k == "services" else pack[k])]] for k, label in
                  (("skills", "Kỹ năng"), ("roles", "Trợ lý"), ("flows", "Quy trình"), ("services", "Thẻ kết nối"), ("plugins", "Công cụ có chạy mã")) if pack[k]],
        "scripts": pack["scripts"], "runs": [s["command"] for s in pack["services"].values() if s["kind"] == "stdio"], "notes": notes, "have": old["version"] if old else ""}


def look(raw, listed=None):
    pack = read_pack(raw, listed)
    LOOKED.clear()
    LOOKED[pack["id"]] = pack
    return show(pack)


# ---------- Cài và gỡ ----------
def load():
    """Đưa thẻ kết nối của các gói đã cài vào danh mục dịch vụ. Gọi lúc mở app và sau khi hoàn tác dữ liệu."""
    for key in [k for k in connect.SERVICES if k.startswith("goi:")]:
        connect.SERVICES.pop(key)
    for r in app.rows("SELECT services FROM packs"):
        connect.SERVICES.update({"goi:" + k: v for k, v in json.loads(r["services"]).items()})


def install(id_):
    pack = LOOKED.pop(id_, None)
    if not pack:
        raise ValueError("Mở gói ra xem lại rồi bấm Cài")
    with LOCK:
        row = app.one("SELECT made,services FROM packs WHERE id=?", id_)
        made = {k: dict(v) for k, v in json.loads(row["made"]).items()} if row else {}
        kept = []

        def put(table, key, values):
            """Bản cập nhật ghi đè đúng dòng gói này đã tạo. Trùng tên với thứ người dùng tự có thì giữ của họ."""
            mine = made.setdefault(table, {}).get(key)
            if mine and app.one(f"SELECT id FROM {table} WHERE id=?", mine):
                app.update(table, mine, values)
                return mine, True
            same = next((r["id"] for r in app.rows(f"SELECT id,name FROM {table}") if jobs.slug(r["name"]) == jobs.slug(values["name"])), None)
            if same:
                kept.append(values["name"])
                return same, False
            made[table][key] = app.insert(table, values)
            return made[table][key], True

        try:
            for s in pack["skills"]:
                key = jobs.slug(s["name"]) or "ky-nang"
                skill_id, ours = put("skills", key, {k: s[k] for k in ("name", "description", "body")})
                if ours and s["files"]:
                    folder = f"{id_}/{key}"
                    base = app.DATA / "packs" / folder
                    shutil.rmtree(base, ignore_errors=True)
                    for name, raw in s["files"].items():
                        path = files.safe_path(base, name)
                        path.parent.mkdir(parents=True, exist_ok=True)
                        path.write_bytes(raw)
                    with app.db() as con:
                        con.execute("UPDATE skills SET folder=? WHERE id=?", (folder, skill_id))
            by_slug = {jobs.slug(r["name"]): r["id"] for r in app.rows("SELECT id,name FROM skills")}
            who = {}
            for r in pack["roles"]:
                skills = [by_slug[jobs.slug(s)] for s in r["skills"] if jobs.slug(s) in by_slug]
                who[r["slug"]] = put("roles", r["slug"], {"name": r["name"], "avatar": r["avatar"], "prompt": r["prompt"], "skill_ids": skills})[0]
            for f in pack["flows"]:
                steps = [{"role_id": who.get(s.get("agent")), "judge_id": who.get(s.get("verify_agent")), "task": str(s.get("task") or ""),
                          "check": "Đúng đầu bài, đủ ý, không bịa." if s.get("verify_agent") else ""} for s in f["steps"]]
                put("flows", jobs.slug(f["name"]), {"name": f["name"], "description": f["description"], "steps": steps})
            for p in pack["plugins"]:
                place = app.power.plugin_dir() / p["slug"]
                if place.exists() and not made.get("plugins", {}).get(p["slug"]):
                    raise ValueError(f"Đã có công cụ tên {p['slug']} của bạn, xoá nó ở trang Công cụ rồi cài lại")
                made.setdefault("plugins", {})[p["slug"]] = p["slug"]
                shutil.rmtree(place, ignore_errors=True)
                for name, raw in p["files"].items():
                    path = files.safe_path(place, name)
                    path.parent.mkdir(parents=True, exist_ok=True)
                    path.write_bytes(raw)
                (place / "plugin.json").write_text(json.dumps({"description": p["description"], "mode": "write", "pack": id_,
                                                               "uses": RUNS_HERE[id_] + ["goi:" + k for k in pack["services"]]}, ensure_ascii=False, indent=1), encoding="utf-8")
        finally:  # hỏng giữa chừng vẫn nhớ đã tạo gì, để gỡ được
            with app.db() as con:
                con.execute("INSERT OR REPLACE INTO packs(id,name,kind,version,source,made,services,created) VALUES(?,?,?,?,?,?,?,?)",
                            (id_, pack["name"], pack["kind"], pack["version"], "tệp" if id_.startswith("tep.") else "store", json.dumps(made), json.dumps(pack["services"], ensure_ascii=False), app.now()))
        load()
    return {"kept": kept, "made": {k: len(v) for k, v in made.items() if v}, "services": len(pack["services"])}


def uninstall(id_):
    with LOCK:
        row = app.one("SELECT * FROM packs WHERE id=?", id_)
        if not row:
            raise ValueError("Gói này chưa cài")
        used = [c["name"] for k in json.loads(row["services"]) for c in app.rows("SELECT name FROM connections WHERE service=?", "goi:" + k)]
        if used:
            raise ValueError(f"Đang có kết nối dùng gói này ({', '.join(used)}). Gỡ kết nối ở trang Ứng dụng trước")
        made = json.loads(row["made"])
        for slug in made.pop("plugins", {}):
            app.put_set("plugin:" + slug, "")
            app.put_set("plugin-tools:" + slug, "")
            shutil.rmtree(app.power.plugin_dir() / slug, ignore_errors=True)
        for table, items in made.items():
            for item in items.values():
                extra.trash(table, item)
        with app.db() as con:
            con.execute("DELETE FROM packs WHERE id=?", (id_,))
        load()
    # shortcut: file kèm của kỹ năng ở lại data/packs để khôi phục từ Thùng rác vẫn đủ, dọn khi thư mục này lớn quá.
    return {"ok": True}


def handle(name, body):
    if name == "store-refresh":
        catalogue(True)
        return status()
    if name == "store-look":
        p = next((p for p in catalogue() if p["id"] == body["id"]), None)
        if not p or why_not(p):
            raise ValueError(why_not(p) if p else "Gói này không còn trong kho, bấm Làm mới")
        raw = grab(p["download"]["url"])
        if hashlib.sha256(raw).hexdigest() != p["download"]["sha256"]:
            raise ValueError("Gói tải về không khớp dấu vân tay của kho nên đã bỏ. Bấm Làm mới rồi thử lại")
        return look(raw, p)
    return install(body["id"]) if name == "store-install" else uninstall(body["id"])


def skill_text(skill, name=""):
    """Nội dung kỹ năng cho AI, kèm danh sách file đi cùng gói. Có tên file thì trả đúng file đó."""
    base = app.DATA / "packs" / skill["folder"] if skill["folder"] else None
    if name:
        if not base:
            raise ValueError("skill này không có file kèm")
        return files.read_text(files.safe_path(base, name))[:60_000]
    if not base or not base.is_dir():
        return skill["body"]
    inside = [p.relative_to(base).as_posix() for p in sorted(base.rglob("*")) if p.is_file()]
    return (f"{skill['body']}\n\n# File kèm theo skill này (đọc bằng use_skill: name, file)\n" + "\n".join(inside[:150])
            + f"\nThư mục trên máy: {base}. Skill viết cho app khác: lệnh hay công cụ nào Tèo không có thì nói thẳng, đừng giả vờ đã chạy.")
