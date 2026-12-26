"use strict";
// Khối ```dataview và ```tasks trong ghi chú: lọc việc, liệt kê, lập bảng từ các ghi chú của kho đang mở.
const Query = (() => {
  const CHECK = /^\s*[-*] \[([ xX])\] (.*)$/, LEVEL = { "🔺": 0, "⏫": 1, "🔼": 2, "🔽": 4, "⏬": 5 }, WORDS = { highest: 0, high: 1, medium: 2, none: 3, low: 4, lowest: 5 };
  const flat = v => String(v ?? "").toLowerCase().replace(/đ/g, "d").normalize("NFD").replace(/\p{M}/gu, "");
  const day = n => { const d = new Date(); d.setDate(d.getDate() + n); return d.toLocaleDateString("sv"); };
  const DAYS = { today: 0, tomorrow: 1, yesterday: -1 };
  const date = w => w in DAYS ? day(DAYS[w]) : /^\d{4}-\d\d-\d\d$/.test(w) ? w : fail(`Không hiểu ngày "${w}"`);
  const fail = text => { throw new Error(text); };
  const tagsIn = s => [...s.matchAll(/(?:^|\s)#([\p{L}\d_/-]+)/gu)].map(m => "#" + m[1].toLowerCase());
  const code = /```[\s\S]*?(?:```|$)/g;

  // Phần khai báo đầu ghi chú, giữa hai dòng ---.
  function head(body) {
    const m = body.match(/^---\n([\s\S]*?)\n---(?:\n|$)/), out = {};
    let key = "";
    for (const line of m ? m[1].split("\n") : []) {
      const kv = line.match(/^([\p{L}\w -]+?):\s*(.*)$/u), item = line.match(/^\s*- (.+)$/), clean = s => s.trim().replace(/^(["'])(.*)\1$/, "$2");
      if (item && key) out[key] = [...(Array.isArray(out[key]) ? out[key] : []), clean(item[1])];
      else if (kv) { key = kv[1].trim(); out[key] = /^\[.*\]$/.test(kv[2]) ? kv[2].slice(1, -1).split(",").map(clean).filter(Boolean) : clean(kv[2]); }
    }
    return out;
  }
  function pages(notes) {
    return notes.map(n => {
      const h = head(n.body), own = [].concat(h.tags || []).flatMap(t => String(t).split(/[\s,]+/)).filter(Boolean).map(t => "#" + t.replace(/^#/, "").toLowerCase());
      return { ...h, tags: [...new Set([...own, ...tagsIn(n.body.replace(code, ""))])], "file.name": n.title, "file.folder": n.kind === "wiki" ? "Wiki" : "Ghi chú", note: n };
    });
  }
  // i là thứ tự ô đánh dấu trong ghi chú, khớp với boxes() của wiki.js để đánh dấu ngược về đúng dòng.
  function tasks(page) {
    const out = [];
    let i = 0;
    page.note.body.replace(code, "").split("\n").forEach(line => {
      const m = line.match(CHECK);
      if (!m) return;
      const at = sign => m[2].match(new RegExp(sign + "\\uFE0F? ?(\\d{4}-\\d\\d-\\d\\d)", "u"))?.[1] || "";
      const level = Object.keys(LEVEL).find(k => m[2].includes(k));
      out.push({ completed: m[1] !== " ", text: m[2], due: at("📅"), scheduled: at("⏳"), start: at("🛫"), done: at("✅"), created: at("➕"), priority: level ? LEVEL[level] : 3,
        tags: [...new Set([...page.tags, ...tagsIn(m[2])])], "file.name": page["file.name"], "file.folder": page["file.folder"], note: page.note, line, i: i++ });
    });
    return out;
  }

  // ---------- Biểu thức WHERE và FROM ----------
  function reader(text) {
    const parts = [...text.matchAll(/\s*(?:("[^"]*")|(!=|>=|<=|=|>|<|!|\(|\)|,|-(?=[#"]))|(#[\p{L}\d_/-]+)|([\p{L}_][\p{L}\d_.-]*|\d+(?:\.\d+)?)|(\S))/gu)].map(m => m[5] ? fail(`Không hiểu ký hiệu "${m[5]}"`) : m[1] || m[2] || m[3] || m[4]);
    let at = 0;
    const p = { peek: () => parts[at], next: () => parts[at++], is: w => (parts[at] || "").toUpperCase() === w && !!++at, need: w => p.is(w) || fail(`Thiếu "${w}"`), end: () => at < parts.length && fail(`Thừa chữ "${parts[at]}"`) };
    return p;
  }
  function logic(p, leaf) {
    const one = () => {
      if (p.is("!") || p.is("-")) { const f = one(); return r => !f(r); }
      if (p.is("(")) { const f = any(); p.need(")"); return f; }
      return leaf(p);
    };
    const all = () => { let f = one(); while (p.is("AND")) { const a = f, b = one(); f = r => a(r) && b(r); } return f; };
    const any = () => { let f = all(); while (p.is("OR")) { const a = f, b = all(); f = r => a(r) || b(r); } return f; };
    return any();
  }
  const has = (box, item) => Array.isArray(box) ? box.some(x => flat(x) === flat(item)) : flat(box).includes(flat(item));
  function value(p) {
    const t = p.next() ?? fail("Câu lọc bị thiếu ở cuối");
    if (t[0] === '"') return () => t.slice(1, -1);
    if (/^\d/.test(t)) return () => Number(t);
    if (/^(true|false)$/i.test(t)) return () => /^t/i.test(t);
    if (/^null$/i.test(t)) return () => "";
    if (/^date$/i.test(t) && p.is("(")) { const d = date(p.next().replace(/"/g, "")); p.need(")"); return () => d; }
    if (/^contains$/i.test(t) && p.is("(")) { const a = value(p); p.need(","); const b = value(p); p.need(")"); return r => has(a(r), b(r)); }
    if (!/^[\p{L}_]/u.test(t)) fail(`Không hiểu chữ "${t}"`);
    if (p.peek() === "(") fail(`Chưa có hàm ${t}()`);
    return r => r[t];
  }
  const order = (a, b) => a !== "" && b !== "" && !isNaN(a) && !isNaN(b) ? a - b : flat(a) < flat(b) ? -1 : flat(a) > flat(b) ? 1 : 0;
  const SIGNS = { "=": n => n === 0, "!=": n => n !== 0, ">": n => n > 0, "<": n => n < 0, ">=": n => n >= 0, "<=": n => n <= 0 };
  function compare(p) {
    const a = value(p), sign = SIGNS[p.peek()] && p.next();
    if (!sign) return r => { const v = a(r); return Array.isArray(v) ? v.length > 0 : !!v && v !== "false"; };
    const b = value(p);
    return r => { const x = a(r) ?? "", y = b(r) ?? ""; return /[<>]/.test(sign) && (x === "" || y === "") ? false : SIGNS[sign](order(x, y)); };
  }
  function source(p) {
    const t = p.next() ?? fail("FROM còn trống");
    if (t[0] === "#") return r => r.tags.some(x => x === t.toLowerCase() || x.startsWith(t.toLowerCase() + "/"));
    if (t[0] === '"') return r => flat(r["file.folder"]) === flat(t.slice(1, -1));
    return fail('FROM chỉ nhận "Wiki", "Ghi chú" hoặc #thẻ');
  }
  const sorter = (key, down) => (a, b) => { const x = a[key] ?? "", y = b[key] ?? ""; return x === "" || y === "" ? (x === "") - (y === "") : order(x, y) * (down ? -1 : 1); };

  function dataview(text, notes) {
    const src = text.replace(/\s+/g, " ").trim(), kind = (src.match(/^(TASK|LIST|TABLE)\b/i) || fail("Dòng đầu phải là TASK, LIST hoặc TABLE"))[1].toUpperCase();
    // Tách theo từ khoá, bỏ qua từ khoá nằm trong ngoặc kép.
    const cuts = [...src.matchAll(/"[^"]*"|\b(FROM|WHERE|SORT|LIMIT|GROUP BY|FLATTEN)\b/gi)].filter(m => m[1]), part = {};
    cuts.forEach((m, i) => { const k = m[1].toUpperCase(); if (/^(G|FL)/.test(k)) fail(`Chưa hỗ trợ ${k}`); if (k in part) fail(`Có hai phần ${k}`); part[k] = src.slice(m.index + m[1].length, cuts[i + 1]?.index).trim(); });
    let cols = src.slice(kind.length, cuts[0]?.index).trim();
    let rows = pages(notes);
    const pass = (key, leaf) => { if (!(key in part)) return; const p = reader(part[key]), f = logic(p, leaf); p.end(); rows = rows.filter(f); };
    pass("FROM", source);
    if (kind === "TASK") rows = rows.flatMap(tasks);
    pass("WHERE", compare);
    if (part.SORT) for (const one of part.SORT.split(",").reverse()) { const m = one.trim().match(/^([\p{L}\w.-]+)(?: (ASC|DESC|ASCENDING|DESCENDING))?$/iu) || fail(`Không hiểu SORT ${one}`); rows.sort(sorter(m[1], /^D/i.test(m[2] || ""))); }
    if ("LIMIT" in part) rows = rows.slice(0, /^\d+$/.test(part.LIMIT) ? Number(part.LIMIT) : fail("LIMIT phải là một số"));
    if (kind !== "TABLE") return { kind, rows };
    const bare = /^WITHOUT ID\b/i.test(cols);
    cols = (bare ? cols.slice(10) : cols).split(",").map(c => c.trim()).filter(Boolean).map(c => { const m = c.match(/^([\p{L}\w.-]+)(?: AS "?([^"]+)"?)?$/iu) || fail(`Không hiểu cột ${c}`); return [m[1], m[2] || m[1]]; });
    return { kind, bare, cols, rows };
  }

  // Mỗi dòng một điều kiện, kiểu plugin Tasks của Obsidian.
  function taskLines(text, notes) {
    let rows = pages(notes).flatMap(tasks), limit = Infinity;
    const sorts = [], odd = [], field = { due: "due", scheduled: "scheduled", starts: "start", done: "done", created: "created" };
    for (const line of text.split("\n").map(l => l.trim()).filter(l => l && l[0] !== "#")) {
      let m;
      const keep = f => { rows = rows.filter(f); };
      if (/^(not )?done$/i.test(line)) keep(t => t.completed === !/^not/i.test(line));
      else if ((m = line.match(/^(due|scheduled|starts|done|created) (?:(before|after|on) )?(today|tomorrow|yesterday|\d{4}-\d\d-\d\d)$/i))) { const k = field[m[1].toLowerCase()], d = date(m[3].toLowerCase()), how = (m[2] || "on").toLowerCase(); keep(t => t[k] && (how === "before" ? t[k] < d : how === "after" ? t[k] > d : t[k] === d)); }
      else if ((m = line.match(/^(has|no) (due|scheduled|start|done|created) date$/i))) keep(t => !!t[m[2].toLowerCase()] === /^has/i.test(m[1]));
      else if ((m = line.match(/^(description|path) (includes|does not include) (.+)$/i))) keep(t => has(/^d/i.test(m[1]) ? t.text : t["file.folder"] + "/" + t["file.name"], m[3]) === /^includes$/i.test(m[2]));
      else if ((m = line.match(/^tags? (includes?|do(?:es)? not include) (#\S+)$/i))) keep(t => t.tags.some(x => x.includes(m[2].toLowerCase())) === /^inc/i.test(m[1]));
      else if ((m = line.match(/^priority is (above |below )?(highest|high|medium|none|low|lowest)$/i))) { const n = WORDS[m[2].toLowerCase()], how = (m[1] || "").trim().toLowerCase(); keep(t => how === "above" ? t.priority < n : how === "below" ? t.priority > n : t.priority === n); }
      else if ((m = line.match(/^sort by (due|scheduled|start|done|created|priority|description|path)( reverse)?$/i))) sorts.push(sorter({ description: "text", path: "file.name" }[m[1].toLowerCase()] || m[1].toLowerCase(), !!m[2]));
      else if ((m = line.match(/^limit (?:to )?(\d+)(?: tasks?)?$/i))) limit = Number(m[1]);
      else if (!/^(group by|hide|show|short mode|explain)/i.test(line)) odd.push(line);
    }
    sorts.reverse().forEach(f => rows.sort(f));
    return { kind: "TASK", rows: rows.slice(0, limit), odd };
  }
  return { run: (lang, text, notes) => lang === "tasks" ? taskLines(text, notes) : dataview(text, notes), today: () => day(0) };
})();
if (typeof module !== "undefined") module.exports = Query;
