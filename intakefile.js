'use strict';
/* 現場情報シートの配布ファイルと、記入済みファイルの読み込み。
 *
 * 配るのはCSV。Excelで開けて、こちらで作るのも読むのも仕組みが単純だから。
 * 項目の一覧は intake.js の INTAKE_FIELDS が唯一の持ち主。
 * ここは「ファイルの形にする／ファイルから戻す」だけを受け持つ。
 *
 * 文字コードの約束
 *   書き出し：UTF-8＋BOM。BOMが無いとExcelで開いたとき日本語が化ける
 *   読み込み：まずUTF-8として厳しく読み、だめならShift_JISとして読む。
 *             Excelで「CSVとして保存」するとShift_JISになるため、両方要る
 *
 * 記入済みファイルは .xlsx でも受け取れるようにしてある。
 * CSVを配っても、Excelで開いてそのまま「名前を付けて保存」すると
 * .xlsx になって返ってくることが普通にあるため。
 */

const IF_CSV = '現場情報シート.csv';

/* 3列目に出す書き方の案内。書き出しと読み込みで同じものを使う */
const ifHint = f => `${f.hint ? f.hint + '／' : ''}例：${String(f.ex).replace(/\n/g, ' ／ ')}`;

/* ===== 書き出し ===== */

const ifQuote = s => {
  const v = String(s == null ? '' : s);
  return /[",\r\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
};

function intakeCsvText() {
  const rows = [];
  rows.push(['現場情報シート', '', '']);
  rows.push(['B列（記入欄）に書いてください。分かるところだけで大丈夫です。', '', '']);
  rows.push(['項目', '記入欄', '書き方・例']);
  const sec = (title, list) => {
    rows.push([title, '', '']);
    list.forEach(f => rows.push([f.label, '', ifHint(f)]));
  };
  sec('■ 最低限ここだけは', intakeReq());
  rows.push(['', '', '']);
  sec('■ 書けるとさらに良いもの', intakeOpt());
  /* Excelは改行がCRLFのほうが素直に開く */
  return rows.map(r => r.map(ifQuote).join(',')).join('\r\n') + '\r\n';
}

function intakeDownloadCsv() {
  /* 先頭のBOMが無いと、Excelで開いたときに日本語が化ける */
  saveFile(IF_CSV, '﻿' + intakeCsvText(), 'text/csv;charset=utf-8');
  toast(`${IF_CSV} を保存しました`);
}

/* ===== 読み込み ===== */

/* ExcelでCSV保存するとShift_JISになる。UTF-8として厳しく読んでみて、
   通らなければShift_JISとみなす */
function ifDecode(buf) {
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buf).replace(/^﻿/, ''); }
  catch (e) { return new TextDecoder('shift_jis').decode(buf).replace(/^﻿/, ''); }
}

/* 表（2次元の配列）から、記入された項目だけを「項目名：値」の形で取り出す。
   項目名のある列の「すぐ右どなり」だけを記入欄として見る。
   空いている列を飛ばして探すと、書いていない行で3列目の案内文を拾ってしまう */
function ifPickRows(rows) {
  const byLabel = {};
  INTAKE_FIELDS.forEach(f => { byLabel[f.label] = f; });
  const out = [];
  for (const r of rows) {
    if (!Array.isArray(r)) continue;
    const at = r.findIndex(cell => byLabel[String(cell == null ? '' : cell).trim()]);
    if (at < 0) continue;
    const f = byLabel[String(r[at]).trim()];
    const v = String(r[at + 1] == null ? '' : r[at + 1]).trim();
    if (!v || v === ifHint(f)) continue;
    out.push(`${f.label}：${v}`);
  }
  return out;
}

function intakeReadCsv(text) {
  const out = ifPickRows(parseCSV(text));
  if (!out.length) throw new Error('記入された項目が見つかりません');
  return out.join('\n');
}

/* 「現場 / 項目 / 記入欄」の3列で並んだ表（足りない項目だけのCSV）かどうか。
   そうなら現場ごとにまとめて、シートを読んだときと同じ形で返す */
function ifPickFlat(rows) {
  const labels = new Set(INTAKE_FIELDS.map(f => f.label));
  const by = {};
  let hits = 0;
  for (const r of rows) {
    if (!Array.isArray(r) || r.length < 3) continue;
    const site = String(r[0] == null ? '' : r[0]).trim();
    const label = String(r[1] == null ? '' : r[1]).trim();
    const val = String(r[2] == null ? '' : r[2]).trim();
    if (!site || !labels.has(label)) continue;
    hits++;
    if (!val) continue;
    (by[site] = by[site] || []).push(`${label}：${val}`);
  }
  /* 項目名が載った行がいくつもあって初めて、この形だと判断する */
  if (hits < 2) return null;
  return Object.entries(by).map(([name, lines]) => ({ name, text: lines.join('\n'), n: lines.length }));
}

/* ===== 記入済みのExcelも受け取れるようにしておく =====
   CSVを配っても、Excelで開いて「名前を付けて保存」すると .xlsx で返ってくる。
   xlsx は中身が zip なので、JSZip（xlsxfill.js と同じものを借りる）でほどいて読む */

/* Excelは、漢字を変換したときのふりがなをセルの中に一緒に持っている（rPh）。
   そのまま文字を拾うと「土浦市紫ヶ丘ツチウラシムラサキガオカ」のようにくっついてしまうので、
   文字を取り出す前にふりがなを落とす */
const ifNoRuby = x => String(x).replace(/<rPh[\s\S]*?<\/rPh>/g, '');
const ifText = x => [...ifNoRuby(x).matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map(m => m[1]).join('');

function ifParseSheet(sheetXml, shared) {
  const dec = s => String(s).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'").replace(/&#(\d+);/g, (m, d) => String.fromCodePoint(+d)).replace(/&amp;/g, '&');
  const colNum = s => [...s].reduce((n, ch) => n * 26 + (ch.charCodeAt(0) - 64), 0) - 1;
  const rows = [];
  for (const rm of sheetXml.matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)) {
    const cells = [];
    for (const cm of rm[1].matchAll(/<c r="([A-Z]+)\d+"([^>]*)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attrs = cm[2] || '', inner = cm[3] || '';
      const t = (attrs.match(/t="([^"]+)"/) || [])[1];
      const v = (inner.match(/<v>([\s\S]*?)<\/v>/) || [])[1];
      let val = '';
      if (t === 's') val = shared[+v] || '';
      else if (t === 'inlineStr' || t === 'str') val = dec(ifText(inner));
      else val = v == null ? '' : dec(v);
      cells[colNum(cm[1])] = String(val).trim();
    }
    rows.push(cells);
  }
  return rows;
}

/* シート名を順番どおりに取り出す。workbook.xml の並びが画面の並び */
function ifSheetNames(workbookXml) {
  return [...String(workbookXml).matchAll(/<sheet[^>]*name="([^"]*)"/g)]
    .map(m => m[1].replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'").replace(/&amp;/g, '&'));
}

/* 1つのブックに派遣先ごとのシートが並んでいることがある。
   シートごとに分けて返し、どのシートをどの案件に入れるかは人に選んでもらう */
async function intakeReadBook(file) {
  const JSZip = await loadJSZip();
  const zip = await JSZip.loadAsync(file);
  const ssFile = zip.file('xl/sharedStrings.xml');
  const shared = ssFile ? ifShared(await ssFile.async('string')) : [];
  const wb = zip.file('xl/workbook.xml');
  const names = wb ? ifSheetNames(await wb.async('string')) : [];
  const files = Object.keys(zip.files).filter(k => /^xl\/worksheets\/sheet\d+\.xml$/.test(k))
    .sort((a, b) => (+a.match(/(\d+)/)[1]) - (+b.match(/(\d+)/)[1]));
  const out = [];
  for (let i = 0; i < files.length; i++) {
    const lines = ifPickRows(ifParseSheet(await zip.file(files[i]).async('string'), shared));
    if (lines.length) out.push({ name: names[i] || `シート${i + 1}`, text: lines.join('\n'), n: lines.length });
  }
  return out;
}

function ifShared(xml) {
  return [...String(xml).matchAll(/<si>([\s\S]*?)<\/si>/g)]
    .map(m => ifText(m[1])
      .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
      .replace(/&#(\d+);/g, (m2, d) => String.fromCodePoint(+d)).replace(/&amp;/g, '&'));
}

async function intakeReadXlsx(file) {
  const JSZip = await loadJSZip();
  const zip = await JSZip.loadAsync(file);
  const ssFile = zip.file('xl/sharedStrings.xml');
  const shared = ssFile
    ? [...(await ssFile.async('string')).matchAll(/<si>([\s\S]*?)<\/si>/g)]
      .map(m => ifText(m[1])
        .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
        .replace(/&#(\d+);/g, (m2, d) => String.fromCodePoint(+d)).replace(/&amp;/g, '&'))
    : [];
  const names = Object.keys(zip.files).filter(k => /^xl\/worksheets\/sheet\d+\.xml$/.test(k)).sort();
  if (!names.length) throw new Error('シートが見つかりません');
  const out = [];
  for (const n of names) out.push(...ifPickRows(ifParseSheet(await zip.file(n).async('string'), shared)));
  if (!out.length) throw new Error('記入された項目が見つかりません');
  return out.join('\n');
}

/* ===== 画面から呼ばれる入り口 ===== */

async function intakeLoadFile(file) {
  const I = intakeState();
  try {
    if (/\.xlsx?$/i.test(file.name)) {
      const book = await intakeReadBook(file);
      if (!book.length) throw new Error('記入された項目が見つかりません');
      I.book = book; I.merge = false;
      if (book.length > 1) {
        /* 派遣先ごとにシートが分かれている。シート名がそのまま現場の名前になる */
        I.text = '';
        rerender();
        toast(`${book.length}枚のシートを読み込みました`);
        return;
      }
      I.book = null;
      I.text = book[0].text;
    } else {
      const text = ifDecode(await file.arrayBuffer());
      const rows = /\.csv$/i.test(file.name) || /^[^\n]*,/.test(text) ? parseCSV(text) : null;
      /* 「現場 / 項目 / 記入欄」で並んでいたら、足りない項目を埋めて返してもらった表。
         いまの内容に足す形で取り込む */
      const flat = rows ? ifPickFlat(rows) : null;
      if (flat) {
        if (!flat.length) throw new Error('記入された項目が見つかりません');
        I.book = flat; I.merge = true; I.text = '';
        rerender();
        toast(`${flat.length}件の現場ぶんを読み込みました（いまの内容に足します）`);
        return;
      }
      I.book = null; I.merge = false;
      I.text = rows ? intakeReadCsv(text) : text;
    }
    rerender();
    toast(`${file.name} から ${I.text.split('\n').length}項目を読み込みました`);
  } catch (e) {
    console.error(e);
    toast(`読み込めませんでした（${e.message || e}）`, 'warn');
  }
}
