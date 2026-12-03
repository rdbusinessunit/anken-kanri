'use strict';
/* 企業情報シートの Excel 版。書き出しと読み込み。
 *
 * 現場で記入する人はメモ帳よりExcelのほうが馴染みがある、という話なので用意した。
 * 項目の一覧は intake.js の INTAKE_FIELDS が唯一の持ち主。
 * ここは「それをExcelの形にする／Excelから戻す」だけを受け持つ。
 *
 * xlsx は中身が zip なので、JSZip（xlsxfill.js と同じものを借りる）でまとめる。
 * 書き出しは文字列を直接セルに入れる形（inlineStr）にして、
 * sharedStrings を作らずに済ませている。中身が読みやすく、壊れにくい。
 */

const IX_SHEET = '企業情報';
const IX_FILE = '企業情報シート.xlsx';

const ixEsc = s => String(s == null ? '' : s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&apos;')
  /* Excelが受け付けない制御文字を落とす。改行とタブは残す */
  .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');

const ixCol = n => { let s = ''; n++; while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = (n - m - 1) / 26; } return s; };
/* 列名を1つ右へ。A→B、Z→AA */
const ixNextCol = s => ixCol([...s].reduce((n, ch) => n * 26 + (ch.charCodeAt(0) - 64), 0));
/* 3列目に出すヒント文。書き出しと読み込みで同じものを使う */
const ixHint = f => `${f.hint ? f.hint + '／' : ''}例：${String(f.ex).replace(/\n/g, ' ／ ')}`;

/* セル1つ。style は styles.xml の cellXfs の並び順 */
function ixCell(col, row, text, style) {
  const v = String(text == null ? '' : text);
  if (!v) return style ? `<c r="${ixCol(col)}${row}" s="${style}"/>` : '';
  return `<c r="${ixCol(col)}${row}"${style ? ` s="${style}"` : ''} t="inlineStr"><is><t xml:space="preserve">${ixEsc(v)}</t></is></c>`;
}

/* 書き込む中身を組み立てる。[[A, B, C], ...] の並びと、行ごとの見た目 */
function ixSheetRows() {
  const out = [];
  out.push({ cells: ['企業情報シート', '', ''], style: 1 });
  out.push({ cells: ['B列（記入欄）に書いてください。分かるところだけで大丈夫です。', '', ''], style: 0 });
  out.push({ cells: ['', '', ''], style: 0 });
  const sec = (title, list) => {
    out.push({ cells: [title, '', ''], style: 1 });
    out.push({ cells: ['項目', '記入欄', '書き方・例'], style: 1 });
    list.forEach(f => out.push({ cells: [f.label, '', ixHint(f)], style: 0, wrap: true }));
    out.push({ cells: ['', '', ''], style: 0 });
  };
  sec('■ 最低限ここだけは', intakeReq());
  sec('■ 書けるとさらに良いもの', intakeOpt());
  return out;
}

function ixSheetXml() {
  const rows = ixSheetRows();
  const body = rows.map((r, i) => {
    const n = i + 1;
    const cells = r.cells.map((t, c) => ixCell(c, n, t, c === 2 && r.wrap ? 2 : r.style)).join('');
    return cells ? `<row r="${n}">${cells}</row>` : '';
  }).join('');
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<cols><col min="1" max="1" width="26" customWidth="1"/><col min="2" max="2" width="46" customWidth="1"/><col min="3" max="3" width="58" customWidth="1"/></cols>
<sheetData>${body}</sheetData></worksheet>`;
}

const IX_PARTS = {
  '[Content_Types].xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
</Types>`,
  '_rels/.rels': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`,
  'xl/_rels/workbook.xml.rels': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`,
  'xl/styles.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<fonts count="2"><font><sz val="11"/><name val="Yu Gothic"/></font><font><b/><sz val="11"/><name val="Yu Gothic"/></font></fonts>
<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>
<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="3">
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="top"/></xf>
<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment vertical="top"/></xf>
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>
</cellXfs></styleSheet>`,
};

function ixWorkbookXml() {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<sheets><sheet name="${ixEsc(IX_SHEET)}" sheetId="1" r:id="rId1"/></sheets></workbook>`;
}

/* ===== 書き出し ===== */
async function intakeDownloadXlsx() {
  try {
    const JSZip = await loadJSZip();
    const zip = new JSZip();
    for (const [name, body] of Object.entries(IX_PARTS)) zip.file(name, body);
    zip.file('xl/workbook.xml', ixWorkbookXml());
    zip.file('xl/worksheets/sheet1.xml', ixSheetXml());
    const blob = await zip.generateAsync({ type: 'blob', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    saveFile(IX_FILE, blob);
    toast(`${IX_FILE} を保存しました`);
  } catch (e) {
    console.error(e);
    toast('Excelを作れませんでした。テキストのフォーマットをお使いください', 'warn');
  }
}

/* ===== 読み込み ===== */

/* xlsx のセルを拾う。共有文字列・直接文字列・数値のどれでも読む */
function ixParseSheet(sheetXml, shared) {
  const dec = s => String(s).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'").replace(/&#(\d+);/g, (m, d) => String.fromCodePoint(+d)).replace(/&amp;/g, '&');
  const rows = {};
  for (const rm of sheetXml.matchAll(/<row[^>]*r="(\d+)"[^>]*>([\s\S]*?)<\/row>/g)) {
    const cells = {};
    for (const cm of rm[2].matchAll(/<c r="([A-Z]+)\d+"([^>]*)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attrs = cm[2] || '', inner = cm[3] || '';
      const t = (attrs.match(/t="([^"]+)"/) || [])[1];
      const v = (inner.match(/<v>([\s\S]*?)<\/v>/) || [])[1];
      let val = '';
      if (t === 's') val = shared[+v] || '';
      else if (t === 'inlineStr' || t === 'str') val = [...inner.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map(x => dec(x[1])).join('');
      else val = v == null ? '' : dec(v);
      cells[cm[1]] = String(val).trim();
    }
    rows[+rm[1]] = cells;
  }
  return rows;
}

/* 記入済みのxlsxを読んで、貼り付け欄と同じ「項目名：値」の文章に直す。
   こうしておくと、確認と保存は貼り付けのときとまったく同じ道を通る */
async function intakeReadXlsx(file) {
  const JSZip = await loadJSZip();
  const zip = await JSZip.loadAsync(file);
  const ssFile = zip.file('xl/sharedStrings.xml');
  const shared = ssFile
    ? [...(await ssFile.async('string')).matchAll(/<si>([\s\S]*?)<\/si>/g)]
      .map(m => [...m[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map(x => x[1]).join('')
        .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
        .replace(/&#(\d+);/g, (m2, d) => String.fromCodePoint(+d)).replace(/&amp;/g, '&'))
    : [];
  const names = Object.keys(zip.files).filter(k => /^xl\/worksheets\/sheet\d+\.xml$/.test(k)).sort();
  if (!names.length) throw new Error('シートが見つかりません');
  const byLabel = {};
  INTAKE_FIELDS.forEach(f => { byLabel[f.label] = f; });
  const out = [];
  for (const n of names) {
    const rows = ixParseSheet(await zip.file(n).async('string'), shared);
    for (const r of Object.keys(rows).sort((a, b) => a - b)) {
      const c = rows[r];
      /* 項目名が載っている列の「すぐ右どなり」だけを記入欄として見る。
         空いている列を飛ばして探すと、書いていない行で3列目のヒント文を
         値として拾ってしまう（実際にそうなった） */
      const at = Object.keys(c).find(k => byLabel[c[k]]);
      if (!at) continue;
      const f = byLabel[c[at]];
      const v = c[ixNextCol(at)] || '';
      /* 列を消されたなどで、ヒント文そのものが入ってきたときも値にしない */
      if (!v || v === ixHint(f)) continue;
      out.push(`${f.label}：${v}`);
    }
  }
  if (!out.length) throw new Error('記入された項目が見つかりません');
  return out.join('\n');
}

async function intakeLoadFile(file) {
  const I = intakeState();
  try {
    if (/\.xlsx?$/i.test(file.name)) {
      I.text = await intakeReadXlsx(file);
      rerender();
      toast(`${file.name} から ${I.text.split('\n').length}項目を読み込みました`);
    } else {
      const buf = await file.arrayBuffer();
      I.text = new TextDecoder().decode(buf).replace(/^﻿/, '');
      rerender();
      toast(`${file.name} を読み込みました`);
    }
  } catch (e) {
    console.error(e);
    toast(`読み込めませんでした（${e.message || e}）`, 'warn');
  }
}
