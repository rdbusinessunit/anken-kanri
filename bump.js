/* 更新のたびに版番号を付け直す道具。
   使い方（このフォルダで）:  node bump.js
   index.html の APP_VERSION と version.json を今の日時に更新します。
   push の前に実行すると、利用者のブラウザが古いページを表示し続けるのを防げます。 */
const fs = require('fs');
const crypto = require('crypto');
const v = new Date().toLocaleString('sv-SE').replace(/[-: ]/g, '').slice(0, 12);
let html = fs.readFileSync('index.html', 'utf8');
if (!/const APP_VERSION = "\d+"/.test(html)) throw new Error('index.html に APP_VERSION が見つかりません');
html = html.replace(/const APP_VERSION = "\d+"/, `const APP_VERSION = "${v}"`);
fs.writeFileSync('index.html', html);
fs.writeFileSync('version.json', JSON.stringify({ version: v }) + '\n');
console.log('版番号を ' + v + ' にしました');

/* ペルソナ一覧（personas.json）は圧縮しても750KBあるので、版番号ではなく
   中身から作った合い言葉を読み込みの目印にしている。
   合い言葉が中身とずれると、ブラウザが新しいペルソナを取りにいかない。
   手で合わせるのは忘れるので、版番号を上げるついでに必ず付け直す。 */
if (fs.existsSync('personas.json')) {
  const hash = crypto.createHash('sha1').update(fs.readFileSync('personas.json')).digest('hex').slice(0, 12);
  const line = `const PERSONAS_HASH = '${hash}';`;
  const now = fs.existsSync('personas-hash.js') ? fs.readFileSync('personas-hash.js', 'utf8') : '';
  if (!now.includes(line)) {
    fs.writeFileSync('personas-hash.js',
      '/* personas.json の中身から作った合い言葉。bump.js と tools/make-personas.js が書き出す。手で編集しない */\n'
      + line + '\n');
    console.log('ペルソナの合い言葉を ' + hash + ' に付け直しました');
  }
}
