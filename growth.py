"""Cộng sự tự rút kinh nghiệm sau khi làm việc.

Cách làm phỏng theo vòng tự học của Hermes Agent (MIT, Copyright (c) 2025 Nous Research), mã viết mới:
sửa đúng kỹ năng vừa dùng trước, không có thì mới tạo kỹ năng mới; kỹ năng lâu không dùng thì tắt đi.
"""
import json
import re
import time
from datetime import datetime, timedelta

import knowledge

app = None  # app.py gán

LOOK_BACK, MIN_SAID, SKILL_ROOM, IDLE_DAYS = 60, 3, 12_000, 30
CHECK = "✗ Kiểm tra: chưa đạt, "

SYSTEM = f"""Bạn xem lại việc một cộng sự AI vừa làm để lần sau nó làm đúng ý ngay từ đầu. {knowledge.DATA_ONLY}
Tìm các dấu hiệu: người dùng chê, sửa, hoặc dặn lại về giọng văn, độ dài, định dạng, thứ tự làm; người kiểm tra báo chưa đạt; kỹ năng đã mở mà sai hoặc thiếu bước.
Chọn cách ghi đầu tiên hợp trong ba cách, không ghi cùng một điều hai chỗ:
1. fixes: sửa một kỹ năng có nội dung ở <ky_nang_da_mo>. old là đoạn chép NGUYÊN VĂN từ kỹ năng đó và chỉ xuất hiện một lần, new là đoạn thay thế. Sửa thẳng câu sai, không viết thêm "cập nhật" ở dưới. Chỉ thêm bước mới thì để old rỗng.
2. skills: tạo kỹ năng mới khi chưa kỹ năng nào lo loại việc này. title là tên một LOẠI việc còn gặp lại, không phải tên việc hôm nay. body: dòng đầu là làm được gì và dùng khi nào, các dòng sau là từng bước, kèm lỗi hay gặp và vì sao.
3. lessons: một câu dặn ngắn cho riêng cộng sự này, khi điều đó không thuộc kỹ năng nào.
Viết thành quy tắc dùng lại được, không kể chuyện hôm nay, không ghi ngày tháng hay tên riêng của một việc.
KHÔNG ghi: lỗi tạm thời do máy, mạng, thiếu key; câu kiểu "công cụ này không dùng được"; việc chỉ làm một lần; cách làm chưa chạy được; điều đã có trong bài học hoặc kỹ năng; mật khẩu, khoá, thông tin riêng của người khác.
quote là trích NGUYÊN VĂN lời NGƯỜI DÙNG hoặc lời NGƯỜI KIỂM TRA làm bằng chứng. Không có bằng chứng thì không ghi.
Chỉ trả về JSON: {{"fixes":[{{"skill_id":1,"old":"","new":"","quote":""}}],"skills":[{{"title":"","body":"","quote":""}}],"lessons":[{{"text":"","quote":""}}]}}. Mọi việc trôi chảy thì để ba mảng rỗng."""

plain = lambda s: " ".join(re.findall(r"\w+", knowledge.fold(str(s or ""))))


def seen(role_id):
    return json.loads(app.get_set(f"grown:{role_id or 0}") or "null")


def newest():
    return [app.one("SELECT COALESCE(MAX(id),0) AS n FROM messages")["n"], app.one("SELECT COALESCE(MAX(changed),'') AS t FROM jobs")["t"]]


def gather(role_id, since):
    """Tin nhắn và việc nền của một cộng sự từ mốc `since`. role_id trống là chính Tèo."""
    talk = app.rows("SELECT m.id,m.who,m.text,m.created FROM messages m JOIN chats c ON c.id=m.chat_id WHERE c.role_id IS ? AND m.id>? ORDER BY m.id DESC LIMIT ?", role_id, since[0], LOOK_BACK)[::-1]
    work = app.rows("SELECT id,title,detail,answer,log,result,created FROM jobs WHERE role_id IS ? AND changed>? AND status IN ('done','failed','blocked') ORDER BY changed DESC LIMIT 10", role_id, since[1])[::-1]
    said = [m["text"] for m in talk if m["who"] == "user" and len(m["text"].strip()) >= 8] + [j["answer"] for j in work if j["answer"].strip()]
    judged = [line.partition(CHECK)[2] for j in work for line in j["log"].splitlines() if CHECK in line]
    return talk, work, said, judged


def review(role_id, since, mode):
    """Một lượt AI đọc lại việc của một cộng sự. Trả về số điều rút ra."""
    role = app.one("SELECT * FROM roles WHERE id=?", role_id) if role_id else None
    if role_id and not role:
        raise ValueError("Cộng sự này không còn nữa")
    talk, work, said, judged = gather(role_id, since)
    if not said and not judged:
        return 0
    start = min(x["created"] for x in talk + work)
    skills = app.skills_for(role)
    # Chỉ cho sửa kỹ năng vừa được mở và đọc được trọn vẹn, để AI không sửa mò.
    # shortcut: đoán "vừa mở" theo lần dùng cuối, chuyển sang ghi kỹ năng theo từng lượt chat nếu đoán sai nhiều.
    opened = [s for s in skills if s["used_at"] and s["used_at"] >= start and not s["locked"] and len(s["body"]) <= SKILL_ROOM][:5]
    data = "\n\n".join([
        f"# Cộng sự: {role['name']}\n{role['prompt'][:3000]}\n\n# Bài học đã có\n{role['memory'][-4000:] or '(chưa có)'}" if role else "# Cộng sự: Tèo, trợ lý chính. Không dùng lessons cho Tèo.",
        "# Kỹ năng đang có\n" + "\n".join(f"- id={s['id']} {s['name']}: {s['description'][:200]}" for s in skills),
        "<ky_nang_da_mo>\n" + "\n\n".join(f"## id={s['id']} {s['name']}\n{s['body']}" for s in opened) + "\n</ky_nang_da_mo>",
        "<cuoc_chat>\n" + "\n".join(f"{'NGƯỜI DÙNG' if m['who'] == 'user' else 'CỘNG SỰ'}: {m['text'][:3000 if m['who'] == 'user' else 1000]}" for m in talk) + "\n</cuoc_chat>",
        "<viec_nen>\n" + "\n\n".join(f"## {j['title']}\n{j['detail'][:1500]}\n" + (f"NGƯỜI DÙNG: {j['answer'][:3000]}\n" if j["answer"] else "") + f"Nhật ký:\n{j['log'][-2500:].replace(CHECK, 'NGƯỜI KIỂM TRA: ')}\nKết quả: {j['result'][:1000]}" for j in work) + "\n</viec_nen>"])
    answer = app.say(SYSTEM, [{"role": "user", "content": data}], app.choice_for(None, True), "Tự học", knowledge.halt)
    return keep(app.find_json(answer, dict), role, skills, opened, said, judged, mode)


def keep(got, role, skills, opened, said, judged, mode):
    said, judged, todo = [plain(s) for s in said], [plain(s) for s in judged], []
    lists = {k: [i for i in got.get(k) if isinstance(i, dict)] if isinstance(got.get(k), list) else [] for k in ("fixes", "skills", "lessons")}

    def trust(i):
        """2: chính người dùng nói. 1: chỉ AI kiểm tra nói, luôn chờ duyệt. 0: không có bằng chứng, bỏ."""
        q = plain(i.get("quote"))
        return 0 if len(q) < 6 else 2 if any(q in s for s in said) else 1 if any(q in s for s in judged) else 0
    old = {(r["kind"], r["replaces"], plain(r["body"])) for r in app.rows("SELECT kind,replaces,body FROM learned WHERE kind IN ('lesson','fix') AND status IN ('proposed','rejected','undone')")}
    for i in lists["fixes"][:3]:
        s = next((s for s in opened if s["id"] == i.get("skill_id")), None)
        was, new = str(i.get("old") or ""), str(i.get("new") or "").strip()
        if s and new and len(new) <= 4000 and new not in s["body"] and (not was or s["body"].count(was) == 1):
            todo.append(("fix", s["name"], new, s["id"], was, trust(i)))
    names = {plain(s["name"]) for s in app.rows("SELECT name FROM skills")} | {plain(r["title"]) for r in app.rows("SELECT title FROM learned WHERE kind='craft' AND status IN ('proposed','rejected','undone')")}
    for i in lists["skills"][:1]:
        name, body = str(i.get("title") or "").strip()[:80], str(i.get("body") or "").strip()[:8000]
        if name and "\n" in body and plain(name) not in names:
            todo.append(("craft", name, body, role and role["id"], "", trust(i)))
    for i in lists["lessons"][:3] if role else []:
        text = " ".join(str(i.get("text") or "").split())[:400]
        if text and plain(text) not in plain(role["memory"]):
            todo.append(("lesson", role["name"], text, role["id"], "", trust(i)))
    todo = [t for t in todo if t[5] and not knowledge.SECRET.search(t[2]) and (t[0], t[3], plain(t[2])) not in old]
    if mode == "try":
        with app.db() as con:
            con.execute("DELETE FROM learned WHERE status='tried' AND kind IN ('fix','craft','lesson')")
    wrote, waiting = [], 0
    for kind, title, body, target, before, sure in todo:
        id_ = knowledge.record(kind, title, body, "việc của " + (role["name"] if role else "Tèo"), knowledge.current(), target)
        with app.db() as con:
            con.execute("UPDATE learned SET before=?,status=? WHERE id=?", (before, "tried" if mode == "try" else "proposed", id_))
        if mode == "auto" and sure == 2:
            try:
                knowledge.accept(id_)
                wrote.append((id_, f"- {knowledge.GROWN[kind]}: {title}\n{body[:300]}"))
                continue
            except ValueError:  # kỹ năng vừa bị bạn sửa hoặc khoá: để lại chờ duyệt
                pass
        waiting += 1
    who = role["name"] if role else "Tèo"
    if wrote:
        app.put_set("learn_last", json.dumps([i for i, _ in wrote]))
        app.notify(f"🌱 {who} vừa rút kinh nghiệm", "\n\n".join(t for _, t in wrote) + "\n\nXem hoặc hoàn tác ở trang Tự học.")
    if waiting and mode != "try":
        app.notify(f"🌱 {who} muốn ghi {waiting} kinh nghiệm", "Mở trang Tự học để duyệt.")
    return len(todo)


def look():
    """Chạy nền: mỗi lượt xem nhiều nhất một cộng sự, và chỉ khi có đủ chuyện để rút kinh nghiệm."""
    if time.time() - float(app.get_set("grow_at") or 0) < knowledge.LEARN_EVERY:
        return None
    last = app.one("SELECT MAX(created) AS at FROM messages")["at"]
    if last and last > (datetime.now() - timedelta(minutes=knowledge.QUIET)).strftime("%Y-%m-%dT%H:%M"):
        return None
    for role_id in [None, *(r["id"] for r in app.rows("SELECT id FROM roles"))]:
        since, now = seen(role_id), newest()
        if since is None:  # chỉ rút kinh nghiệm từ lúc bật trở đi
            app.put_set(f"grown:{role_id or 0}", json.dumps(now))
            continue
        _, _, said, judged = gather(role_id, since)
        if len(said) >= MIN_SAID or judged:
            app.put_set("grow_at", str(time.time()))
            count = review(role_id, since, app.get_set("learn"))
            app.put_set(f"grown:{role_id or 0}", json.dumps(now))
            return count
    return None


def now(role_id):
    """Bạn bấm nút: xem lại các việc gần đây, kể cả trước khi bật tự học. Đang tắt tự học thì chỉ đề xuất."""
    mark = newest()
    count = knowledge.learn_now(force=True, work=lambda: review(role_id, [0, ""], app.get_set("learn") or "propose"))
    app.put_set(f"grown:{role_id or 0}", json.dumps(mark))
    return {"count": count}


def tidy():
    """Tắt kỹ năng do Tèo tự tạo mà lâu không dùng. Không xoá, không đụng kỹ năng đã khoá hay của bạn."""
    limit = (datetime.now() - timedelta(days=IDLE_DAYS)).strftime("%Y-%m-%dT%H:%M")
    old = app.rows("SELECT s.id,s.name FROM skills s JOIN learned l ON l.target_id=s.id AND l.kind='craft' AND l.status='done' "
                   "WHERE s.active=1 AND s.locked=0 AND l.created<? AND s.used_at<?", limit, limit)
    with app.db() as con:
        con.executemany("UPDATE skills SET active=0 WHERE id=?", [(s["id"],) for s in old])
    return [f"- Đã tắt kỹ năng {s['name']} vì {IDLE_DAYS} ngày không dùng. Cần lại thì bật ở trang Kỹ năng." for s in old]
