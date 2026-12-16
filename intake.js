'use strict';
/* 企業情報の記入フォーマットと、取り込み口。
 *
 * なぜ要るか：案件562件のうち556件は広告の取込から自動でできたもので、
 * 企業の説明・完成品・作業内容・見学メモがすべて空だった。
 * 材料が無いまま原稿を書かせても、前の広告の言い換えにしかならない。
 *
 * 考え方
 *   ・書く人はシステムを開かない。手元で書いて送ってくる前提にする
 *     （営業とはかぎらない。現場を見た人なら誰でも書けるようにしておく）
 *   ・だから「ラベル：値」を並べただけの、どこにでも貼れる書式にした
 *   ・貼ったら、どの欄に何が入るかを必ず見せてから保存する（いきなり書き換えない）
 *   ・初期は「空欄だけ埋める」。すでに入っている値は、明示的に許すまで触らない
 *
 * 項目を足すときは INTAKE_FIELDS に1行足すだけでよい。
 * 書式・取り込み・確認画面は、この表から自動で作られる。
 */

/* req: true が「最低限これだけは」。原稿の型がこれ無しには成立しない項目。
   path は案件データの場所。'職種' は職種ごとの欄（選んだ職種に入る）。
   kind: 'num' は数字、'opt' は決まった選択肢、省略は自由記述。 */
/* 「〜」として使われる記号。波ダッシュ（〜 U+301C）と全角チルダ（～ U+FF5E）は
   見た目が同じで、Excelで打つと全角チルダになることが多い。どちらも受ける */
const IX_TO = '[~〜～\\-－―ー]';

/* 「8:15〜16:45 休憩45分 ／ 20:15〜4:45 休憩45分」のような1行を、勤務時間の欄に分ける。
   交替は ／ や 、 で区切ってもらう。欄が足りないときは、足りない分が新しい勤務として増える */
function ixShifts(v, pi) {
  const out = [];
  /* 全角で打たれることが多いので、数字だけ半角にそろえてから読む */
  const half = String(v).replace(/[０-９]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0));
  half.split(/[／/、,]+/).map(s => s.trim()).filter(Boolean).forEach((s, i) => {
    const t = s.match(new RegExp(`(\\d{1,2})\\s*[:：]\\s*(\\d{2})\\s*${IX_TO}+\\s*(\\d{1,2})\\s*[:：]\\s*(\\d{2})`));
    if (!t) return;
    const hm = (h, m) => `${+h}:${m}`;
    const b = s.match(/休憩\s*(\d{1,3})/);
    out.push({ path: `positions.${pi}.shifts.${i}.start`, next: hm(t[1], t[2]), show: `勤務${i + 1} 開始` });
    out.push({ path: `positions.${pi}.shifts.${i}.end`, next: hm(t[3], t[4]), show: `勤務${i + 1} 終了` });
    if (b) out.push({ path: `positions.${pi}.shifts.${i}.breakMin`, next: b[1], show: `勤務${i + 1} 休憩(分)` });
  });
  return out;
}

/* 「18〜45」「18歳以上」「不問」などを、年齢の下限・上限に分ける */
function ixAges(v, pi) {
  const s = String(v).replace(/[０-９]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0));
  /* 「不問」はわざと制限を書いていない。読み取れなかったのとは違うので、
     null を返して「何も入れないのが正解」だと伝える（[] は読み取れなかったの意味） */
  if (/不問|制限なし|特になし|^なし$/.test(s)) return null;
  const r = s.match(new RegExp(`(\\d{1,2})\\s*歳?\\s*${IX_TO}+\\s*(\\d{1,2})`));
  if (r) return [
    { path: `positions.${pi}.ageMin`, next: r[1], show: '年齢 下限' },
    { path: `positions.${pi}.ageMax`, next: r[2], show: '年齢 上限' }];
  const one = s.match(/(\d{1,2})\s*歳?\s*(以上|まで|以下)/);
  if (one) return [{
    path: `positions.${pi}.${one[2] === '以上' ? 'ageMin' : 'ageMax'}`,
    next: one[1], show: one[2] === '以上' ? '年齢 下限' : '年齢 上限',
  }];
  return [];
}

const INTAKE_FIELDS = [
  /* ===== 最低限 ===== */
  /* まず条件まわり。現場を見ていなくても書けるので、ここから埋めてもらう */
  { label: '時給', pos: 'pay', kind: 'num', req: true, group: '条件',
    hint: '数字だけ。幅があるなら下限', ex: '1400' },
  { label: '勤務地', path: 'company.address', req: true, group: '条件',
    hint: '市町村まで', ex: '茨城県土浦市中村西根' },
  { label: '勤務時間', req: true, group: '条件', expand: ixShifts,
    done: (c, pi) => (c.positions[pi].shifts || []).some(s => filled(s.start) && filled(s.end)),
    hint: '開始〜終了と休憩。交替なら ／ で区切る', ex: '8:15〜16:45 休憩45分 ／ 20:15〜4:45 休憩45分' },
  { label: '年齢（提案可能年齢）', req: true, group: '条件', expand: ixAges,
    done: (c, pi) => filled(c.positions[pi].ageMin) || filled(c.positions[pi].ageMax),
    hint: '下限〜上限。制限がなければ「不問」', ex: '18〜45' },
  { label: '性別（提案可能）', pos: 'sex', kind: 'opt', opts: () => OPT.sex, req: true, group: '条件',
    hint: '男性・女性・不問のどれか', ex: '不問' },

  { label: '企業の説明', path: 'company.description', req: true, group: '会社のこと',
    hint: '何をつくっている会社か。1行で', ex: '床材・壁紙など内装材のメーカー' },
  { label: '完成品・用途', pos: 'product', req: true, group: '仕事の中身',
    hint: 'つくっているものは何で、最後に何になるか', ex: '戸建て住宅の窓になるアルミサッシの枠' },
  { label: '作業内容', pos: 'task', req: true, group: '仕事の中身',
    hint: 'どこで・何を使って・1日どれくらい', ex: '工場内のライン横で、電動ドライバーを使って窓枠のネジ締めと目視検査。1日約200本' },
  { label: '教育期間', kg: 'q09', req: true, group: '教え方',
    hint: '独り立ちまで何日・何か月か', ex: '初日は座学、2日目から現場、1か月で独り立ち' },
  { label: '誰が教えるか', kg: 'q10', req: true, group: '教え方',
    hint: '誰が、どう教えるか', ex: '専任の担当者がマンツーマン' },
  { label: '作業の進み方', kg: 'q20', req: true, group: '仕事の中身',
    hint: 'ライン作業か、自分のペースで進められるか', ex: 'ラインではなく、自分のペースで1つずつ' },

  /* ===== あるといい ===== */
  { label: '業種', path: 'company.industry', group: '会社のこと', kind: 'opt', opts: () => INDUSTRIES,
    hint: '決まった一覧から選びます', ex: '金属製品製造業' },
  { label: '生産品目', path: 'company.products', group: '会社のこと',
    hint: 'この工場でつくっているもの', ex: '自動車部品、建機部品' },
  { label: '作業姿勢', pos: 'posture', kind: 'opt', opts: () => OPT.posture, group: '仕事の中身',
    hint: '立ち作業・座り作業・両方のどれか', ex: '座り作業' },
  { label: '資格・経験', pos: 'qualification', group: '仕事の中身',
    hint: '要らないなら「不要」と書く', ex: '不要' },
  { label: '残業', pos: 'overtimeH', kind: 'num', group: '時間とお休み',
    hint: '月に何時間くらいか。数字だけ', ex: '10' },
  { label: '年間休日', path: 'hearing.annualHolidays', kind: 'num', group: '時間とお休み',
    hint: '数字だけ', ex: '131' },
  { label: '作業の速さ', kg: 'q21', group: '仕事の中身', hint: '早いか遅いか', ex: 'ゆっくり。急かされない' },
  { label: '動きの有無', kg: 'q07', group: '仕事の中身', hint: '一ヵ所で動かないのか、動きはあるのか', ex: '座ったまま、ほぼ動かない' },
  { label: '音', kg: 'q15', group: '職場の様子', hint: 'うるさいか、静かか', ex: '静か。会話できる' },
  { label: '臭い', kg: 'q16', group: '職場の様子', hint: '', ex: 'とくに気にならない' },
  { label: 'きれいさ', kg: 'q14', group: '職場の様子', hint: '綺麗か、汚いか', ex: '新しい工場で明るい' },
  { label: '男女比', kg: 'q18', group: '職場の様子', hint: '', ex: '女性6割' },
  { label: '人間関係', kg: 'q23', group: '職場の様子', hint: '聞きやすい雰囲気かどうか', ex: '質問しやすい。年齢層が近い' },
  { label: 'bringメンバーの人数', kg: 'q12', group: '職場の様子', hint: '自社スタッフが何人いるか', ex: '8名' },
  { label: '転籍実績', kg: 'q36', group: 'この先のこと', hint: '有無と人数。無いなら「無」', ex: 'あり。3年で4名' },
  { label: 'どんな人が転籍するか', kg: 'q37', group: 'この先のこと', hint: '', ex: '欠勤なく2年続けた人' },
  { label: '交替に入るまでの日勤期間', kg: 'q25', group: 'この先のこと', hint: '交替勤務の案件だけ', ex: '3か月' },
  { label: '特有の難しさ', kg: 'q26', group: '仕事の中身', hint: '隠さず書く。先に伝えたほうが定着します', ex: '顕微鏡を使うので目が疲れる' },
  { label: '退職理由', kg: 'q35', group: 'この先のこと', hint: 'どんな理由で辞めていくか', ex: '夜勤がきつくて半年で数名' },
  { label: '食堂', kg: 'q28', group: '休憩・食事', hint: 'あるか、支払い方法', ex: 'あり。1食300円、現金' },
  { label: '休憩の様子', kg: 'q30', group: '休憩・食事', hint: 'みんなどう過ごしているか', ex: '休憩室で弁当。スマホ可' },
  { label: '昼休憩に外に出られるか', kg: 'q33', group: '休憩・食事', hint: '', ex: '出られる。コンビニまで車5分' },
  { label: 'その他（寮・送迎・駐車場など）', path: 'merit.notes', group: 'そのほか',
    hint: '1行に1つ。そのまま原稿の材料になります', ex: '寮あり（家賃半額）\n駐車場あり・無料\n送迎なし' },
];

const intakeReq = () => INTAKE_FIELDS.filter(f => f.req);
const intakeOpt = () => INTAKE_FIELDS.filter(f => !f.req);

/* 項目が書き込まれる場所。職種の欄は、選んだ職種の番号で決まる */
function intakePath(f, pi) {
  if (f.kg) return 'kengaku.' + f.kg;
  if (f.pos) return `positions.${pi}.${f.pos}`;
  return f.path;
}

/* 渡す用の、白紙の記入フォーマット */
function intakeTemplate() {
  const sec = (title, list) => `━━━ ${title} ━━━\n` + list.map(f =>
    `${f.label}：\n　（${f.hint || ''}${f.hint ? '／' : ''}例：${String(f.ex).replace(/\n/g, ' ／ ')}）`).join('\n');
  return `【${'企業情報シート'}】
この形のまま、コロンのうしろに書いて返してください。
分からない項目は空のままで大丈夫です。行ごと消してもかまいません。

${sec('最低限ここだけは', intakeReq())}

${sec('書けるとさらに良いもの', intakeOpt())}`;
}

/* 貼られた文章を項目ごとに切り分ける。
   「ラベル：値」の形。次のラベルが出るまでを1つの値として扱うので、複数行でも入る */
function intakeParse(text) {
  const lines = String(text).replace(/\r\n?/g, '\n').split('\n');
  const labels = INTAKE_FIELDS.map(f => f.label).sort((a, b) => b.length - a.length);
  const out = {}; const unknown = []; let cur = null, buf = [];
  const flush = () => {
    if (!cur) { buf = []; return; }
    /* 書式に入れた案内文（例：…）は値ではないので落とす */
    const v = buf.map(x => x.trim()).filter(x => x && !/^[（(]\s*(?:.*?／)?例：/.test(x)).join('\n').trim();
    if (v) out[cur] = v;
    buf = [];
  };
  for (const raw of lines) {
    /* Excelから2列ぶんコピーして貼ると「項目名〈タブ〉値」になる。コロンと同じに扱う */
    const line = raw.replace(/^[━─\-\s]*/, '').replace(/^([^\t]{1,24}?)\t+/, '$1：');
    const m = line.match(/^(.{1,24}?)\s*[：:]\s*(.*)$/);
    const head = m ? m[1].trim() : '';
    const hit = m && labels.find(l => l === head);
    if (hit) { flush(); cur = hit; if (m[2].trim()) buf.push(m[2]); continue; }
    /* 知らない項目名も、見出しの形をしていたら区切りとして扱う。
       そうしないと、直前の項目の中に紛れ込んで値が壊れる。
       「12:00〜13:00」のような時刻と区別するため、日本語が入っていることを条件にする */
    if (m && head.length >= 2 && head.length <= 16 && /[ぁ-んァ-ヶ一-龠]/.test(head) && !/[、。]/.test(head)) {
      flush(); cur = null;
      if (!unknown.includes(head)) unknown.push(head);
      continue;
    }
    if (cur) buf.push(raw);
  }
  flush();
  Object.defineProperty(out, '__unknown', { value: unknown, enumerable: false });
  return out;
}

/* 取り込んだ値を、案件のどの欄にどう入れるかの一覧を作る。
   保存する前に必ずこれを画面に出す */
function intakePlan(c, parsed, pi, overwrite) {
  const plan = [];
  /* 決まった欄に入れられなかった言葉。最後にまとめて特記事項へ回す */
  const spill = [];
  /* 1つの記入が複数の欄に分かれるもの（勤務時間・年齢）は、分かれた先ごとに1行出す。
     どこに何が入るかを隠さないため */
  const pushOne = (f, path, next, show) => {
    const cur = String(get(c, path) ?? '');
    const label = show ? `${f.label}（${show}）` : f.label;
    if (String(cur).trim() === String(next).trim()) { plan.push({ f, label, path, cur, next, skip: '同じ値です' }); return; }
    if (cur && !overwrite) { plan.push({ f, label, path, cur, next, skip: 'すでに入っています' }); return; }
    plan.push({ f, label, path, cur, next, write: true });
  };
  for (const f of INTAKE_FIELDS) {
    const v = parsed[f.label];
    if (v === undefined) continue;
    if (f.expand) {
      const parts = f.expand(v, pi);
      /* null は「わざと何も入れない」（不問など）。[] は「読み取れなかった」 */
      if (parts === null) { plan.push({ f, label: f.label, path: '', cur: '', next: v, skip: '制限なしとして、何も入れません' }); continue; }
      if (parts.length) { parts.forEach(p => pushOne(f, p.path, p.next, p.show)); continue; }
      /* 形が決まった欄に入れられなかったときは、書かれた言葉を捨てずに特記事項へ回す。
         「5時から16時の間で8時間のシフト制」のように、開始と終了では表せない書き方があるため。
         黙って消すと、現場が書いてくれたことが原稿に出てこなくなる。
         複数あっても潰し合わないよう、いったん集めて最後に1回だけ書く */
      spill.push(`${f.label}：${v}`);
      continue;
    }
    const path = intakePath(f, pi);
    const cur = f.path === 'merit.notes' ? String(get(c, path) || '') : String(get(c, path) ?? '');
    let next = v, note = '';
    if (f.kind === 'num') {
      const n = String(v).replace(/[^\d.]/g, '');
      if (!n) { plan.push({ f, label: f.label, path, cur, next: '', skip: '数字が読み取れません' }); continue; }
      next = n;
    } else if (f.kind === 'opt') {
      const opts = f.opts();
      const exact = opts.find(o => o === v);
      /* 「男女」「男女とも」と書かれることが多い。これは性別を問わないという意味なので
         「不問」に寄せる。そのままだと選択肢に無くて落ちてしまう */
      const alias = !exact && opts.includes('不問') && /^男女|^どちら|^両方/.test(v) ? '不問' : '';
      const near = exact || alias || opts.find(o => o.includes(v) || v.includes(o));
      if (!near) { plan.push({ f, label: f.label, path, cur, next: '', skip: `決まった選択肢にありません（${opts.slice(0, 3).join('・')}…）` }); continue; }
      next = near; if (!exact) note = `「${v}」を「${near}」として取り込みます`;
    }
    if (String(cur).trim() === String(next).trim()) { plan.push({ f, label: f.label, path, cur, next, skip: '同じ値です' }); continue; }
    if (cur && !overwrite) { plan.push({ f, label: f.label, path, cur, next, skip: 'すでに入っています' }); continue; }
    plan.push({ f, label: f.label, path, cur, next, note, write: true });
  }
  if (spill.length) {
    const cur = String(get(c, 'merit.notes') || '');
    const add = spill.filter(l => !cur.includes(l));
    if (add.length) {
      plan.push({
        f: { label: '特記事項' }, label: '特記事項へ回すもの', path: 'merit.notes',
        cur: cur ? '（いまの特記事項に足す）' : '', next: [cur, ...add].filter(Boolean).join('\n'),
        write: true, note: add.join(' ／ ') + ' を、開始と終了の形にできなかったので言葉のまま残します',
      });
    }
  }
  return plan;
}

const intakeState = () => (S.intake = S.intake || {
  /* 貼り付けの下書きと、その現場の名前 */
  text: '', name: '',
  /* 派遣先ごとにシートが分かれたブックを読んだとき */
  book: null, merge: false,
  /* 一覧の絞り込みと、1件を直しているときの中身 */
  q: '', editId: '', edit: null,
});

/* ===== 現場情報の保存先 =====
   案件レコードには書き込まない。求人を作るための材料として、別に持つ。
   案件（562件）の多くは広告の取込でできたもので、名前の重複や断片も多い。
   シートを案件に結びつけようとすると取り違えるので、現場の一覧として独立させている。 */

const siteList = () => Object.values(S.sites || {})
  .sort((a, b) => String(a.name).localeCompare(String(b.name), 'ja'));

/* 書かれている項目だけを順番どおりに取り出す */
const siteFilled = s => INTAKE_FIELDS
  .map(f => [f.label, String(((s || {}).fields || {})[f.label] || '').trim()])
  .filter(([, v]) => v);

const siteReqMissing = s => intakeReq()
  .filter(f => !String(((s || {}).fields || {})[f.label] || '').trim()).map(f => f.label);

/* 名前をそのままIDにする。同じシートを読み直したら上書きされてほしいため */
const siteId = name => String(name || '').trim();

/* merge を立てると、いま入っている内容に足す（書かれていない項目は消さない）。
   足りない項目だけを集めたCSVを読み戻すときに使う。
   シートをまるごと読み直すときは merge なし＝書かれたものがその現場の全部になる */
async function siteSave(name, fields, opt) {
  const o = opt === true ? { quiet: true } : (opt || {});
  const id = siteId(name);
  if (!id) { toast('名前がありません', 'warn'); return false; }
  const now = o.merge ? { ...((S.sites[id] || {}).fields || {}) } : {};
  INTAKE_FIELDS.forEach(f => {
    const v = String(fields[f.label] || '').trim();
    if (v) now[f.label] = v; else if (!o.merge) delete now[f.label];
  });
  await Store.put('sites', id, { id, name: id, fields: now, updatedAt: nowISO(), updatedBy: S.me || '' });
  if (!o.quiet) toast(`「${id}」を保存しました`);
  return true;
}

/* 足りない最低限の項目だけを並べたCSV。
   31枚のブックを開き直してもらうより、この1枚を埋めてもらうほうが早い。
   読み戻すときは、いまの内容に足す（ほかの項目は消えない） */
function intakeMissingCsv() {
  const rows = [['現場', '項目', '記入欄', '書き方・例']];
  siteList().forEach(s => {
    intakeReq().forEach(f => {
      if (String((s.fields || {})[f.label] || '').trim()) return;
      rows.push([s.name, f.label, '', ifHint(f)]);
    });
  });
  return rows;
}

function intakeDownloadMissing() {
  const rows = intakeMissingCsv();
  if (rows.length < 2) { toast('足りない項目はありません', 'warn'); return; }
  const q = v => (/[",\r\n]/.test(v) ? '"' + String(v).replace(/"/g, '""') + '"' : v);
  saveFile('現場情報_足りない項目.csv',
    '﻿' + rows.map(r => r.map(q).join(',')).join('\r\n') + '\r\n', 'text/csv;charset=utf-8');
  toast(`${rows.length - 1}件の空欄を書き出しました`);
}

/* ===== 画面 ===== */

const CASE_SUBNAV = [['cases', '#/cases', '案件一覧'], ['intake', '#/intake', '現場情報']];
const caseSubnav = cur => `<nav class="subnav">${CASE_SUBNAV.map(([k, h, l]) =>
  `<a href="${h}"${k === cur ? ' aria-current="page"' : ''}>${esc(l)}</a>`).join('')}</nav>`;

function viewIntake() {
  const I = intakeState();
  const sites = siteList();
  const book = I.book;
  const q = String(I.q || '').trim();
  const shown = q ? sites.filter(s => String(s.name).includes(q)) : sites;

  /* 読み込んだ内容の下書き。保存するまではこの中だけにある */
  const pasted = !book && I.text.trim() ? intakeParse(I.text) : null;

  const fieldRow = (label, v) => `<tr><td style="white-space:nowrap">${esc(label)}</td>
    <td class="small">${esc(String(v).slice(0, 80))}</td></tr>`;

  return `<div class="awpage">
  <div class="pagehead"><div><div class="eyebrow">SITES</div><h1>現場情報</h1></div>
    <span class="sub">求人を作るための材料です。案件データは書き換えません</span>
    <span class="spacer"></span><span class="sub">${sites.length}件</span></div>
  ${caseSubnav('intake')}

  <div class="panel">
    <div class="row"><h3 style="margin:0">1. 記入フォーマット</h3><span class="spacer"></span>
      <button class="btn primary" data-act="itdlcsv">CSVをダウンロード</button>
      <button class="btn" data-act="itdlfmt">テキストをダウンロード</button>
      <button class="btn ghost" data-act="itcopyfmt">コピー</button></div>
    <p>現場を見た人に渡して埋めてもらってください。CSVはExcelで開けます。<b>B列に書くだけ</b>です。
      派遣先ごとにシートを分けた1つのExcelでもかまいません。最低限の${intakeReq().length}項目だけでも、原稿の中身が変わります。</p>
    <details><summary class="small muted">フォーマットの中身を見る（テキスト版）</summary>
      <pre class="prompt" id="it-fmt" style="margin-top:10px">${esc(intakeTemplate())}</pre></details>
  </div>

  <div class="panel">
    <h3>2. 記入された内容を読み込む</h3>
    <div class="row" style="margin-bottom:10px">
      <label class="btn primary" for="it-file" tabindex="0">記入済みファイルを選ぶ</label>
      <input type="file" id="it-file" accept=".csv,.xlsx,.xls,.txt,text/csv,text/plain" hidden>
      <span class="small muted">CSV・Excel（.xlsx）どちらでも。シートが分かれていれば、まとめて読みます</span></div>
    <p>ファイルがないときは、返ってきた文章をそのまま下に貼ってください。
      「項目名：値」の行を拾います。Excelから2列ぶんコピーして貼っても読めます。</p>
    <textarea id="it-text" rows="6" placeholder="企業の説明：床材・壁紙など内装材のメーカー&#10;完成品・用途：…">${esc(I.text)}</textarea>
    ${pasted && Object.keys(pasted).length ? `
      <div class="fg" style="margin-top:12px"><div class="f w2"><label for="it-name">この現場の名前</label>
        <input class="inp" id="it-name" value="${esc(I.name || '')}" placeholder="例：LIXIL土浦　／　東日京三電線 日勤フォークリフト">
        <small>同じ名前で保存すると上書きされます</small></div></div>
      <div class="row" style="margin-top:8px"><span class="small muted">読み取れた ${Object.keys(pasted).length}項目</span>
        <span class="spacer"></span><button class="btn primary" data-act="itsavepaste">この内容で保存する</button></div>
      <table class="list" style="margin-top:8px"><tbody>${Object.entries(pasted).map(([k, v]) => fieldRow(k, v)).join('')}</tbody></table>
      ${pasted.__unknown && pasted.__unknown.length ? `<div class="banner warn" style="margin-top:10px">
        知らない項目名がありました：<b>${pasted.__unknown.map(esc).join('・')}</b>。この行は取り込みません。</div>` : ''}` : ''}
  </div>

  ${!book ? '' : `<div class="panel">
    <div class="row"><h3 style="margin:0">${I.merge ? '読み込んだ追記ぶん' : '読み込んだシート'}（${book.length}件）</h3><span class="spacer"></span>
      <button class="btn primary" data-act="itsavebook">${I.merge
        ? `${book.length}件に反映する` : `${book.filter(b => b.n >= 3).length}枚をまとめて保存`}</button>
      <button class="btn ghost" data-act="itbookclear">やめる</button></div>
    <p>${I.merge
      ? '足りない項目を埋めて返してもらった表です。<b>いまの内容に足します。</b>書かれていない項目は消えません。'
      : 'シート名がそのまま現場の名前になります。同じ名前があれば、その現場の内容を<b>これで置きかえます。</b>記入が1〜2項目のシートは、ひな形とみて保存しません。'}</p>
    <table class="list"><thead><tr><th>${I.merge ? '現場' : 'シート（＝現場の名前）'}</th><th>記入</th><th>いまの状態</th></tr></thead><tbody>
      ${book.map(b => {
        const name = b.name.trim();
        const cur = S.sites[siteId(name)];
        const thin = !I.merge && b.n < 3;
        return `<tr${thin ? ' class="muted"' : ''}>
          <td>${esc(name)}${thin ? ' <span class="chip warn plain">ひな形とみて保存しません</span>' : ''}</td>
          <td class="small muted">${b.n}項目</td>
          <td class="small">${thin ? '—'
            : I.merge ? (cur ? '<span class="chip ok plain">足します</span>'
              : '<span class="chip warn plain">この名前の現場がありません</span>')
            : cur ? '<span class="chip warn plain">置きかえます</span>' : '<span class="chip ok plain">新しく保存</span>'}</td></tr>`;
      }).join('')}
    </tbody></table>
  </div>`}

  ${I.editId ? (() => {
    const s = S.sites[I.editId]; if (!s) return '';
    return `<div class="panel">
      <div class="row"><h3 style="margin:0">「${esc(s.name)}」を直す</h3><span class="spacer"></span>
        <button class="btn primary" data-act="itedsave">保存する</button>
        <button class="btn ghost" data-act="itedclose">閉じる</button></div>
      <p class="small muted">最後の更新：${fmtDT(s.updatedAt)} ${esc(s.updatedBy || '')}</p>
      <div class="fg">${INTAKE_FIELDS.map(f => `<div class="f wf">
        <label for="ited-${esc(f.label)}">${esc(f.label)}${f.req ? ' <span class="chip warn plain">最低限</span>' : ''}</label>
        <input class="inp" id="ited-${esc(f.label)}" data-ited="${esc(f.label)}"
          value="${esc((I.edit || {})[f.label] || '')}" placeholder="${esc(f.ex)}">
        <small>${esc(f.hint || '')}</small></div>`).join('')}</div>
    </div>`;
  })() : ''}

  <div class="panel">
    <div class="row"><h3 style="margin:0">保存されている現場情報</h3><span class="spacer"></span>
      ${sites.length ? '<button class="btn" data-act="itdlmiss">足りない項目だけ書き出す</button>' : ''}
      <input class="inp" id="it-q" data-itq value="${esc(I.q || '')}" placeholder="名前で探す" style="max-width:220px"></div>
    ${sites.length ? `<p class="small muted">空いている最低限の項目だけを、1枚のCSVにまとめて書き出せます。
      埋めて返してもらい、上の2で読み込むと、<b>いまの内容に足されます</b>（ほかの項目は消えません）。
      シートを1枚ずつ開き直してもらうより早く済みます。</p>` : ''}
    ${!sites.length ? '<p class="small muted">まだありません。上の2で読み込んでください。</p>' : `
    <table class="list"><thead><tr><th>現場</th><th>記入</th><th>足りない最低限</th><th>更新</th><th></th></tr></thead><tbody>
      ${shown.map(s => {
        const miss = siteReqMissing(s);
        return `<tr>
          <td>${esc(s.name)}</td>
          <td class="small muted">${siteFilled(s).length}項目</td>
          <td class="small">${miss.length ? `<span style="color:var(--warn)">${miss.map(esc).join('・')}</span>` : '<span class="muted">なし</span>'}</td>
          <td class="small muted">${fmtMD(s.updatedAt)} ${esc(s.updatedBy || '')}</td>
          <td><button class="btn sm" data-act="ited" data-id="${esc(s.id)}">直す</button>
            <button class="btn sm ghost" data-act="itdel" data-id="${esc(s.id)}">削除</button></td></tr>`;
      }).join('')}
    </tbody></table>
    ${q && !shown.length ? '<p class="small muted">見つかりません。</p>' : ''}`}
  </div>
  </div>`;
}

function intakeChange(el) {
  const I = intakeState();
  if (el.id === 'it-text') { I.text = el.value; }
  else if (el.id === 'it-name') { I.name = el.value; return; }
  else if (el.dataset.ited !== undefined) { (I.edit = I.edit || {})[el.dataset.ited] = el.value; return; }
  else return;
  rerender();
}

/* 貼り付けた1件を保存する */
async function intakeSavePaste() {
  const I = intakeState();
  if (needMe()) return;
  const name = String(I.name || '').trim();
  if (!name) { toast('この現場の名前を入れてください', 'warn'); const el = $('#it-name'); if (el) el.focus(); return; }
  const fields = intakeParse(I.text);
  if (!Object.keys(fields).length) { toast('読み取れる項目がありません', 'warn'); return; }
  if (await siteSave(name, fields)) { I.text = ''; I.name = ''; rerender(); }
}

/* 読み込んだブックを、シートごとに保存する */
async function intakeSaveBook() {
  const I = intakeState();
  if (needMe()) return;
  /* 追記ぶん（足りない項目を埋めて返してもらった表）は、項目が1つでも反映する。
     シートをまるごと読んだときだけ、記入の少ないものをひな形として外す */
  const targets = (I.book || []).filter(b => I.merge || b.n >= 3);
  if (!targets.length) { toast('保存できるものがありません', 'warn'); return; }
  let ok = 0;
  for (const b of targets) {
    try { if (await siteSave(b.name.trim(), intakeParse(b.text), { quiet: true, merge: !!I.merge })) ok++; }
    catch (e) { console.error(e); toast(`「${b.name.trim()}」を保存できませんでした`, 'warn'); break; }
  }
  const wasMerge = !!I.merge;
  I.book = null; I.merge = false; I.text = '';
  rerender();
  toast(`${ok}件の現場情報を${wasMerge ? '更新' : '保存'}しました`);
}

function intakeEditOpen(id) {
  const I = intakeState();
  const s = S.sites[id]; if (!s) return;
  I.editId = id; I.edit = { ...(s.fields || {}) };
  rerender();
}

async function intakeEditSave() {
  const I = intakeState();
  if (needMe()) return;
  const s = S.sites[I.editId]; if (!s) return;
  if (await siteSave(s.name, I.edit || {})) { I.editId = ''; I.edit = null; rerender(); }
}

async function intakeDelete(id) {
  const s = S.sites[id]; if (!s) return;
  if (!confirm(`「${s.name}」の現場情報を削除します。よろしいですか。`)) return;
  await Store.del('sites', id);
  const I = intakeState(); if (I.editId === id) { I.editId = ''; I.edit = null; }
  rerender();
  toast('削除しました');
}
async function intakeCopyFormat() {
  try {
    await navigator.clipboard.writeText(intakeTemplate());
    toast('フォーマットをコピーしました');
  } catch (e) {
    toast('コピーできませんでした。フォーマットの中身を開いて、手で選んでコピーしてください', 'warn');
  }
}

/* メモ帳やExcelで開いても文字化けしないよう、先頭にBOMを付けて保存する */
function intakeDownloadFormat() {
  saveFile('企業情報シート.txt', '﻿' + intakeTemplate().replace(/\n/g, '\r\n'), 'text/plain;charset=utf-8');
  toast('企業情報シート.txt を保存しました');
}
