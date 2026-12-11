#!/usr/bin/env node
/**
 * 診断（確かめ用）が、この作り方に入っていないかを調べる（Build and Test の戻り 1。配る版に診断を入れないための守り）。
 * 診断は、ビルドのときの環境変数 `EXPO_PUBLIC_ORIENTATION_PROBE`（向き）と `EXPO_PUBLIC_SOUND_PROBE`（音。0.4.0 の REDMI の実機）で入る。この道具は、次の 2 か所を見る。
 *   1. いまの環境変数
 *   2. 調べる場所（既定は apps/catcha）の `.env` で始まるファイル（`.env`・`.env.local`・`.env.prod.local` など）
 * 立っていたら、どこで立っているか（環境変数／ファイルの名前だけ。値は出さない）を書いて、終了コード 1 で止める。なければ 0。
 * `scripts/ios-build.sh` が、配る物を作る前に必ず呼ぶ。使い方：node scripts/check-no-probe.mjs [調べる場所]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// 診断は 2 つ：向き（Build and Test の戻り 1）と音（0.4.0 の REDMI の実機）。どちらが立っていても止める
const NAMES = ['EXPO_PUBLIC_ORIENTATION_PROBE', 'EXPO_PUBLIC_SOUND_PROBE'];
const here = path.dirname(fileURLToPath(import.meta.url));
const dir = path.resolve(process.argv[2] ?? path.join(here, '..'));

const where = [];
for (const NAME of NAMES) {
  // 空の文字は、立っていないのと同じ（アプリが診断を出すのは '1' のときだけ）。値の中身は見せないので、「立っている」とだけ判断する
  if ((process.env[NAME] ?? '') !== '') {
    where.push(`環境変数 ${NAME}`);
  }
  // 行をまたがない（`[ \t]`）。空の代入（`NAME=`）の次の行を、値と読まないため
  const assignment = new RegExp(`^[ \\t]*(?:export[ \\t]+)?${NAME}[ \\t]*=[ \\t]*\\S`, 'm');
  for (const name of fs.readdirSync(dir).filter((n) => n.startsWith('.env')).sort()) {
    const file = path.join(dir, name);
    if (!fs.statSync(file).isFile()) continue;
    if (assignment.test(fs.readFileSync(file, 'utf8'))) {
      where.push(`ファイル ${name} の ${NAME}`);
      }
  }
}

if (where.length > 0) {
  console.error(`診断が入る作り方になっている。立っている所：${where.join('・')}`);
  console.error('配る物には、診断を入れない。環境変数は `unset <名前>`、ファイルは、その行を消してから、もう一度作る。');
  process.exit(1);
}
console.log('診断：なし（この作り方には、診断は入らない）');
