"""Đọc PDF và Excel trong một tiến trình riêng, để file hỏng hay cố tình phá không làm treo Tèo.

    python -I reader.py <file>           in ra JSON {"text": ...} hoặc {"error": ...}
    python -I reader.py <file> <start>   PDF chụp ảnh: in ra {"pages": [jpeg base64], "start": ..., "total": ...}
"""
import html
import json
import re
import struct
import sys
import zipfile
from datetime import datetime, time, timedelta
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent / "lib"))
LIMIT, PAGES = 2_000_000, 1000


class Scanned(ValueError):
    pass


def pdf(path):
    import pypdf
    doc = pypdf.PdfReader(path)
    if doc.is_encrypted and not doc.decrypt(""):
        raise ValueError("PDF này có mật khẩu, bỏ mật khẩu rồi gửi lại")
    out, size = [], 0
    for i, page in enumerate(doc.pages, 1):
        text = page.extract_text().strip()
        if text:
            out.append(f"[trang {i}]\n{text}")
            size += len(text)
        if size > LIMIT or i >= PAGES:
            out.append(f"[chỉ đọc tới trang {i} trên {len(doc.pages)}]")
            break
    if size <= 10 * len(out):  # bản quét thường chỉ còn mỗi số trang là chữ
        raise Scanned("PDF này là ảnh chụp, không có chữ để đọc")
    return "\n\n".join(out)


def scans(path, start):
    """Mỗi trang quét là một tấm ảnh lớn: lấy tấm lớn nhất của 6 trang mỗi lượt."""
    import base64
    import io
    import pypdf
    doc = pypdf.PdfReader(path)
    if doc.is_encrypted:
        doc.decrypt("")
    out = []
    for page in doc.pages[start:start + 6]:
        found = [i.image for i in page.images if i.image]
        if not found:
            raise ValueError("PDF này không có chữ, cũng không lấy được ảnh từng trang. Chụp màn hình trang cần đọc rồi gửi ảnh")
        im = max(found, key=lambda i: i.width * i.height).convert("RGB")
        if page.rotation:
            im = im.rotate(-page.rotation, expand=True)
        im.thumbnail((1568, 1568))
        raw = io.BytesIO()
        im.save(raw, "JPEG", quality=85)
        out.append(base64.b64encode(raw.getvalue()).decode())
    if not out:
        raise ValueError("hết trang")
    return {"pages": out, "start": start, "total": len(doc.pages)}


def cell(v):
    if v is None:
        return ""
    if isinstance(v, datetime):
        return f"{v:%Y-%m-%d}" if v.time() == time() else f"{v:%Y-%m-%d %H:%M}"
    if isinstance(v, float):
        return f"{v:.10g}"
    return " ".join(str(v).split())


def xlsx(path):
    import io
    import openpyxl
    with zipfile.ZipFile(path) as z:
        if sum(i.file_size for i in z.infolist()) > 300_000_000:
            raise ValueError("file Excel quá lớn")
    out, size = [], 0
    for sheet in openpyxl.load_workbook(io.BytesIO(Path(path).read_bytes()), read_only=True, data_only=True).worksheets:
        sheet.reset_dimensions()  # nhiều phần mềm ghi sai số dòng, tin vào đó là mất dữ liệu
        out.append(f"# {sheet.title}")
        for row in sheet.iter_rows(values_only=True):
            line = "\t".join(map(cell, row)).rstrip()
            if line:
                out.append(line)
                size += len(line)
            if size > LIMIT:
                return "\n".join([*out, "[file dài quá nên chỉ đọc tới đây]"])
    if not size:
        raise ValueError("file Excel này trống")
    return "\n".join(out)


class Text:
    """Đọc chữ nằm vắt qua nhiều bản ghi nối tiếp (CONTINUE) của file .xls."""

    def __init__(self, chunks):
        self.chunks, self.i, self.at = chunks, 0, 0

    def raw(self, n):
        out = b""
        while len(out) < n:
            chunk = self.chunks[self.i]
            part = chunk[self.at:self.at + n - len(out)]
            out += part
            self.at += len(part)
            if len(out) < n:
                self.i, self.at = self.i + 1, 0
        return out

    def chars(self, n, flags):
        out, wide = [], flags & 1
        while n:
            chunk = self.chunks[self.i]
            if self.at >= len(chunk):  # sang bản ghi mới thì có một byte nhắc lại kiểu chữ
                self.i, self.at = self.i + 1, 1
                wide = self.chunks[self.i][0] & 1
                continue
            take = min(n, (len(chunk) - self.at) // (1 + wide))
            if not take:
                raise ValueError("file Excel bị hỏng")
            out.append(chunk[self.at:self.at + take * (1 + wide)].decode("utf-16-le" if wide else "latin-1", "replace"))
            self.at += take * (1 + wide)
            n -= take
        return "".join(out)

    def string(self, short=False):
        n = int.from_bytes(self.raw(1 if short else 2), "little")
        flags = self.raw(1)[0]
        runs = int.from_bytes(self.raw(2), "little") if flags & 8 else 0
        more = int.from_bytes(self.raw(4), "little") if flags & 4 else 0
        text = self.chars(n, flags)
        self.raw(runs * 4 + more)
        return text


def stream(raw):
    """Lấy dòng dữ liệu Workbook trong vỏ OLE của Excel 97 tới 2003."""
    u32 = lambda at, n=1: struct.unpack_from(f"<{n}I", raw, at)
    size, mini = 1 << struct.unpack_from("<H", raw, 30)[0], 1 << struct.unpack_from("<H", raw, 32)[0]
    sector = lambda i: raw[(i + 1) * size:(i + 2) * size]

    def chain(i, table):
        seen = 0
        while i < 0xFFFFFFFA:
            yield i
            i, seen = table[i], seen + 1
            if seen > len(table):
                raise ValueError("file Excel bị hỏng")
    whole = lambda i: b"".join(map(sector, chain(i, fat)))
    ints = lambda data: struct.unpack(f"<{len(data) // 4}I", data)
    parts, more = [i for i in u32(76, 109) if i < 0xFFFFFFFA], u32(68)[0]
    for _ in range(min(u32(72)[0], len(raw) // size)):
        page = ints(sector(more))
        parts, more = parts + [i for i in page[:-1] if i < 0xFFFFFFFA], page[-1]
    fat = ints(b"".join(map(sector, parts)))
    names, folder = {}, whole(u32(48)[0])
    for at in range(0, len(folder), 128):
        e = folder[at:at + 128]
        names.setdefault("root" if e[66] == 5 else e[:max(struct.unpack_from("<H", e, 64)[0] - 2, 0)].decode("utf-16-le", "replace").lower(), struct.unpack_from("<II", e, 116))
    if "workbook" not in names:
        raise ValueError("file Excel quá cũ hoặc không có bảng tính, mở bằng Excel rồi lưu lại thành .xlsx")
    start, length = names["workbook"]
    if length >= u32(56)[0]:
        return whole(start)[:length]
    small, table = whole(names["root"][0]), ints(whole(u32(60)[0]))
    return b"".join(small[i * mini:(i + 1) * mini] for i in chain(start, table))[:length]


def web_table(raw):
    """Nhiều phần mềm xuất trang web hay chữ thường rồi đặt đuôi .xls."""
    try:
        text = raw.decode("utf-16" if raw[:2] in (b"\xff\xfe", b"\xfe\xff") else "utf-8-sig")
    except UnicodeDecodeError:
        raise ValueError("file này không phải Excel") from None
    if "<" in text[:200]:
        text = re.sub(r"(?is)<(style|script)\b.*?</\1>|<!--.*?-->|\s+", " ", text)
        text = html.unescape(re.sub(r"<[^>]*>", "", re.sub(r"(?i)</tr\s*>|<br\s*/?>", "\n", re.sub(r"(?i)</t[dh]\s*>", "\t", text))))
    return "\n".join(line.strip(" ").rstrip() for line in text.splitlines() if line.strip())[:LIMIT]


def xls(path):
    raw = Path(path).read_bytes()
    if raw[:2] == b"PK":
        return xlsx(path)
    if raw[:8] != b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1":
        return web_table(raw)
    data, at, records = stream(raw), 0, []
    while at + 4 <= len(data):
        kind, n = struct.unpack_from("<HH", data, at)
        records.append((at, kind, data[at + 4:at + 4 + n]))
        at += 4 + n
    if not records or records[0][1] != 0x809 or records[0][2][:2] != b"\x00\x06":
        raise ValueError("file Excel quá cũ, mở bằng Excel rồi lưu lại thành .xlsx")
    sheets, words, styles, dates, base = {}, [], [], {*range(14, 23), 45, 46, 47}, datetime(1899, 12, 30)
    cells, spot = None, None

    def number(v, xf):
        if xf < len(styles) and styles[xf] in dates and 0 <= v < 2958466:
            day = base + timedelta(seconds=round(v * 86400))
            return day.time() if v < 1 else day
        return v

    def packed(v):
        n = (v if v < 1 << 31 else v - (1 << 32)) >> 2 if v & 2 else struct.unpack("<d", struct.pack("<Q", (v & 0xFFFFFFFC) << 32))[0]
        return n / 100 if v & 1 else n
    for i, (at, kind, body) in enumerate(records):
        if kind == 0x2F:
            raise ValueError("file Excel này có mật khẩu, bỏ mật khẩu rồi gửi lại")
        if kind == 0x85:
            sheets[struct.unpack_from("<I", body)[0]] = (Text([body[6:]]).string(short=True), {})
        elif kind == 0x22 and body[:1] == b"\1":
            base = datetime(1904, 1, 1)
        elif kind == 0x41E:
            shape = re.sub(r'"[^"]*"|\\.|\[[^\]]*\]', "", Text([body[2:]]).string())
            if re.search(r"[dmyhs]", shape, re.I) and "General" not in shape:
                dates.add(struct.unpack_from("<H", body)[0])
        elif kind == 0xE0:
            styles.append(struct.unpack_from("<H", body, 2)[0])
        elif kind == 0xFC:
            chunks = [body[8:]]
            for _, k, more in records[i + 1:]:
                if k != 0x3C:
                    break
                chunks.append(more)
            text = Text(chunks)
            words = [text.string() for _ in range(struct.unpack_from("<I", body, 4)[0])]
        elif kind == 0x809:
            cells = sheets.get(at, (0, None))[1]
        elif cells is None or len(body) < 6:
            continue
        elif kind == 0x207 and spot:
            cells[spot] = Text([body]).string()
        elif kind in (0xFD, 0x203, 0x27E, 0x204, 0x06, 0x205):
            row, col, xf = struct.unpack_from("<HHH", body)
            spot = (row, col)
            if kind == 0xFD:
                cells[spot] = words[struct.unpack_from("<I", body, 6)[0]]
            elif kind == 0x204:
                cells[spot] = Text([body[6:]]).string()
            elif kind == 0x27E:
                cells[spot] = number(packed(struct.unpack_from("<I", body, 6)[0]), xf)
            elif kind == 0x205:
                cells[spot] = "#LỖI" if body[7] else bool(body[6])
            elif kind == 0x06 and body[12:14] == b"\xff\xff":  # công thức ra chữ thì chữ nằm ở bản ghi 0x207 ngay sau
                cells[spot] = {1: bool(body[8]), 2: "#LỖI"}.get(body[6], "")
            else:
                cells[spot] = number(struct.unpack_from("<d", body, 6)[0], xf)
        elif kind == 0xBD:
            row, col = struct.unpack_from("<HH", body)
            for k in range((len(body) - 6) // 6):
                xf, v = struct.unpack_from("<HI", body, 4 + k * 6)
                cells[row, col + k] = number(packed(v), xf)
    out, size = [], 0
    for name, found in sheets.values():
        out.append(f"# {name}")
        lines = {}
        for (row, col), v in sorted(found.items()):
            if text := cell(v):
                lines.setdefault(row, {})[col] = text
        for row in lines.values():
            out.append("\t".join(row.get(c, "") for c in range(max(row) + 1)))
            size += len(out[-1])
            if size > LIMIT:
                return "\n".join([*out, "[file dài quá nên chỉ đọc tới đây]"])
    if not size:
        raise ValueError("file Excel này trống")
    return "\n".join(out)


if __name__ == "__main__":
    try:
        got = scans(sys.argv[1], int(sys.argv[2])) if len(sys.argv) > 2 else {"text": {".pdf": pdf, ".xlsx": xlsx, ".xls": xls}[Path(sys.argv[1]).suffix.lower()](sys.argv[1])}
    except Scanned as e:
        got = {"error": str(e), "scan": True}
    except ValueError as e:
        got = {"error": str(e)}
    except Exception as e:  # noqa: BLE001 - file hỏng có thể ném bất kỳ lỗi gì
        got = {"error": f"file bị hỏng hoặc sai định dạng ({type(e).__name__})"}
    sys.stdout.buffer.write(json.dumps(got).encode())
