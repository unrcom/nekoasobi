#!/usr/bin/env node
/**
 * 対応表の「抜け」を数える（FR10.7。BR4.1〜BR4.6。Build and Test が、本物の表に対して走らせる）。
 * 使い方：--ids <番号の JSON の道> --table <対応表（Markdown）の道>。この 2 つのファイルだけを読む。
 *
 * 読む表：`| ID | 確かめの種類 | 結果 | 根拠 | Unit |` の見出しの表。見出しの下の行が、1 行 = 1 つの番号。
 *   表は 1 つだけ（2 つ以上あると、終わりの番号 2）。3 つのバッククォートで囲んだ所（見本の表）は、読まない。
 *   確かめの種類：試験・本物の確かめ・人が見る・運用の手順（`;` か `・` で複数）
 *   結果：通った・通らなかった・未確認・受け入れた外れ
 *   『通った』『未確認』『受け入れた外れ』は、根拠（理由）が空ではいけない。Unit の列も空ではいけない。
 * 抜け（gap_count）= 足りない + 空 + 言葉の外 + 余り + 重なり + 親の食い違い。
 *   親の番号（JSON の `of`）の結果は、小項目のいちばん悪い結果と同じ（通らなかった ＞ 未確認 ＞ 受け入れた外れ ＞ 通った）。
 *   『未確認』は抜けに数えない。ただし、結果の内訳（件数）を毎回出す。
 * 出力は、番号と件数だけ。表の根拠の文・理由の文は、写さない。番号の形（FR か NFR と数字・ピリオド）でない物は、件数だけ出す。
 * 終わりの番号：0 = 抜けが 0／1 = 抜けがある／2 = 入力が読めない・JSON が壊れている・表の行が 1 つもない（『抜け 0』と間違えない）。
 * 注意：『抜け 0』は、番号がそろい欄が埋まっていることまで。結果の中身が事実と合うかは、この検査では見ていない（BR4.6）。
 */
import fs from 'node:fs';

const KINDS = ['試験', '本物の確かめ', '人が見る', '運用の手順'];
const RESULTS = ['通った', '通らなかった', '未確認', '受け入れた外れ'];
/** 悪い順（数が大きいほど悪い）。 */
const RANK = { 通った: 0, 受け入れた外れ: 1, 未確認: 2, 通らなかった: 3 };
/** 根拠（理由）が要る結果。 */
const NEEDS_EVIDENCE = new Set(['通った', '未確認', '受け入れた外れ']);
const ID_FORM = /^(FR|NFR)\d+(\.\d+)*$/;
const HEADER = ['ID', '確かめの種類', '結果', '根拠', 'Unit'];

/** 入力が読めないときの終わり方。理由は固定の文だけ（読んだ中身・JSON の誤りの文は出さない）。 */
function unreadable(reason) {
  console.error(`入力を読めない：${reason}。抜けの数は出せない（終わりの番号 2）。`);
  process.exit(2);
}

function argValue(name) {
  const index = process.argv.indexOf(name);
  const value = index >= 0 ? process.argv[index + 1] : undefined;
  return value !== undefined && !value.startsWith('--') ? value : undefined;
}

const idsPath = argValue('--ids');
const tablePath = argValue('--table');
if (idsPath === undefined || tablePath === undefined) unreadable('--ids と --table の両方が要る');

// ---- 番号の JSON ----
let idItems;
try {
  const parsed = JSON.parse(fs.readFileSync(idsPath, 'utf8'));
  idItems = parsed !== null && typeof parsed === 'object' ? parsed.ids : undefined;
} catch {
  unreadable('--ids のファイルが読めない、または JSON が壊れている');
}
if (!Array.isArray(idItems) || idItems.length === 0) unreadable('--ids に番号の一覧（ids）がない');
const parentOf = new Map();
for (const item of idItems) {
  if (item === null || typeof item !== 'object' || typeof item.id !== 'string') unreadable('--ids の番号の形が違う');
  parentOf.set(item.id, typeof item.of === 'string' ? item.of : undefined);
}

// ---- 対応表 ----
let text;
try {
  text = fs.readFileSync(tablePath, 'utf8');
} catch {
  unreadable('--table のファイルが読めない');
}

/** `| a | b |` の 1 行を、前後の `|` を外して、欄に分ける。表の行でなければ null。 */
function cellsOf(line) {
  const trimmed = line.trim();
  if (!trimmed.startsWith('|')) return null;
  const body = trimmed.replace(/^\|/, '').replace(/\|$/, '');
  return body.split('|').map((cell) => cell.trim());
}
const isSeparator = (cells) => cells.every((cell) => /^:?-{3,}:?$/.test(cell));
const isHeader = (cells) => HEADER.every((name, i) => cells[i] === name);

const rows = [];
let inTable = false;
let inFence = false;
let tableCount = 0;
for (const line of text.split('\n')) {
  // 3 つのバッククォートで囲んだ所（作り方の見本の表など）は、読まない
  if (/^\s*```/.test(line)) {
    inFence = !inFence;
    inTable = false;
    continue;
  }
  if (inFence) continue;
  const cells = cellsOf(line);
  if (cells === null) {
    inTable = false;
    continue;
  }
  if (isHeader(cells)) {
    inTable = true;
    tableCount += 1;
    continue;
  }
  if (!inTable || isSeparator(cells)) continue;
  const padded = cells.length >= 5;
  rows.push({
    id: cells[0],
    kinds: (cells[1] ?? '').split(/[;；・]/).map((k) => k.trim()).filter((k) => k !== ''),
    result: cells[2] ?? '',
    evidence: padded ? cells.slice(3, -1).join('|').trim() : (cells[3] ?? ''),
    unit: padded ? cells[cells.length - 1] : '',
  });
}
if (tableCount > 1) unreadable('--table に、見出しの表が 2 つ以上ある（表は 1 つだけ。BR4.1）');
if (rows.length === 0) unreadable('--table に、見出し（ID・確かめの種類・結果・根拠・Unit）の表の行が 1 つもない');

// ---- 数える ----
const known = new Set(parentOf.keys());
const byId = new Map();
let unknownCount = 0;
const unknownIds = [];
for (const row of rows) {
  if (!known.has(row.id)) {
    unknownCount += 1;
    if (ID_FORM.test(row.id) && !unknownIds.includes(row.id)) unknownIds.push(row.id);
    continue;
  }
  if (!byId.has(row.id)) byId.set(row.id, []);
  byId.get(row.id).push(row);
}

const missing = [];
const blank = [];
const invalid = [];
const duplicate = [];
const resultOf = new Map();
const resultCounts = Object.fromEntries(RESULTS.map((name) => [name, 0]));
for (const id of known) {
  const mine = byId.get(id);
  if (mine === undefined) {
    missing.push(id);
    continue;
  }
  if (mine.length > 1) duplicate.push(id);
  let isBlank = false;
  let isInvalid = false;
  for (const row of mine) {
    if (row.kinds.length === 0 || row.result === '' || row.unit === '') isBlank = true;
    if (NEEDS_EVIDENCE.has(row.result) && row.evidence === '') isBlank = true;
    if (row.kinds.some((kind) => !KINDS.includes(kind))) isInvalid = true;
    if (row.result !== '' && !RESULTS.includes(row.result)) isInvalid = true;
  }
  if (isBlank) blank.push(id);
  else if (isInvalid) invalid.push(id);
  const first = mine[0].result;
  if (RESULTS.includes(first)) {
    resultOf.set(id, first);
    resultCounts[first] += 1;
  }
}

// 親の結果 = 小項目のいちばん悪い結果（BR4.4）。小項目がない親は、自分の結果を持つ。
const children = new Map();
for (const [id, parent] of parentOf) {
  if (parent === undefined) continue;
  if (!children.has(parent)) children.set(parent, []);
  children.get(parent).push(id);
}
const parentMismatch = [];
for (const [parent, kids] of children) {
  const own = resultOf.get(parent);
  const kidResults = kids.map((kid) => resultOf.get(kid)).filter((value) => value !== undefined);
  if (own === undefined || kidResults.length === 0) continue;
  const worst = kidResults.reduce((a, b) => (RANK[b] > RANK[a] ? b : a));
  if (own !== worst) parentMismatch.push(parent);
}

const gapCount = missing.length + blank.length + invalid.length + unknownCount + duplicate.length + parentMismatch.length;

// ---- 出す（番号と件数だけ） ----
/** 番号の形の物だけ出す。形でない物は件数だけ。 */
function showIds(list) {
  const shown = list.filter((id) => ID_FORM.test(id));
  const hidden = list.length - shown.length;
  return `${shown.join('、')}${hidden > 0 ? `（番号の形でない物 ${hidden} 件）` : ''}`;
}

console.log(
  `番号 ${known.size}／表の行 ${rows.length}／抜け ${gapCount}` +
    `（足りない ${missing.length}・空 ${blank.length}・言葉の外 ${invalid.length}・余り ${unknownCount}・重なり ${duplicate.length}・親の食い違い ${parentMismatch.length}）` +
    `／結果の内訳：${RESULTS.map((name) => `${name} ${resultCounts[name]}`).join('・')}`,
);
for (const [label, list] of [
  ['足りない', missing],
  ['空', blank],
  ['言葉の外', invalid],
  ['重なり', duplicate],
  ['親の食い違い', parentMismatch],
]) {
  if (list.length > 0) console.log(`${label}：${showIds(list)}`);
}
if (unknownCount > 0) {
  const hidden = unknownCount - unknownIds.length;
  console.log(`余り：${unknownIds.join('、')}${hidden > 0 ? `（番号の形でない・重なる物 ${hidden} 件）` : ''}`);
}
console.log(`注意：結果の中身は、この検査では見ていない（番号がそろい、欄が埋まっているところまで）。未確認 ${resultCounts['未確認']} 件。`);
process.exitCode = gapCount === 0 ? 0 : 1;
