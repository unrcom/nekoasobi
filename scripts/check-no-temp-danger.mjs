#!/usr/bin/env node
/**
 * 確かめ画面の「危ない部品」が、配るビルドに入っていないかを調べる（1.0.0 の U1。FR4.1・BR3.1・NFR1.1・NFR5.1）。
 * 危ない部品＝設定のキーを消す・記録のキーに書く・ログインの暗号の鍵を消す操作と、つないでいる試しのプロジェクト名の表示（`src/dev/TempCheckDanger.tsx` に分けた）。
 * `scripts/ios-build.sh` が、配る物（`archive`・`--probe` なしの `device`）を作る手順の中で、必ず呼ぶ（呼ばれない検査は防げない）。2 段で調べる：
 *
 *   ① ソースの検査（ビルドの前）：  node scripts/check-no-temp-danger.mjs [--source] [調べる場所（既定は、このスクリプトの 1 つ上）]
 *      `app/temp-check.tsx`（配るビルドにも残る、読み取りだけの側）に、書き込み・削除の呼び出し（`setItem`・`removeItem`・`multiRemove`・`keyStore.delete`・`ensureMarkKey`・`saveSettings`）と、
 *      `padded.`・`u6check.`・`projectRef` がないこと。分けた部品（`src/dev/`）は、型の import か、`__DEV__` と診断の印の条件の中の `require` でしか読まないこと。
 *      見るファイルがなければ、通さずに止まる（終わりの番号 1。検査できていない）。引数なしは、これだけ（成果物がなくても走れる。U4 の pre-push も、これを呼ぶ）。
 *   ② 成果物の検査（ビルドのあと）： node scripts/check-no-temp-danger.mjs --artifact <main.jsbundle のパス> [--expect absent|present]
 *      できあがった JS のバンドルに、分けた部品にだけある「目印」の文字列（下の MARKERS。ASCII だけ・実行時に組み立てない）が、1 つもないこと（`--expect absent`。既定）。
 *      `--expect present` は逆：診断ありの成果物で、目印が **1 つ 1 つ全部** 見つかること（目印が効くことの確かめ。配る手順では使わない）。
 *      パスがない・読めない・空のときは、通さずに止まる（終わりの番号 1）。`--artifact` なしで ② を求める（`--expect` だけ）のは、使い方の誤り（終わりの番号 2）。
 *
 * 終わりの番号：0＝通った／1＝破れた・検査できない／2＝使い方の誤り。
 * 出力は、目印や呼び出しの「名前」と、行の番号だけ（値は出さない。成果物の中身・ソースの行の中身も出さない）。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * 成果物の検査（②）が探す目印。英数字・`-`・`/` だけの、固定の文字列。`src/dev/TempCheckDanger.tsx` の `testID` に、同じ文字列がある（試験が食い違いを見張る）。
 * どの目印も、ほかの目印の一部にならない（成果物の中の文字は、区切りなしに並ぶことがあるため）。
 */
const MARKERS = ['tc-danger/settings-write', 'tc-danger/d0-keys', 'tc-danger/d09-marks', 'tc-danger/key-delete', 'tc-danger/project-ref'];

/** ①：読み取りだけの側のファイル（`apps` のアプリの直下からの道） */
const SOURCE_FILE = path.join('app', 'temp-check.tsx');

/** ①：あってはいけない呼び出し・文字。名前は、そのまま出力に出す */
const FORBIDDEN = [
  { name: 'setItem', pattern: /\bsetItem\b/ },
  { name: 'removeItem', pattern: /\bremoveItem\b/ },
  { name: 'multiRemove', pattern: /\bmultiRemove\b/ },
  { name: 'keyStore.delete', pattern: /\bkeyStore\s*\.\s*delete\b/ },
  { name: 'ensureMarkKey', pattern: /\bensureMarkKey\b/ },
  { name: 'saveSettings', pattern: /\bsaveSettings\b/ },
  // 同じ種類の、ほかの書き込み・削除の呼び出し（あとから、残る側に直接書かれても、通さないため）
  { name: 'AsyncStorage.clear', pattern: /\bAsyncStorage\s*\.\s*clear\b/ },
  { name: 'multiSet', pattern: /\bmultiSet\b/ },
  { name: 'multiMerge', pattern: /\bmultiMerge\b/ },
  { name: 'mergeItem', pattern: /\bmergeItem\b/ },
  { name: 'keyStore.set', pattern: /\bkeyStore\s*\.\s*set\b/ },
  { name: 'setItemAsync', pattern: /\bsetItemAsync\b/ },
  { name: 'deleteItemAsync', pattern: /\bdeleteItemAsync\b/ },
  { name: 'padded.', pattern: /\bpadded\s*\./ },
  { name: 'u6check.', pattern: /u6check\./ },
  { name: 'projectRef', pattern: /\bprojectRef\b/ },
];

/** ①：分けた部品を読み込む、ただ 1 つの許された形（`__DEV__` と診断の印の条件の中の `require`） */
const GUARDED_REQUIRE = /__DEV__\s*\|\|\s*process\.env\.EXPO_PUBLIC_ORIENTATION_PROBE\s*===\s*'1'\s*\?\s*require\(\s*'[^']*src\/dev\/[^']*'\s*\)/;

const USAGE = [
  '使い方：',
  '  node scripts/check-no-temp-danger.mjs [--source] [調べる場所]                       ① ソースの検査',
  '  node scripts/check-no-temp-danger.mjs --artifact <main.jsbundle> [--expect absent|present]   ② 成果物の検査',
].join('\n');

function usageError(message) {
  console.error(message);
  console.error(USAGE);
  process.exit(2);
}

function parseArgs(argv) {
  const args = { source: false, artifact: undefined, expect: undefined, root: undefined };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--source') args.source = true;
    else if (arg === '--artifact') {
      const value = argv[i + 1];
      if (value === undefined || value.startsWith('--')) usageError('--artifact には、バンドルのパスを続ける');
      args.artifact = value;
      i += 1;
    } else if (arg === '--expect') {
      const value = argv[i + 1];
      if (value !== 'absent' && value !== 'present') usageError('--expect には、absent か present を続ける');
      args.expect = value;
      i += 1;
    } else if (arg.startsWith('--')) usageError(`知らない引数：${arg}`);
    else if (args.root === undefined) args.root = arg;
    else usageError(`引数が多い：${arg}`);
  }
  if (args.artifact !== undefined && (args.source || args.root !== undefined)) usageError('--artifact（②）と、ソースの検査（①）は、同時に頼めない');
  if (args.artifact === undefined && args.expect !== undefined) usageError('--expect は、--artifact（成果物の検査）と一緒に使う。成果物なしで ② は走らせられない');
  return args;
}

/** ① ソースの検査 */
function checkSource(rootArg) {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const root = path.resolve(rootArg ?? path.join(here, '..'));
  const file = path.join(root, SOURCE_FILE);
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch {
    console.error(`確かめ画面のソースを読めない（${SOURCE_FILE}）。検査できないので、通さない。配る物は作らない。`);
    process.exit(1);
  }
  const problems = [];
  const lineOf = (index) => text.slice(0, index).split('\n').length;
  // 危ない呼び出し・文字：コメントの中も数える（見落とさない側）。行の番号だけ出す
  text.split('\n').forEach((line, index) => {
    for (const { name, pattern } of FORBIDDEN) {
      if (pattern.test(line)) problems.push(`${SOURCE_FILE}:${index + 1} ${name}`);
    }
  });
  // 分けた部品（src/dev/）の名前が出てよい所：コメント・型の import・条件つきの require の中だけ（式が複数行に整形されても、見落とさない）
  const guarded = [...text.matchAll(new RegExp(GUARDED_REQUIRE.source, 'gs'))];
  const spans = [
    ...guarded.map((m) => [m.index, m.index + m[0].length]),
    ...[...text.matchAll(/\/\*[\s\S]*?\*\//g)].map((m) => [m.index, m.index + m[0].length]),
    ...[...text.matchAll(/^[ \t]*\/\/.*$/gm)].map((m) => [m.index, m.index + m[0].length]),
    ...[...text.matchAll(/^import\s+type\b[^;]*;/gm)].map((m) => [m.index, m.index + m[0].length]),
  ];
  for (const m of text.matchAll(/src\/dev\//g)) {
    if (!spans.some(([from, to]) => m.index >= from && m.index < to)) problems.push(`${SOURCE_FILE}:${lineOf(m.index)} 分けた部品を、条件なしで読み込んでいる`);
  }
  // 条件つきの require は、ちょうど 1 つ（なければ、分けた部品が画面に出ない。2 つ以上は、許していない形）
  if (guarded.length !== 1) problems.push(`${SOURCE_FILE} 条件つきの読み込みが ${guarded.length} 個（1 個だけが決まり）`);
  if (problems.length > 0) {
    console.error('確かめ画面の、配るビルドに残る側に、危ない呼び出し・文字がある（書き込み・削除・u6check・プロジェクト名は、src/dev/ に分ける）：');
    for (const problem of problems) console.error(`  ${problem}`);
    console.error('配る物は作らない。');
    process.exit(1);
  }
  console.log('確かめ画面（ソース）：危ない呼び出しなし（書き込み・削除・u6check・プロジェクト名は、分けた部品の側だけ）');
}

/** バッファの中に、文字列が何回あるか（ASCII のそのままと、UTF-16 の並びの、どちらも数える。Hermes は、ASCII だけの文字を 1 文字 1 バイトで持つ） */
function countIn(buffer, text) {
  let total = 0;
  for (const encoding of ['latin1', 'utf16le']) {
    const needle = Buffer.from(text, encoding);
    let from = 0;
    for (;;) {
      const at = buffer.indexOf(needle, from);
      if (at < 0) break;
      total += 1;
      from = at + needle.length;
    }
  }
  return total;
}

/** ② 成果物の検査 */
function checkArtifact(artifact, expect) {
  let buffer;
  try {
    buffer = fs.readFileSync(artifact);
  } catch {
    console.error('成果物（バンドル）を読めない。検査できないので、通さない。');
    process.exit(1);
  }
  if (buffer.length === 0) {
    console.error('成果物（バンドル）が空。検査できないので、通さない。');
    process.exit(1);
  }
  const counts = MARKERS.map((marker) => ({ marker, count: countIn(buffer, marker) }));
  if (expect === 'present') {
    const missing = counts.filter((c) => c.count === 0);
    if (missing.length > 0) {
      console.error('診断ありの成果物なのに、見つからない目印がある（その目印は、効かない）：');
      for (const { marker } of missing) console.error(`  ${marker}`);
      process.exit(1);
    }
    console.log(`目印：全部（${MARKERS.length} 個）が、1 つずつ見つかった（診断ありの成果物。目印が効いている）`);
    return;
  }
  const found = counts.filter((c) => c.count > 0);
  if (found.length > 0) {
    console.error('成果物に、危ない部品の目印が残っている（配れない）：');
    for (const { marker, count } of found) console.error(`  ${marker}（${count} 件）`);
    process.exit(1);
  }
  console.log(`目印：なし（${MARKERS.length} 個とも 0 件）`);
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.artifact !== undefined) checkArtifact(args.artifact, args.expect ?? 'absent');
  else checkSource(args.root);
}

main();
