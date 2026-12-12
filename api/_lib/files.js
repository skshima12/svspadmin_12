// Zero-dependency file writers (Node 18+): ZIP, CSV, XLSX and a small PDF table writer.
// Used by /api/export (CSV / Excel / PDF reports) and /api/tgzip (ZIP delivered to Telegram).
import { deflateRawSync } from 'node:zlib';

/* ---------------- CRC32 + ZIP ---------------- */
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
export function crc32(buf) { let c = 0xFFFFFFFF; for (let i = 0; i < buf.length; i++) c = CRC[(c ^ buf[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
const dosTime = (d) => ({ t: (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1), d: ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate() });

// files: [{name:'folder/file.json', data:Buffer|string}] -> Buffer (UTF-8 names, deflate)
export function makeZip(files) {
  const parts = [], central = []; let off = 0; const now = dosTime(new Date());
  for (const f of files) {
    const name = Buffer.from(String(f.name).replace(/\\/g, '/').replace(/^\/+/, ''), 'utf8');
    const raw = Buffer.isBuffer(f.data) ? f.data : Buffer.from(String(f.data), 'utf8');
    const comp = raw.length > 64 ? deflateRawSync(raw) : raw, method = comp === raw ? 0 : 8, crc = crc32(raw);
    const h = Buffer.alloc(30); h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(0x0800, 6); h.writeUInt16LE(method, 8);
    h.writeUInt16LE(now.t, 10); h.writeUInt16LE(now.d, 12); h.writeUInt32LE(crc, 14); h.writeUInt32LE(comp.length, 18); h.writeUInt32LE(raw.length, 22); h.writeUInt16LE(name.length, 26); h.writeUInt16LE(0, 28);
    parts.push(h, name, comp);
    const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(0x0800, 8); c.writeUInt16LE(method, 10);
    c.writeUInt16LE(now.t, 12); c.writeUInt16LE(now.d, 14); c.writeUInt32LE(crc, 16); c.writeUInt32LE(comp.length, 20); c.writeUInt32LE(raw.length, 24); c.writeUInt16LE(name.length, 28); c.writeUInt32LE(off, 42);
    central.push(c, name); off += 30 + name.length + comp.length;
  }
  const cd = Buffer.concat(central), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(off, 16);
  return Buffer.concat([...parts, cd, end]);
}

/* ---------------- CSV ---------------- */
// Cells starting with = + - @ are prefixed with ' so Excel never runs them as formulas (CSV injection).
const safeCell = (v) => { let s = v == null ? '' : String(v); if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = "'" + s; return s; };
export function toCsv(head, rows) {
  const q = (v) => { const s = safeCell(v); return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  return '\uFEFF' + [head, ...rows].map((r) => r.map(q).join(',')).join('\r\n') + '\r\n'; // BOM -> Excel shows Hindi correctly
}

/* ---------------- XLSX (one or more sheets) ---------------- */
const xe = (s) => String(s == null ? '' : s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const colName = (i) => { let s = ''; i++; while (i > 0) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; };
// sheets: [{name, head:[..], rows:[[..]]}] ; numbers stay numbers, everything else is an inline string (never a formula)
export function toXlsx(sheets) {
  const used = new Set();
  const names = sheets.map((s, i) => { let n = String(s.name || 'Sheet' + (i + 1)).replace(/[\\\/\?\*\[\]:]/g, ' ').slice(0, 31) || 'Sheet' + (i + 1); while (used.has(n.toLowerCase())) n = n.slice(0, 28) + '_' + (i + 1); used.add(n.toLowerCase()); return n; });
  const sheetXml = sheets.map((s) => {
    const all = [s.head, ...s.rows];
    const rows = all.map((r, ri) => '<row r="' + (ri + 1) + '">' + r.map((v, ci) => {
      const ref = colName(ci) + (ri + 1);
      if (typeof v === 'number' && isFinite(v)) return '<c r="' + ref + '"' + (ri === 0 ? ' s="1"' : '') + '><v>' + v + '</v></c>';
      return '<c r="' + ref + '" t="inlineStr"' + (ri === 0 ? ' s="1"' : '') + '><is><t xml:space="preserve">' + xe(v) + '</t></is></c>';
    }).join('') + '</row>').join('');
    const widths = (s.head || []).map((h, i) => { let m = String(h).length; for (const r of s.rows.slice(0, 200)) m = Math.max(m, String(r[i] == null ? '' : r[i]).length); return '<col min="' + (i + 1) + '" max="' + (i + 1) + '" width="' + Math.min(60, Math.max(8, m + 2)) + '" customWidth="1"/>'; }).join('');
    return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>' + widths + '</cols><sheetData>' + rows + '</sheetData></worksheet>';
  });
  const files = [
    { name: '[Content_Types].xml', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' + sheets.map((_, i) => '<Override PartName="/xl/worksheets/sheet' + (i + 1) + '.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>').join('') + '</Types>' },
    { name: '_rels/.rels', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>' },
    { name: 'xl/workbook.xml', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>' + names.map((n, i) => '<sheet name="' + xe(n) + '" sheetId="' + (i + 1) + '" r:id="rId' + (i + 1) + '"/>').join('') + '</sheets></workbook>' },
    { name: 'xl/_rels/workbook.xml.rels', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' + sheets.map((_, i) => '<Relationship Id="rId' + (i + 1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet' + (i + 1) + '.xml"/>').join('') + '<Relationship Id="rId' + (sheets.length + 1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>' },
    { name: 'xl/styles.xml', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><color rgb="FFFFFFFF"/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF4F6DF5"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/></cellXfs></styleSheet>' },
    ...sheetXml.map((x, i) => ({ name: 'xl/worksheets/sheet' + (i + 1) + '.xml', data: x }))
  ];
  return makeZip(files);
}

/* ---------------- PDF (table report, A4 landscape, built-in Helvetica) ---------------- */
// Built-in PDF fonts only contain Latin characters. Other scripts (e.g. Hindi) are written as '?' - use the Excel/CSV export
// when you need Devanagari text. This is a known limitation, reported in the UI.
const winAnsi = (s) => { let o = ''; for (const ch of String(s == null ? '' : s)) { const c = ch.codePointAt(0); o += (c >= 32 && c < 127) || (c >= 160 && c <= 255) ? ch : (c === 8211 || c === 8212 ? '-' : c === 8217 || c === 8216 ? "'" : c === 8220 || c === 8221 ? '"' : c === 9 || c === 10 || c === 13 ? ' ' : '?'); } return o; };
const pdfEsc = (s) => s.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
const hw = (s, size) => { let w = 0; for (const ch of s) w += /[ijlI.,:;!|']/.test(ch) ? 0.28 : /[mwMW@]/.test(ch) ? 0.85 : /[A-Z0-9]/.test(ch) ? 0.64 : 0.52; return w * size; }; // approx Helvetica widths
function fit(s, w, size) { s = winAnsi(s); if (hw(s, size) <= w) return s; while (s.length > 1 && hw(s + '..', size) > w) s = s.slice(0, -1); return s + '..'; }
// opts: {title, subtitle, head:[..], rows:[[..]], summary:[[label,value]]}
export function toPdf(opts) {
  const W = 842, H = 595, M = 28, fs = 8, lead = 14, head = opts.head || [], rows = opts.rows || [];
  const usable = W - M * 2, n = Math.max(1, head.length);
  const wt = head.map((h, i) => { let m = Math.max(String(h).length, 4); for (const r of rows.slice(0, 120)) m = Math.max(m, Math.min(40, String(r[i] == null ? '' : r[i]).length)); return m + 2; });
  const tot = wt.reduce((a, b) => a + b, 0) || n, cw = wt.map((x) => (x / tot) * usable);
  const pages = []; let cur = null, y = 0;
  const newPage = () => { cur = []; pages.push(cur); y = H - M; cur.push('BT /F2 15 Tf ' + M + ' ' + y + ' Td (' + pdfEsc(winAnsi(opts.title || 'Swami Vivekananda Study Point Report')) + ') Tj ET'); y -= 15;
    cur.push('BT /F1 8 Tf 0.4 g ' + M + ' ' + y + ' Td (' + pdfEsc(winAnsi(opts.subtitle || '')) + ') Tj ET 0 g'); y -= 14; };
  const header = () => { cur.push('0.31 0.43 0.96 rg ' + M + ' ' + (y - 4) + ' ' + usable + ' ' + lead + ' re f 1 g'); let x = M + 3; head.forEach((h, i) => { cur.push('BT /F2 ' + fs + ' Tf ' + x + ' ' + y + ' Td (' + pdfEsc(fit(h, cw[i] - 5, fs)) + ') Tj ET'); x += cw[i]; }); cur.push('0 g'); y -= lead; };
  newPage();
  if (opts.summary && opts.summary.length) { for (const [l, v] of opts.summary) { cur.push('BT /F2 9 Tf ' + M + ' ' + y + ' Td (' + pdfEsc(fit(l + ': ', 200, 9)) + ') Tj /F1 9 Tf (' + pdfEsc(fit(v, 500, 9)) + ') Tj ET'); y -= 12; } y -= 6; }
  header();
  rows.forEach((r, ri) => {
    if (y < M + lead) { newPage(); header(); }
    if (ri % 2) cur.push('0.95 0.96 0.99 rg ' + M + ' ' + (y - 4) + ' ' + usable + ' ' + lead + ' re f 0 g');
    let x = M + 3; r.forEach((v, i) => { if (i < n) cur.push('BT /F1 ' + fs + ' Tf ' + x + ' ' + y + ' Td (' + pdfEsc(fit(v, cw[i] - 5, fs)) + ') Tj ET'); x += cw[i]; });
    y -= lead;
  });
  if (!rows.length) { cur.push('BT /F1 10 Tf ' + M + ' ' + y + ' Td (No data available for this report.) Tj ET'); }
  pages.forEach((p, i) => p.push('BT /F1 7 Tf 0.45 g ' + (W - M - 60) + ' 14 Td (Page ' + (i + 1) + ' / ' + pages.length + ') Tj ET 0 g'));
  const objs = []; const add = (s) => { objs.push(s); return objs.length; };
  add('<< /Type /Catalog /Pages 2 0 R >>'); add('PLACEHOLDER');
  const f1 = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>'), f2 = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
  const kids = pages.map((p) => { const c = Buffer.from(p.join('\n'), 'latin1'); const ci = add('<< /Length ' + c.length + ' >>\nstream\n' + c.toString('latin1') + '\nendstream'); return add('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + W + ' ' + H + '] /Resources << /Font << /F1 ' + f1 + ' 0 R /F2 ' + f2 + ' 0 R >> >> /Contents ' + ci + ' 0 R >>'); });
  objs[1] = '<< /Type /Pages /Kids [' + kids.map((k) => k + ' 0 R').join(' ') + '] /Count ' + kids.length + ' >>';
  let out = '%PDF-1.4\n'; const offs = [];
  objs.forEach((o, i) => { offs.push(Buffer.byteLength(out, 'latin1')); out += (i + 1) + ' 0 obj\n' + o + '\nendobj\n'; });
  const xr = Buffer.byteLength(out, 'latin1');
  out += 'xref\n0 ' + (objs.length + 1) + '\n0000000000 65535 f \n' + offs.map((o) => String(o).padStart(10, '0') + ' 00000 n \n').join('') + 'trailer\n<< /Size ' + (objs.length + 1) + ' /Root 1 0 R >>\nstartxref\n' + xr + '\n%%EOF';
  return Buffer.from(out, 'latin1');
}
