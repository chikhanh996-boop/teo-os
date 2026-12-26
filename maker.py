"""Làm file Word, Excel, chữ thường từ nội dung AI viết (markdown đơn giản)."""
import io
import re
import sys
import zipfile
from pathlib import Path
from xml.sax.saxutils import escape

sys.path.insert(0, str(Path(__file__).resolve().parent / "lib"))
KINDS = {".docx", ".xlsx", ".txt"}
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


def make(name, text):
    """Trả về (tên file, nội dung). Đuôi lạ thì thành Word."""
    text = re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f\ud800-\udfff\ufffe\uffff]", "", text).strip()
    if not text:
        raise ValueError("File không có nội dung")
    name = re.sub(r'[\\/:*?"<>|\x00-\x1f]', "_", name).strip(" .")
    stem, kind = Path(name).stem[:80].strip(" .") or "tai-lieu", Path(name).suffix.lower()
    kind = kind if kind in KINDS else ".docx"
    return stem + kind, {".docx": docx, ".xlsx": xlsx, ".txt": lambda t: ("\ufeff" + t).encode()}[kind](text)
