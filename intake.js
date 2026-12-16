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
  if (/不問|制限なし|特になし|^なし$/.test(s)) return [];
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
      if (!parts.length) plan.push({ f, label: f.label, path: '', cur: '', next: v, skip: '読み取れませんでした（書き方・例を見てください）' });
      else parts.forEach(p => pushOne(f, p.path, p.next, p.show));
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
  return plan;
}

const intakeState = () => (S.intake = S.intake || {
  kyoten: '', caseId: '', text: '', pi: 0, overwrite: false,
  /* 派遣先ごとにシートが分かれたブックを読んだときだけ使う */
  book: null, bookAt: 0, bookDone: {},
});

/* シート名から案件を推す。迷いが出ないよう、ぴったり1件のときだけ推す。
   同じ名前の案件が拠点違いで複数あることがあるので、そのときは人に選んでもらう */
const ixNorm = s => String(s || '').replace(/[株式会社（）()\s　・㈱]/g, '').toLowerCase();
function intakeGuessCase(sheetName) {
  const q = ixNorm(sheetName);
  const hit = Object.values(S.cases).map(normalizeCase).filter(c => ixNorm(caseName(c)) === q);
  return hit.length === 1 ? hit[0] : null;
}

/* 読み込んだブックの中の1枚を、取り込む対象にする */
function intakePickSheet(i) {
  const I = intakeState();
  if (!I.book || !I.book[i]) return;
  I.bookAt = i;
  I.text = I.book[i].text;
  I.pi = 0;
  const c = intakeGuessCase(I.book[i].name);
  I.caseId = c ? c.id : '';
  I.kyoten = c ? (c.kyoten || '拠点未設定') : '';
}

/* ===== 画面 ===== */

const CASE_SUBNAV = [['cases', '#/cases', '案件一覧'], ['intake', '#/intake', '企業情報の取込']];
const caseSubnav = cur => `<nav class="subnav">${CASE_SUBNAV.map(([k, h, l]) =>
  `<a href="${h}"${k === cur ? ' aria-current="page"' : ''}>${esc(l)}</a>`).join('')}</nav>`;

function viewIntake() {
  const I = intakeState();
  const all = Object.values(S.cases).map(normalizeCase);
  const kyoN = id => all.filter(x => (x.kyoten || '') === id).length;
  const kyoOpts = cfg().kyotens.map(k => k.id).filter(k => kyoN(k)).map(k => `${k}（${kyoN(k)}件）`);
  if (kyoN('')) kyoOpts.push(`拠点未設定（${kyoN('')}件）`);
  const kyoVal = I.kyoten ? kyoOpts.find(o => o.startsWith(I.kyoten + '（')) || '' : '';
  const list = I.kyoten ? awCaseList(I.kyoten === '拠点未設定' ? '' : I.kyoten) : [];
  const c = I.caseId && S.cases[I.caseId] ? normalizeCase(S.cases[I.caseId]) : null;
  const pi = Math.min(I.pi || 0, c ? Math.max(0, c.positions.length - 1) : 0);

  const sel = (id, opts, cur, blank) => `<select class="inp" id="${id}">${blank ? `<option value="">${blank}</option>` : ''}${
    opts.map(o => `<option${o === cur ? ' selected' : ''}>${esc(o)}</option>`).join('')}</select>`;

  const parsed = c && I.text.trim() ? intakeParse(I.text) : null;
  const plan = parsed ? intakePlan(c, parsed, pi, I.overwrite) : null;
  const willWrite = plan ? plan.filter(x => x.write) : [];
  const skipped = plan ? plan.filter(x => !x.write) : [];
  const gotNone = parsed && !Object.keys(parsed).length;

  const row = x => `<tr${x.write ? '' : ' class="muted"'}>
    <td>${esc(x.label || x.f.label)}${x.f.req ? ' <span class="chip warn plain">最低限</span>' : ''}</td>
    <td class="small">${x.cur ? esc(String(x.cur).slice(0, 40)) : '<span class="muted">（空）</span>'}</td>
    <td class="small">${x.write ? `<b>${esc(String(x.next).slice(0, 60))}</b>` : '<span class="muted">—</span>'}</td>
    <td class="small muted">${esc(x.skip || x.note || (x.cur ? '上書き' : '新しく入れる'))}</td></tr>`;

  /* 見た目は求人作成の画面とそろえる（.awpage の余白とテキスト欄の体裁を借りる） */
  return `<div class="awpage">
  <div class="pagehead"><div><div class="eyebrow">INTAKE</div><h1>企業情報の取込</h1></div>
    <span class="sub">記入してもらった企業情報を、案件に流し込みます</span></div>
  ${caseSubnav('intake')}

  <div class="panel">
    <div class="row"><h3 style="margin:0">1. 記入フォーマット</h3><span class="spacer"></span>
      <button class="btn primary" data-act="itdlcsv">CSVをダウンロード</button>
      <button class="btn" data-act="itdlfmt">テキストをダウンロード</button>
      <button class="btn ghost" data-act="itcopyfmt">コピー</button></div>
    <p>このフォーマットを、現場を見た人に渡して埋めてもらってください。
      CSVはExcelで開けます。<b>B列に書いてもらうだけ</b>です。記入後のファイルは、下の3でそのまま読み込めます。
      最低限の${intakeReq().length}項目だけでも、原稿の中身がはっきり変わります。</p>
    <details><summary class="small muted">フォーマットの中身を見る（テキスト版）</summary>
      <pre class="prompt" id="it-fmt" style="margin-top:10px">${esc(intakeTemplate())}</pre></details>
  </div>

  ${!I.book ? '' : `<div class="panel">
    <div class="row"><h3 style="margin:0">読み込んだシート（${I.book.length}枚）</h3><span class="spacer"></span>
      <span class="small muted">取込済 ${Object.keys(I.bookDone).length} / ${I.book.length}</span>
      <button class="btn sm ghost" data-act="itbookclear">やめる</button></div>
    <p>派遣先ごとにシートが分かれています。1枚ずつ、入れる案件を確かめてから取り込んでください。
      案件名がぴったり一致したシートだけ、案件を先に選んであります。</p>
    <table class="list"><thead><tr><th>シート</th><th>記入</th><th>入れる案件</th><th></th></tr></thead><tbody>
      ${I.book.map((b, i) => {
        const g = intakeGuessCase(b.name);
        const done = I.bookDone[b.name];
        return `<tr${i === I.bookAt ? ' style="background:var(--accent-soft)"' : ''}>
          <td>${esc(b.name.trim())}${b.n < 3 ? ' <span class="chip warn plain">ひな形かも</span>' : ''}</td>
          <td class="small muted">${b.n}項目</td>
          <td class="small">${done ? esc(done) : g ? esc(caseName(g)) : '<span class="muted">選んでください</span>'}</td>
          <td>${done ? '<span class="chip ok plain">取込済</span>'
            : `<button class="btn sm${i === I.bookAt ? ' primary' : ''}" data-act="itpick" data-i="${i}">${i === I.bookAt ? '選択中' : '開く'}</button>`}</td></tr>`;
      }).join('')}
    </tbody></table>
  </div>`}

  <div class="panel">
    <h3>2. どの案件に入れますか</h3>
    <div class="fg">
      <div class="f"><label for="it-kyoten">拠点</label>${sel('it-kyoten', kyoOpts, kyoVal, '選んでください')}</div>
      <div class="f w2"><label for="it-case">案件</label>${
        I.kyoten ? sel('it-case', list.map(awLabel), c ? awLabel(c) : '', '選んでください')
          : '<select class="inp" disabled><option>先に拠点を選んでください</option></select>'}</div>
      ${c && c.positions.length > 1 ? `<div class="f"><label for="it-pi">どの職種に入れるか</label>
        ${sel('it-pi', c.positions.map((p, i) => `${i + 1}. ${p.name || '職種' + (i + 1)}`), `${pi + 1}. ${c.positions[pi].name || '職種' + (pi + 1)}`)}</div>` : ''}
    </div>
    ${c && /^ad-/.test(c.id) ? `<div class="banner info" style="margin-top:10px">この案件は広告の取込から自動でできたものです。
      企業情報はまだ入っていないので、ここで入れた内容がそのまま原稿の材料になります。</div>` : ''}
  </div>

  <div class="panel">
    <h3>3. 記入された内容を読み込む</h3>
    <div class="row" style="margin-bottom:10px">
      <label class="btn primary" for="it-file" tabindex="0">記入済みファイルを選ぶ</label>
      <input type="file" id="it-file" accept=".csv,.xlsx,.xls,.txt,text/csv,text/plain" hidden>
      <span class="small muted">CSVでも、Excelで保存し直した .xlsx でも読めます</span></div>
    <p>ファイルがないときは、返ってきた文章をそのまま下に貼ってください。
      フォーマットどおりでなくても、「項目名：値」の行は拾います。Excelから2列ぶんコピーして貼っても読めます。</p>
    <textarea id="it-text" rows="10" placeholder="企業の説明：床材・壁紙など内装材のメーカー&#10;完成品・用途：…">${esc(I.text)}</textarea>
    <label class="awopt" style="margin-top:10px"><input type="checkbox" id="it-overwrite"${I.overwrite ? ' checked' : ''}>
      <span><b>すでに入っている値も上書きする</b>ふだんは空いている欄だけ埋めます</span></label>
  </div>

  ${!c || !plan ? '' : `<div class="panel">
    <div class="row"><h3 style="margin:0">4. 入る内容を確かめる</h3><span class="spacer"></span>
      <button class="btn primary" data-act="itsave"${willWrite.length ? '' : ' disabled'}>${willWrite.length}項目を保存する</button></div>
    ${gotNone ? '<div class="banner warn">「項目名：値」の行が見つかりませんでした。フォーマットの項目名と合っているか確かめてください。</div>' : ''}
    ${parsed.__unknown && parsed.__unknown.length ? `<div class="banner warn">
      知らない項目名がありました：<b>${parsed.__unknown.map(esc).join('・')}</b>。
      この行は取り込みません。フォーマットの項目名に合わせるか、「その他」にまとめてください。</div>` : ''}
    ${willWrite.length ? `<table class="list"><thead><tr><th>項目</th><th>いまの値</th><th>入る値</th><th>扱い</th></tr></thead>
      <tbody>${willWrite.map(row).join('')}</tbody></table>` : ''}
    ${skipped.length ? `<details style="margin-top:12px"><summary class="small muted">取り込まないもの ${skipped.length}件</summary>
      <table class="list" style="margin-top:8px"><thead><tr><th>項目</th><th>いまの値</th><th>入る値</th><th>理由</th></tr></thead>
      <tbody>${skipped.map(row).join('')}</tbody></table></details>` : ''}
    ${(() => {
      const still = intakeReq().filter(f => {
        if (willWrite.some(x => x.f.label === f.label)) return false;
        /* 複数の欄に分かれるものは、それぞれの欄を見て判断する */
        return f.done ? !f.done(c, pi) : !filled(get(c, intakePath(f, pi)));
      }).map(f => f.label);
      return still.length ? `<div class="banner warn" style="margin-top:12px">保存しても、最低限の
        <b>${still.map(esc).join('・')}</b> がまだ空のままです。</div>` : '';
    })()}
  </div>`}
  </div>`;
}

function intakeChange(el) {
  const I = intakeState();
  if (el.id === 'it-kyoten') { I.kyoten = el.value.replace(/（\d+件）$/, ''); I.caseId = ''; I.pi = 0; }
  else if (el.id === 'it-case') {
    const hit = awCaseList(I.kyoten === '拠点未設定' ? '' : I.kyoten).find(x => awLabel(x) === el.value);
    I.caseId = hit ? hit.id : ''; I.pi = 0;
  } else if (el.id === 'it-pi') { I.pi = Math.max(0, (parseInt(el.value, 10) || 1) - 1); }
  else if (el.id === 'it-text') { I.text = el.value; }
  else if (el.id === 'it-overwrite') { I.overwrite = el.checked; }
  rerender();
}

async function intakeSave() {
  const I = intakeState();
  const c = I.caseId && S.cases[I.caseId] ? normalizeCase(S.cases[I.caseId]) : null;
  if (!c) { toast('先に案件を選んでください', 'warn'); return; }
  const pi = Math.min(I.pi || 0, Math.max(0, c.positions.length - 1));
  const plan = intakePlan(c, intakeParse(I.text), pi, I.overwrite).filter(x => x.write);
  if (!plan.length) { toast('取り込む内容がありません', 'warn'); return; }
  await mutate(c.id, x => { plan.forEach(p => setp(x, p.path, p.next)); },
    `企業情報を取り込み（${plan.map(p => p.f.label).join('・')}）`);
  if (I.book && I.book[I.bookAt]) {
    /* ブックから読んでいるときは、済みの印を付けて次の未処理シートへ進む */
    I.bookDone[I.book[I.bookAt].name] = caseName(c);
    const next = I.book.findIndex(b => !I.bookDone[b.name]);
    if (next >= 0) intakePickSheet(next); else { I.text = ''; I.caseId = ''; }
  } else {
    I.text = '';
  }
  rerender();
  toast(`${plan.length}項目を取り込みました`
    + (I.book ? `（${Object.keys(I.bookDone).length}/${I.book.length}枚）` : ''));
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
