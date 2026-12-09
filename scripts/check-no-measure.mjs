#!/usr/bin/env node
/**
 * 滑らかさの測りの条件（確かめ用）が、この作り方に入っていないかを調べる（U2 の BR4.5・NFR1.6。配る版に測りの条件を入れないための守り）。
 * 測りの条件は、`src/prey/measureCondition.ts` の `MEASURE_CONDITION` に手元で値を入れて作る（ふだんは `= null;`）。
 * この道具は、その宣言の行が `= null;` で終わっていなければ、終了コード 1 で止める。値は出さない（「入っている」と、ファイルの名前だけ書く）。
 * 宣言が見つからない・ファイルが読めないときも、確かめられないので止める。`null` なら、1 行書いて 0 で終わる。
 * `scripts/ios-build.sh` が、配る物（`archive`・`--probe` なしの `device`）を作る前に必ず呼ぶ。測りのビルドは `device --probe` で作る（この検査を通さない）。
 * 使い方：node scripts/check-no-measure.mjs [調べる場所（既定は apps/catcha）]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const FILE = path.join('src', 'prey', 'measureCondition.ts');
const here = path.dirname(fileURLToPath(import.meta.url));
const dir = path.resolve(process.argv[2] ?? path.join(here, '..'));

let text;
try {
  text = fs.readFileSync(path.join(dir, FILE), 'utf8');
} catch {
  console.error(`測りの条件の宣言を確かめられない（${FILE} を読めない）。配る物は作らない。`);
  process.exit(1);
}

// 宣言の 1 行目。コメントの中の同じ文字は、行の頭が `export` でないので拾わない。値の中身は見せない
const declaration = text.match(/^export (?:const|let|var) MEASURE_CONDITION\b[^\n]*/m)?.[0];
if (declaration === undefined) {
  console.error(`測りの条件の宣言（MEASURE_CONDITION）が ${FILE} に見つからない。配る物は作らない。`);
  process.exit(1);
}
if (!/=\s*null;\s*$/.test(declaration)) {
  console.error(`測りの条件が入る作り方になっている（${FILE} の MEASURE_CONDITION が null でない）。`);
  console.error('配る物には、測りの条件を入れない。値を null に戻してから、もう一度作る。測りのビルドは `device --probe` で作る。');
  process.exit(1);
}
console.log('測りの条件：なし（この作り方には、測りの条件は入らない）');
