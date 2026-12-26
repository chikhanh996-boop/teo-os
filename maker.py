"""Làm file Word, PDF, PowerPoint, Excel, chữ thường từ nội dung AI viết (markdown đơn giản)."""
import html
import io
import math
import os
import re
import subprocess
import sys
import tempfile
import zipfile
from pathlib import Path
from xml.sax.saxutils import escape

sys.path.insert(0, str(Path(__file__).resolve().parent / "lib"))
KINDS = {".docx", ".pdf", ".pptx", ".xlsx", ".txt"}
W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"'
HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
FIXED = {
    "[Content_Types].xml": '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>'
    '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>',
    "_rels/.rels": '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
    "word/_rels/document.xml.rels": '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>',
    "word/styles.xml": f'<w:styles {W}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:eastAsia="Times New Roman" w:cs="Times New Roman"/><w:sz w:val="26"/><w:lang w:val="vi-VN"/></w:rPr></w:rPrDefault>'
    '<w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="288" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>'
    + "".join(f'<w:style w:type="paragraph" w:styleId="Heading{n}"><w:name w:val="heading {n}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="240"/><w:outlineLvl w:val="{n - 1}"/></w:pPr><w:rPr><w:b/><w:sz w:val="{size}"/></w:rPr></w:style>' for n, size in ((1, 34), (2, 30), (3, 27))) + "</w:styles>",
}


def runs(text):
    out = []
    for part in re.split(r"(\*\*.+?\*\*|(?<![\w*])\*[^*\s][^*]*\*(?![\w*]))", text):
        mark = "<w:rPr><w:b/></w:rPr>" if part[:2] == "**" and len(part) > 4 else "<w:rPr><w:i/></w:rPr>" if part[:1] == "*" and len(part) > 2 else ""
        if part:
            out.append(f'<w:r>{mark}<w:t xml:space="preserve">{escape(part.strip("*") if mark else part)}</w:t></w:r>')
    return "".join(out)


def cells(line):
    return [c.strip().replace(r"\|", "|") for c in re.split(r"(?<!\\)\|", line.strip().removeprefix("|").removesuffix("|"))]


def blocks(text):
    """Tách thành ("table", các hàng) và ("line", một dòng)."""
    table = []
    for line in [*text.splitlines(), ""]:
        if line.strip().startswith("|"):
            if not re.fullmatch(r"[\s|:-]+", line):
                table.append(cells(line))
            continue
        if table:
            yield "table", table
            table = []
        if line.strip():
            yield "line", line


def docx(text):
    body = []
    for kind, x in blocks(text):
        if kind == "table":
            wide = max(map(len, x))
            body.append('<w:tbl><w:tblPr><w:tblW w:w="5000" w:type="pct"/><w:tblBorders>' + "".join(f'<w:{s} w:val="single" w:sz="4" w:color="808080"/>' for s in ("top", "left", "bottom", "right", "insideH", "insideV"))
                        + '</w:tblBorders><w:tblCellMar><w:left w:w="100" w:type="dxa"/><w:right w:w="100" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>' + f'<w:gridCol w:w="{9000 // wide}"/>' * wide + "</w:tblGrid>"
                        + "".join("<w:tr>" + "".join(f'<w:tc><w:p><w:pPr><w:spacing w:after="40"/></w:pPr>{runs(f"**{c}**" if not i and c and "*" not in c else c)}</w:p></w:tc>' for c in row + [""] * (wide - len(row))) + "</w:tr>" for i, row in enumerate(x)) + "</w:tbl><w:p/>")
        elif m := re.match(r"\s*(#{1,6})\s+(.+)", x):
            body.append(f'<w:p><w:pPr><w:pStyle w:val="Heading{min(len(m[1]), 3)}"/></w:pPr>{runs(m[2].replace("**", ""))}</w:p>')
        elif m := re.match(r"(\s*)([-*+•]|\d+[.)])\s+(.+)", x):
            left = 360 + 360 * min(len(m[1]) // 2, 4)
            body.append(f'<w:p><w:pPr><w:tabs><w:tab w:val="left" w:pos="{left}"/></w:tabs><w:ind w:left="{left}" w:hanging="360"/></w:pPr><w:r><w:t>{m[2] if m[2][0].isdigit() else "•"}</w:t></w:r><w:r><w:tab/></w:r>{runs(m[3])}</w:p>')
        elif not re.fullmatch(r"\s*([-*_])\1{2,}\s*", x):
            body.append(f"<w:p>{runs(x.strip())}</w:p>")
    raw = io.BytesIO()
    with zipfile.ZipFile(raw, "w", zipfile.ZIP_DEFLATED) as z:
        for name, xml in FIXED.items():
            z.writestr(name, HEAD + xml)
        z.writestr("word/document.xml", f'{HEAD}<w:document {W}><w:body>{"".join(body)}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1701" w:header="709" w:footer="709" w:gutter="0"/></w:sectPr></w:body></w:document>')
    return raw.getvalue()


def xlsx(text):
    import openpyxl
    from openpyxl.styles import Alignment, Font
    book = openpyxl.Workbook()
    sheet, fresh = book.active, True
    sheet.title = "Trang 1"
    for kind, x in blocks(text):
        if kind == "line" and (m := re.match(r"\s*#+\s+(.+)", x)):
            title = re.sub(r"[\[\]:*?/\\']", " ", m[1]).strip()[:31] or "Trang"
            if fresh:
                sheet.title = title
            else:
                sheet = book.create_sheet(title)
            fresh = False
            continue
        fresh = False
        for i, row in enumerate(x if kind == "table" else [[x.strip()]], sheet.max_row + 1 if sheet.max_row > 1 or sheet["A1"].value is not None else 1):
            for j, v in enumerate(row, 1):
                c, v = sheet.cell(i, j), v.replace("**", "")
                if re.fullmatch(r"-?(0|[1-9]\d{0,14})(\.\d+)?", v):
                    c.value = float(v) if "." in v else int(v)
                elif re.fullmatch(r"=[A-Z0-9(),;.:+\-*/ ]+", v):  # chỉ công thức tính toán: không chữ trong ngoặc kép, không link, không gọi chương trình
                    c.value = v.replace(";", ",")
                else:
                    c.value, c.data_type = v, "s"
                c.alignment = Alignment(wrap_text=True, vertical="top")
                if kind == "table" and row is x[0]:
                    c.font = Font(bold=True)
                letter = c.column_letter
                sheet.column_dimensions[letter].width = min(max(sheet.column_dimensions[letter].width if i > 1 or j > 1 else 0, len(v) + 3, 10), 50)
    raw = io.BytesIO()
    book.save(raw)
    return raw.getvalue()


CSS = """@page{size:A4;margin:20mm 18mm}body{font:12.5pt/1.5 "Times New Roman",serif}h1{font-size:20pt}h2{font-size:16pt}h3{font-size:14pt}h1,h2,h3{break-after:avoid}
p{margin:0 0 8px}.i{padding-left:1.6em;text-indent:-1.2em}table{border-collapse:collapse;width:100%;margin:8px 0 14px}td{border:1px solid #888;padding:4px 7px;vertical-align:top}tr{break-inside:avoid}tr:first-child{font-weight:bold;background:#eee}"""


def inline(text):
    return re.sub(r"\*\*(.+?)\*\*", r"<b>\1</b>", html.escape(text))


def pdf(text):
    """Dựng trang web tạm (chữ đã khoá mã HTML) rồi nhờ Edge hoặc Chrome in ra PDF."""
    body = []
    for kind, x in blocks(text):
        if kind == "table":
            body.append("<table>" + "".join("<tr>" + "".join(f"<td>{inline(c)}</td>" for c in row) + "</tr>" for row in x) + "</table>")
        elif m := re.match(r"\s*(#{1,6})\s+(.+)", x):
            body.append(f"<h{min(len(m[1]), 3)}>{inline(m[2])}</h{min(len(m[1]), 3)}>")
        elif m := re.match(r"\s*([-*+•]|\d+[.)])\s+(.+)", x):
            body.append(f'<p class="i">{m[1] if m[1][0].isdigit() else "•"}&nbsp; {inline(m[2])}</p>')
        elif not re.fullmatch(r"\s*([-*_])\1{2,}\s*", x):
            body.append(f"<p>{inline(x.strip())}</p>")
    exe = next((p for base in ("ProgramFiles(x86)", "ProgramFiles", "LOCALAPPDATA") for p in (Path(os.environ.get(base, "")) / r"Microsoft\Edge\Application\msedge.exe", Path(os.environ.get(base, "")) / r"Google\Chrome\Application\chrome.exe") if p.is_file()), None)
    if not exe:
        raise ValueError("máy không có Edge hay Chrome để làm PDF")
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as box:
        page, out = Path(box) / "trang.html", Path(box) / "ra.pdf"
        page.write_text(f'<!doctype html><html lang="vi"><meta charset="utf-8"><style>{CSS}</style>{"".join(body)}', encoding="utf-8")
        try:
            subprocess.run([str(exe), "--headless=new", "--disable-gpu", "--no-first-run", f"--user-data-dir={Path(box) / 'ho-so'}", "--no-pdf-header-footer", f"--print-to-pdf={out}", page.as_uri()],
                           stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=60, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
        except subprocess.TimeoutExpired:
            raise ValueError("làm PDF quá lâu") from None
        if not out.is_file():
            raise ValueError("không in được PDF")
        return out.read_bytes()


NS = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"'
TREE = '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>'
REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/"
FILL = '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>'
THEME = ('<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="Teo"><a:themeElements><a:clrScheme name="Teo">'
         + "".join(f'<a:{n}><a:srgbClr val="{v}"/></a:{n}>' for n, v in zip(("dk1", "lt1", "dk2", "lt2", "accent1", "accent2", "accent3", "accent4", "accent5", "accent6", "hlink", "folHlink"),
                                                                          ("1F2937", "FFFFFF", "16324F", "F3F4F6", "E0752D", "16324F", "2A9D8F", "E9C46A", "8D99AE", "6D597A", "1D4ED8", "6D28D9")))
         + '</a:clrScheme><a:fontScheme name="Teo">' + "".join(f'<a:{n}><a:latin typeface="Segoe UI"/><a:ea typeface=""/><a:cs typeface=""/></a:{n}>' for n in ("majorFont", "minorFont"))
         + f'</a:fontScheme><a:fmtScheme name="Teo"><a:fillStyleLst>{FILL * 3}</a:fillStyleLst><a:lnStyleLst>' + f'<a:ln w="9525">{FILL}</a:ln>' * 3
         + "</a:lnStyleLst><a:effectStyleLst>" + "<a:effectStyle><a:effectLst/></a:effectStyle>" * 3 + f"</a:effectStyleLst><a:bgFillStyleLst>{FILL * 3}</a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>")


def rels(*to):
    return '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' + "".join(f'<Relationship Id="rId{i}" Type="{REL}{t}" Target="{f}"/>' for i, (t, f) in enumerate(to, 1)) + "</Relationships>"


def box(id_, name, x, y, w, h, paras="", fill="", anchor="t"):
    """Một khung trên trang chiếu, kích thước tính bằng phần trăm cm."""
    at = "".join(f'<a:{n} {a}="{p * 3600}" {b}="{q * 3600}"/>' for n, a, p, b, q in (("off", "x", x, "y", y), ("ext", "cx", w, "cy", h)))
    return (f'<p:sp><p:nvSpPr><p:cNvPr id="{id_}" name="{name}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm>{at}</a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom>'
            + (f'<a:solidFill><a:schemeClr val="{fill}"/></a:solidFill>' if fill else "<a:noFill/>") + f'</p:spPr><p:txBody><a:bodyPr wrap="square" anchor="{anchor}"/><a:lstStyle/>{paras or "<a:p><a:endParaRPr/></a:p>"}</p:txBody></p:sp>')


def para(text, size, color="tx1", bold=False, bullet=False):
    out = f'<a:p><a:pPr{" marL=" + chr(34) + "342900" + chr(34) + " indent=" + chr(34) + "-342900" + chr(34) if bullet else ""}><a:spcAft><a:spcPts val="800"/></a:spcAft>' + ('<a:buChar char="•"/>' if bullet else "<a:buNone/>") + "</a:pPr>"
    for part in re.split(r"(\*\*.+?\*\*)", text):
        strong = bold or part[:2] == "**" and len(part) > 4
        if part:
            out += f'<a:r><a:rPr lang="vi-VN" sz="{size}00" b="{int(strong)}"><a:solidFill><a:schemeClr val="{color}"/></a:solidFill></a:rPr><a:t>{escape(part.replace("**", ""))}</a:t></a:r>'
    return out + "</a:p>"


def pptx(text):
    """Mỗi dòng # là một trang chiếu, trang dài thì tự chia. shortcut: bảng thành dòng chữ, làm bảng thật khi có người cần."""
    pages = []
    for kind, x in blocks(text):
        if kind == "line" and (m := re.match(r"\s*#{1,6}\s+(.+)", x)):
            pages.append((m[1].replace("**", ""), []))
            continue
        pages or pages.append(("", []))
        for line in [" | ".join(r) for r in x] if kind == "table" else [x.strip()]:
            if re.fullmatch(r"([-*_])\1{2,}", line):
                continue
            rows = pages[-1][1]
            if sum(math.ceil(len(t) / 60) for t, _ in rows) + math.ceil(len(line) / 60) > 13 and rows:
                pages.append((pages[-1][0], rows := []))
            m = re.match(r"([-+•]|\*(?!\*))\s+(.+)", line)
            rows.append((m[2], True) if m else (line, False))
    slides = []
    for i, (title, rows) in enumerate(pages[:60]):
        if not i and len(pages) > 1 and len(rows) <= 3:
            shapes = (box(2, "Nền", 0, 0, 3387, 1905, fill="tx2") + box(3, "Vạch", 250, 1130, 500, 12, fill="accent1") + box(4, "Tiêu đề", 220, 450, 2900, 640, para(title, 44 if len(title) < 60 else 32, "bg1", True), anchor="b")
                      + box(5, "Phụ đề", 220, 1180, 2900, 450, "".join(para(t, 20, "bg1") for t, _ in rows)))
        else:
            size = 24 if sum(math.ceil(len(t) / 60) for t, _ in rows) <= 8 else 18
            shapes = (box(2, "Vạch", 0, 0, 40, 1905, fill="accent1") + box(3, "Tiêu đề", 150, 90, 3080, 260, para(title, 32 if len(title) < 60 else 24, "tx2", True), anchor="ctr")
                      + box(4, "Nội dung", 150, 400, 3080, 1380, "".join(para(t, size, bullet=b) for t, b in rows)))
        slides.append(f'<p:sld {NS}><p:cSld><p:spTree>{TREE}{shapes}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>')
    n, app_type = len(slides), "application/vnd.openxmlformats-officedocument."
    parts = {
        "[Content_Types].xml": '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
        + "".join(f'<Override PartName="/ppt/{f}.xml" ContentType="{app_type}{t}+xml"/>' for f, t in [("presentation", "presentationml.presentation.main"), ("slideMasters/slideMaster1", "presentationml.slideMaster"),
                  ("slideLayouts/slideLayout1", "presentationml.slideLayout"), ("theme/theme1", "theme"), *((f"slides/slide{i}", "presentationml.slide") for i in range(1, n + 1))]) + "</Types>",
        "_rels/.rels": rels(("officeDocument", "ppt/presentation.xml")),
        "ppt/presentation.xml": f'<p:presentation {NS}><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:sldIdLst>' + "".join(f'<p:sldId id="{255 + i}" r:id="rId{i + 1}"/>' for i in range(1, n + 1))
        + '</p:sldIdLst><p:sldSz cx="12192000" cy="6858000"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>',
        "ppt/_rels/presentation.xml.rels": rels(("slideMaster", "slideMasters/slideMaster1.xml"), *(("slide", f"slides/slide{i}.xml") for i in range(1, n + 1))),
        "ppt/slideMasters/slideMaster1.xml": f'<p:sldMaster {NS}><p:cSld><p:bg><p:bgPr><a:solidFill><a:schemeClr val="bg1"/></a:solidFill><a:effectLst/></p:bgPr></p:bg><p:spTree>{TREE}</p:spTree></p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" '
        + " ".join(f'{c}="{c}"' for c in ("accent1", "accent2", "accent3", "accent4", "accent5", "accent6", "hlink", "folHlink")) + '/><p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst></p:sldMaster>',
        "ppt/slideMasters/_rels/slideMaster1.xml.rels": rels(("slideLayout", "../slideLayouts/slideLayout1.xml"), ("theme", "../theme/theme1.xml")),
        "ppt/slideLayouts/slideLayout1.xml": f'<p:sldLayout {NS} type="blank"><p:cSld name="Trống"><p:spTree>{TREE}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>',
        "ppt/slideLayouts/_rels/slideLayout1.xml.rels": rels(("slideMaster", "../slideMasters/slideMaster1.xml")),
        "ppt/theme/theme1.xml": THEME,
    }
    for i, xml in enumerate(slides, 1):
        parts[f"ppt/slides/slide{i}.xml"], parts[f"ppt/slides/_rels/slide{i}.xml.rels"] = xml, rels(("slideLayout", "../slideLayouts/slideLayout1.xml"))
    raw = io.BytesIO()
    with zipfile.ZipFile(raw, "w", zipfile.ZIP_DEFLATED) as z:
        for name, xml in parts.items():
            z.writestr(name, HEAD + xml)
    return raw.getvalue()


def make(name, text):
    """Trả về (tên file, nội dung). Đuôi lạ thì thành Word."""
    text = re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f\ud800-\udfff\ufffe\uffff]", "", text).strip()
    if not text:
        raise ValueError("File không có nội dung")
    name = re.sub(r'[\\/:*?"<>|\x00-\x1f]', "_", name).strip(" .")
    stem, kind = Path(name).stem[:80].strip(" .") or "tai-lieu", Path(name).suffix.lower()
    kind = kind if kind in KINDS else ".docx"
    return stem + kind, {".docx": docx, ".pdf": pdf, ".pptx": pptx, ".xlsx": xlsx, ".txt": lambda t: ("\ufeff" + t).encode()}[kind](text)
