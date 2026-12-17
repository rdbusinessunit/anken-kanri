'use strict';
/* ペルソナ（1万件）の読み込みと、案件に合う人の見つけ方。
 *
 * もとは「persona10000.xlsx」。personas.json は表から作ったものなので、
 * 手で編集しないこと。表を更新したら作り直す：
 *   node tools/make-personas.js <ペルソナ一覧表.xlsx> .
 * 合い言葉（personas-hash.js）も一緒に書き出される。
 * 付け忘れても、push 前の node bump.js が中身を見て付け直すので、ずれたままにはならない。
 *
 * 1万件を人が探すのは無理なので、やることは3つ。
 *   1. 案件データと「重視ポイント」を照らして、合う順に並べる
 *   2. プルダウン（タイプ・年代・家族区分・希望の働き方）で絞る
 *   3. 言葉で探す（人物像名・仕事選びの希望・不安・決め手から探す）
 *
 * ファイルが重い（圧縮後で約750KB）ので、気をつけていることが2つある。
 *   ・求人作成の画面を開いたときだけ読む
 *   ・読み込みの目印はアプリの版番号ではなく、中身から作った合い言葉
 *     （PERSONAS_HASH）。版番号だと、関係ない直しのたびに取り直しになる
 */

let PERSONAS = null;        /* 読み込んだデータ。{cols, opts, rows} */
let personaErr = '';        /* 読めなかったときの理由 */
let personaReq = null;      /* 二重に読みにいかないための約束 */
/* 読めなかったときは、そのままにしておく。画面は作り直されるたびに loadPersonas を呼ぶので、
   ここで止めないと、失敗するたびに取りにいって止まらなくなる */
let personaFailed = false;
let PI = {};                /* 列の位置。cols の並びに合わせて引く */
let QI = -1;                /* 探すための文字列を入れておく位置（読み込み時に足す） */

/* 言葉で探すとき、どの欄を見るか */
const SEARCH_COLS = ['name', 'hope', 'fear', 'win', 'job', 'home', 'hobby'];

function loadPersonas(again) {
  if (again) { personaFailed = false; personaErr = ''; }
  if (PERSONAS) return Promise.resolve(PERSONAS);
  if (personaReq) return personaReq;
  if (personaFailed) return Promise.resolve(null);
  /* 目印にアプリの版番号ではなく、ペルソナの中身から作った合い言葉を使う。
     版番号だと、関係ない直しをするたびに数百KBを取り直すことになる */
  const v = typeof PERSONAS_HASH === 'string' ? PERSONAS_HASH : Date.now();
  personaReq = fetch('personas.json?h=' + v)
    .then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
    .then(j => {
      PERSONAS = j;
      PI = {};
      j.cols.forEach((k, i) => { PI[k] = i; });
      /* 言葉で探すときに毎回つなぎ直すと、1万件では打つたびに固まる。
         探す対象をあらかじめ1本の文字列にして、行の末尾に足しておく */
      QI = j.cols.length;
      const si = SEARCH_COLS.map(k => PI[k]);
      for (const r of j.rows) r[QI] = si.map(n => r[n]).join(' ').toLowerCase();
      personaErr = '';
      return j;
    })
    .catch(e => { personaErr = String(e.message || e); PERSONAS = null; personaFailed = true; return null; })
    .then(x => { personaReq = null; rerender(); return x; });
  return personaReq;
}

const pval = (row, key) => row[PI[key]];

/* 案件データのうち、ペルソナの「重視ポイント」と照らせるものを取り出す。
   使う言葉は一覧表の重視ポイントとそろえてある。
   返すのは Map（ポイント名 → なぜそう言えるか）。
   理由を画面に出して、機械の判定を人が確かめられるようにしている */
/* 見学メモは「不明」「未確認」「ー」と書かれていることがある。
   中身が書かれていないので、満たしていることの根拠には使わない */
function kgYes(v) {
  const s = String(v || '').trim();
  if (!s) return false;
  return !/^(不明|未確認|未記入|未定|わからない|わかりません|なし|無|特になし|[-ー―—－?？])$/.test(s);
}

function caseFacts(c) {
  const F = new Map();
  const add = (k, why) => { if (!F.has(k)) F.set(k, why); };
  const ps = c.positions || [];
  const kg = c.kengaku || {};
  /* 自由記述はまとめて見る。どこに書かれていても拾えるように */
  const txt = [
    (c.merit || {}).notes,
    (c.facilities || {}).otherNote,
    (c.hearing || {}).environment,
    (c.adOrder || {}).note,
    ((c.facilities || {}).checks || []).join(' '),
    ps.map(p => [p.task, p.detail, p.qualification, p.product].join(' ')).join(' '),
  ].filter(Boolean).join(' ');

  /* 収入：一般賃金より高い、または時給1,400円以上 */
  for (const p of ps) {
    const w = typeof wageCheck === 'function' ? wageCheck(c, p) : null;
    if (w && w.ok != null && w.diff >= 0) { add('収入', '一般賃金より' + Math.round(w.diff) + '円高い'); break; }
    if (+p.pay >= 1400) { add('収入', '時給' + (+p.pay).toLocaleString() + '円'); break; }
  }
  if (ps.some(p => filled(p.overtimeH) && +p.overtimeH <= 10)) add('勤務時間・残業少なめ', '残業が月10時間以下');
  if (/土日/.test((c.work || {}).holidays || '')) add('土日休み・休日', '土日休み');
  if (+((c.hearing || {}).annualHolidays) >= 120) add('休みの取りやすさ', '年間休日' + c.hearing.annualHolidays + '日');
  if (/寮|社宅|住ま|家具|家電|借り上げ/.test(txt)) add('寮・住まい', '寮や住まいの案内がある');
  if (/送迎|駐車場|マイカー|自転車|バイク/.test(txt)) add('通勤のしやすさ', '送迎や駐車場がある');
  if (ps.some(p => p.posture === '座り作業') || /軽作業|軽い|手のひら|負担が少な/.test(txt)) add('軽作業・体への負担', '体の負担が軽い');
  if (ps.some(p => /不要|なし|未経験/.test(p.qualification || ''))) add('未経験・ブランク歓迎', '資格が要らない');
  if (/資格|取得|スキル|免許|講習/.test(txt)) add('資格・スキルアップ', '資格や講習がある');
  if (/外国籍|技能実習|特定技能|やさしい日本語|ベトナム|インドネシア|ネパール/.test(txt)) add('外国語・生活サポート', '外国籍の受け入れがある');
  if (/日払い|週払い|前払い|即日/.test(txt)) add('すぐ働ける・日払い', '日払い・週払いがある');
  /* 転籍の実績は見学メモのq36。「無」と書かれているときは数えない */
  const tenseki = String(kg.q36 || '');
  if (kgYes(tenseki) && !/^(無|なし)/.test(tenseki) && /有|あり|実績|名|人/.test(tenseki)) {
    add('長期安定・正社員登用', '転籍実績：' + tenseki.slice(0, 20));
  } else if (/転籍|正社員登用|直接雇用/.test(txt)) {
    add('長期安定・正社員登用', '転籍・直接雇用の記載がある');
  }
  /* 人間関係は見学メモのq23。悪く書かれているときは数えない */
  const ningen = String(kg.q23 || '');
  if (kgYes(ningen) && !/悪|きつ|厳し|冷た|殺伐/.test(ningen)) add('職場の雰囲気・人間関係', '見学メモ：' + ningen.slice(0, 20));
  /* 派遣なので社会保険は必ず入る */
  add('社会保険', '派遣の社会保険あり');
  return F;
}

/* 案件の勤務形態から、どの働き方なら合うかを決める */
function caseWork(c) {
  const t = (c.positions || []).map(p => p.shiftType).filter(Boolean);
  if (!t.length) return { dayOnly: false, night: false };
  return { dayOnly: t.every(x => x === '日勤'), night: t.some(x => x !== '日勤') };
}

/* 年齢が案件の条件から外れている人は、はじめから外す */
function ageOK(c, age) {
  const ps = (c.positions || []).filter(p => filled(p.ageMin) || filled(p.ageMax));
  if (!ps.length || !age) return true;
  return ps.some(p => (!filled(p.ageMin) || age >= +p.ageMin) && (!filled(p.ageMax) || age <= +p.ageMax));
}

/* 事実の「珍しさ」。560件ぜんぶが持っている社会保険と、23件しかない寮を
   同じ2点で数えると、どの案件でも同じ人が上に来てしまう。
   少ない案件しか持たない事実ほど重く見る（案件が増えたら計算し直す） */
let FACT_W = null;
function factWeights() {
  const cs = Object.values(S.cases).map(normalizeCase);
  const df = {}, w = {}, n = cs.length || 1;
  cs.forEach(c => { for (const k of caseFacts(c).keys()) df[k] = (df[k] || 0) + 1; });
  /* 重みは先に全部出しておく。3万人ぶん数えるので、1人ずつ計算させない */
  for (const k in df) w[k] = Math.log(n / (df[k] + 1)) + 0.3;
  FACT_W = { n, df, w, max: Math.log(n) + 0.3 };
  return FACT_W;
}
/* どの案件にも無い決め手（外国語サポートなど）は、いちばん重いものとして扱う */
function factW(k) {
  const F = FACT_W || factWeights();
  return F.w[k] != null ? F.w[k] : F.max;
}

/* 1人ぶんの点数。満たせた決め手を足し、満たせない決め手を引く（珍しい事実ほど重い）。
   働き方が合えば+3点、ちがえば-4点。
   点のつけ方そのものより、「なぜその順なのか」が画面で見えることを優先している */
function scorePersona(row, facts, work) {
  const pts = pval(row, 'pts') || [];
  const hit = pts.filter(x => facts.has(x));
  const miss = pts.filter(x => !facts.has(x));
  const w = pval(row, 'work');
  let fit = '', bonus = 0;
  if (w === '日勤フルタイム・安定重視') {
    if (work.dayOnly) { fit = '合う'; bonus = 3; } else if (work.night) { fit = '合わない'; bonus = -4; }
  } else if (w === '夜勤・残業でしっかり稼ぐ') {
    if (work.night) { fit = '合う'; bonus = 3; } else if (work.dayOnly) { fit = '合わない'; bonus = -4; }
  } else if (w === '短時間・週2〜4日・扶養内' || w === '期間限定・短期集中') {
    /* フルタイムの製造案件とは合いにくい。ただし断定はできないので軽めに引く */
    fit = '要確認'; bonus = -2;
  }
  /* 満たせた決め手を足し、満たせなかった決め手を引く。どちらも珍しさで重みをつける。
     満たせた数だけで数えると、決め手の多い人ほど上に来て、
     その人のいちばんの望みを満たせていなくても1位になってしまう */
  const got = hit.reduce((a, k) => a + factW(k), 0);
  const lost = miss.reduce((a, k) => a + factW(k), 0);
  return { score: got - lost * 0.7 + bonus, hit, miss, fit, got, lost };
}

/* 選んだ人が案件と合っていないときの注意書き。
   画面では「合わない」と色で出しているが、プロンプトに書いていないと、
   AIが「仕事選びの希望にこたえろ」の指示を優先して、ありもしない条件を作ってしまう */
function personaWarn(row, c) {
  if (!row || !c) return '';
  const work = caseWork(c);
  const fit = scorePersona(row, caseFacts(c), work).fit;
  const shift = work.dayOnly ? '日勤のみ' : work.night ? '夜勤や交替を含む' : '';
  const w = pval(row, 'work');
  const age = +pval(row, 'age');
  const L = [];
  if (!ageOK(c, age)) {
    const r = (c.positions || []).filter(p => filled(p.ageMin) || filled(p.ageMax))
      .map(p => (filled(p.ageMin) ? p.ageMin : '') + '〜' + (filled(p.ageMax) ? p.ageMax : '') + '歳')
      .join('、');
    L.push(`- この人の年齢（${age}歳）は、この案件の募集年齢（${r}）から外れています`);
  }
  if (fit === '合わない' && shift) {
    L.push(`- この人の「希望の働き方（${w}）」は、この案件の勤務形態（${shift}）と合いません`);
  } else if (fit === '要確認') {
    L.push(`- この人の「希望の働き方（${w}）」が、この案件で通るかどうかは分かりません`);
  }
  if (!L.length) return '';
  return '\n\n※ この人と案件が合わないところがあります。\n' + L.join('\n') + '\n'
    + '- 合わないところを、合うかのように書かないでください。\n'
    + '  案件データにない条件を足してつじつまを合わせるのは、いちばんやってはいけないことです\n'
    + '- 上の「仕事選びの希望にこたえる一文を置く」より、こちらを優先してください\n'
    + '- 案件データにある事実の中から、この人に届く別の良さを探して書いてください\n'
    + '- それでも届かないと判断したときは、原稿のあとに\n'
    + '  【このペルソナには合いません：理由】と1行だけ書いてください';
}

/* 絞り込みと並び替え。画面にそのまま出せる形で返す */
function personaList(c, f, sortByFit) {
  if (!PERSONAS) return { rows: [], total: 0, hidden: 0, facts: new Map() };
  /* 「保育園 送り」のように空白で区切って複数指定できる。全部に当てはまる人だけ残す */
  const qs = String(f.q || '').toLowerCase().split(/[\s　]+/).filter(Boolean);
  const facts = c ? caseFacts(c) : new Map();
  const work = c ? caseWork(c) : { dayOnly: false, night: false };
  let rows = PERSONAS.rows.filter(r =>
    (!f.type || pval(r, 'type') === f.type || pval(r, 'sub') === f.type) &&
    (!f.gen || pval(r, 'gen') === f.gen) &&
    (!f.fam || pval(r, 'fam') === f.fam) &&
    (!f.work || pval(r, 'work') === f.work) &&
    (!qs.length || qs.every(w => r[QI].includes(w))));
  const total = rows.length;
  /* 年齢が合わない人は、案件を選んでいるときだけ外す */
  if (c) rows = rows.filter(r => ageOK(c, +pval(r, 'age')));
  /* 案件が増減していたら重みを計算し直す。1人ずつ確かめると560件の数え直しが3万回走る */
  if (!FACT_W || FACT_W.n !== (Object.keys(S.cases).length || 1)) factWeights();
  const scored = rows.map(r => ({ row: r, ...(c ? scorePersona(r, facts, work) : { score: 0, hit: [], miss: [], fit: '' }) }));
  if (c && sortByFit) scored.sort((a, b) => b.score - a.score || String(pval(a.row, 'id')).localeCompare(String(pval(b.row, 'id'))));
  return { rows: scored, total, hidden: total - rows.length, facts };
}

const personaById = id => (PERSONAS ? PERSONAS.rows.find(r => pval(r, 'id') === id) : null);

/* プロンプトに入れる「誰に向けて書くか」。
   いちばん効くのは「応募前の不安」と「応募の決め手」なので、そこは指示の形で書く */
function personaPrompt(row, note, c) {
  if (!row) {
    return '特定の層にしぼらない' + (note ? '\n' + note : '') + '\n'
      + '読む人が検索しているときの気持ち、迷う理由、決め手になるものを想像して書いてください。';
  }
  const g = k => pval(row, k) || '';
  const line = (label, v) => (v ? '- ' + label + '：' + v : '');
  const body = [
    line('いまの状況', [g('job'), g('stat')].filter(Boolean).join('／')),
    line('家族', [g('fam'), g('home')].filter(Boolean).join('／')),
    line('子ども', g('child') === 'なし' ? '' : g('child')),
    line('国籍', g('nat') === '日本' ? '' : g('nat')),
    line('趣味', g('hobby')),
    line('希望の働き方', g('work')),
    line('応募を考えたきっかけ', g('trig')),
    line('仕事選びの希望', g('hope')),
    line('応募前の不安', g('fear')),
    line('応募の決め手', g('win')),
    line('重視すること', (g('pts') || []).join('、')),
  ].filter(Boolean).join('\n');
  return g('id') + ' ' + g('name') + '（' + g('age') + '歳・' + g('sex') + '・' + g('gen') + '）\n'
    + body + (note ? '\n- 補足：' + note : '') + '\n\n'
    + 'この人ひとりに向けて書いてください。たくさんの人に当てはまる書き方にしないこと。\n'
    + '- 「応募前の不安」は、原稿の中で先回りして消すこと。不安をあおる書き方はしない\n'
    + '- 「応募の決め手」にあたることが案件データにあるなら、必ず原稿に入れること\n'
    + '- 「仕事選びの希望」に直接こたえる一文を、求人内容のはじめのほうに置くこと'
    + personaWarn(row, c);
}

/* ===== 画面 ===== */

const PERSONA_SHOW = 12;   /* 一度に出す候補の数 */

/* 選んだ人の中身。これを見て「この人で書く」と決められるだけの情報を出す */
function personaDetail(row, L) {
  const g = k => pval(row, k) || '';
  const pts = g('pts') || [];
  const hit = pts.filter(x => L.facts.has(x));
  const miss = pts.filter(x => !L.facts.has(x));
  const li = (label, v) => (v ? `<div><b>${esc(label)}</b>　${esc(v)}</div>` : '');
  return `<div style="border:2px solid var(--accent);border-radius:10px;padding:14px 16px;margin-bottom:14px;background:var(--accent-soft)">
    <div class="row" style="margin-bottom:8px"><b style="font-size:16px">${esc(g('id'))}　${esc(g('name'))}</b>
      <span class="spacer"></span><button class="btn sm ghost" data-act="awpclear">選び直す</button></div>
    <div style="font-size:14px;line-height:1.9">
      ${li('', [g('age') + '歳', g('sex'), g('fam'), g('child') === 'なし' ? '' : '末子' + g('child'), g('nat') === '日本' ? '' : g('nat')].filter(Boolean).join('／'))}
      ${li('いま', [g('job'), g('home')].filter(Boolean).join('／'))}
      ${li('希望', g('hope'))}
      ${li('不安', g('fear'))}
      ${li('決め手', g('win'))}
      ${hit.length ? `<div><b>この案件で満たせる</b>　${hit.map(x => esc(x + '（' + L.facts.get(x) + '）')).join('、')}</div>` : ''}
      ${miss.length ? `<div style="color:var(--warn)"><b>満たせない</b>　${miss.map(esc).join('、')}　※案件データに無いだけの場合もあります</div>` : ''}
    </div>
  </div>`;
}

/* 2番のパネルの中身。選択中の人・絞り込み・候補の一覧 */
/* 判定できない事実と、それを埋める現場情報シートの欄。
   「人が足りない」のではなく「書いていないから選べない」ことを画面で言うため */
const FACT_SRC = {
  '勤務時間・残業少なめ': ['残業', c => (c.positions || []).some(p => filled(p.overtimeH))],
  '休みの取りやすさ': ['年間休日', c => filled((c.hearing || {}).annualHolidays)],
  '職場の雰囲気・人間関係': ['人間関係', c => filled((c.kengaku || {}).q23)],
  '長期安定・正社員登用': ['転籍実績', c => filled((c.kengaku || {}).q36)],
  '軽作業・体への負担': ['作業姿勢', c => (c.positions || []).some(p => filled(p.posture))],
  '未経験・ブランク歓迎': ['資格・経験', c => (c.positions || []).some(p => filled(p.qualification))],
};

/* その決め手を持っている人が何人いるか。3万件を毎回数えないように1度だけ */
let PTS_N = null;
function ptsCount() {
  if (PTS_N || !PERSONAS) return PTS_N || {};
  const n = {};
  PERSONAS.rows.forEach(r => (pval(r, 'pts') || []).forEach(k => { n[k] = (n[k] || 0) + 1; }));
  PTS_N = n;
  return n;
}

/* この案件は誰に向いているのかを、人を選ぶ前に出す。
   「どのペルソナを選べばいいか分からない」の多くは、
   案件側に判定材料が無いことが原因なので、何が足りないかも一緒に出す */
function audiencePanel(c) {
  if (!c || !PERSONAS) return '';
  const facts = caseFacts(c);
  const N = ptsCount(), tot = PERSONAS.rows.length;
  const pc = k => N[k] || 0;
  const pct = v => Math.round(v / tot * 100);
  /* 強み：この案件にあって、人が決め手にしているもの。多くの人が欲しがる順 */
  const strong = [...facts.entries()].filter(([k]) => pc(k) > 0)
    .sort((a, b) => pc(b[0]) - pc(a[0]));
  /* 判定できないもの：事実が無く、もとになる欄も空のもの */
  const blind = Object.entries(FACT_SRC).filter(([k, [, has]]) => !facts.has(k) && !has(c))
    .sort((a, b) => pc(b[0]) - pc(a[0]));
  const reach = strong.length ? Math.max(...strong.map(([k]) => pc(k))) : 0;
  const li = (k, why) => `<li><b>${esc(k)}</b>${why ? `<span class="muted">（${esc(why)}）</span>` : ''}
    <span class="num">${pc(k).toLocaleString()}人・${pct(pc(k))}%</span></li>`;
  return `<div class="aud">
    <h4>この案件が向いている人</h4>
    ${strong.length ? `<div class="audcol"><div class="audhd">案件にある強み</div>
      <ul>${strong.map(([k, why]) => li(k, why)).join('')}</ul>
      <p class="small muted">いちばん多い強みを決め手にしている人が ${reach.toLocaleString()}人います。下の絞り込みの目安にしてください</p></div>`
      : '<p class="small">この案件から読み取れる強みがありません。時給・休日・作業内容を入れると出ます</p>'}
    ${blind.length ? `<div class="audcol warn"><div class="audhd">書いていないので判定できないもの</div>
      <ul>${blind.map(([k, [field]]) => `<li><b>${esc(k)}</b><span class="muted">（現場情報シートの「${esc(field)}」が空）</span>
        <span class="num">${pc(k).toLocaleString()}人・${pct(pc(k))}%</span></li>`).join('')}</ul>
      <p class="small muted">ここを書くと、この人たちに当てられるようになります</p></div>` : ''}
  </div>`;
}

function personaPanel(c, A) {
  if (!PERSONAS) {
    return personaErr
      ? `<div class="banner warn">ペルソナ一覧を読み込めませんでした（${esc(personaErr)}）。選ばなくても原稿は作れます。
           <span class="spacer"></span><button class="btn sm" data-act="awpretry">もう一度読み込む</button></div>`
      : '<p class="small muted">ペルソナ一覧を読み込んでいます…（1万件あるので少し待ちます）</p>';
  }
  const aud = audiencePanel(c);
  const f = A.pf || (A.pf = { type: '', gen: '', fam: '', work: '', q: '' });
  const byFit = !!c && A.psort !== 'id';
  const L = personaList(c, f, byFit);
  const cur = A.pid ? personaById(A.pid) : null;
  const O = PERSONAS.opts;
  const sel = (key, label, opts) => `<div class="f"><label for="aw-pf-${key}">${esc(label)}</label>
    <select class="inp" id="aw-pf-${key}"><option value="">すべて</option>${opts.map(o =>
      `<option value="${esc(o)}"${f[key] === o ? ' selected' : ''}>${esc(o)}</option>`).join('')}</select></div>`;

  const show = A.pshow || PERSONA_SHOW;
  const cards = L.rows.slice(0, show).map(x => {
    const r = x.row, id = pval(r, 'id');
    const why = [x.hit.length ? '合う：' + x.hit.join('・') : '', x.fit ? '働き方：' + x.fit : ''].filter(Boolean).join('　');
    return `<label class="aim${A.pid === id ? ' on' : ''}"><input type="radio" name="aw-pid" value="${esc(id)}"${A.pid === id ? ' checked' : ''}>
      <b>${esc(pval(r, 'name'))}</b>
      <span>${esc([pval(r, 'age') + '歳', pval(r, 'sex'), pval(r, 'fam'), pval(r, 'type')].join('／'))}</span>
      ${why ? `<span style="color:var(--ink-2)">${esc(why)}</span>` : ''}</label>`;
  }).join('');

  return `${aud}${cur ? personaDetail(cur, L) : ''}
    <div class="fg">
      ${sel('type', 'ペルソナタイプ', O.type)}
      ${sel('gen', '年代', O.gen)}
      ${sel('fam', '家族区分', O.fam)}
      ${sel('work', '希望の働き方', O.work)}
    </div>
    <div class="f" style="margin:8px 0 12px"><label for="aw-pf-q">言葉で探す</label>
      <input class="inp" id="aw-pf-q" data-pq value="${esc(f.q || '')}" placeholder="例：送迎　保育園　寮　ブランク">
      <small>人物像名・仕事選びの希望・不安・決め手・いまの職種から探します</small></div>
    <div class="row" style="margin-bottom:10px">
      <span class="small muted">候補 ${L.rows.length.toLocaleString()}人${L.hidden ? `（年齢が条件に合わない${L.hidden}人を除いた）` : ''}</span>
      <span class="spacer"></span>
      ${c ? `<button class="btn sm${byFit ? ' primary' : ''}" data-act="awpsort" data-v="fit">この案件に合う順</button>
        <button class="btn sm${byFit ? '' : ' primary'}" data-act="awpsort" data-v="id">番号順</button>` : '<span class="small muted">案件を選ぶと、合う順に並びます</span>'}
    </div>
    ${L.rows.length ? `<div class="aims">${cards}</div>` : '<p class="small muted">条件に合う人がいません。絞り込みをゆるめてください。</p>'}
    ${L.rows.length > show ? `<button class="btn sm ghost" style="margin-top:10px" data-act="awpmore">あと${Math.min(24, L.rows.length - show)}人を見る（残り${(L.rows.length - show).toLocaleString()}人）</button>` : ''}`;
}
