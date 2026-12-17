#!/usr/bin/env node
/**
 * アプリの名前が、新しい名前（nekoasobi）のままかを調べる（U8。NFR8.4・`[NR-Q9]`。名前を直したあとも、古い名前に戻らないための守り）。
 * `app.json` の次の 4 つを見る。
 *   1. `expo.name`・`expo.slug`・`expo.scheme` が `nekoasobi`（`name` から iOS のフォルダ・scheme・`.app` の名前が決まる）
 *   2. `expo.ios.bundleIdentifier` が `com.llamune.nekoasobi`（1.0.0 の U5 で、古い bundle id から新しい bundle id に替えた。
 *      古い値に戻っていたら止まる。`ios/` 側のそろいは `scripts/check-ios-config.mjs` が見る）
 * 食い違いがあれば、どの値がどう違うかを書いて、終了コード 1 で止める。読めない `app.json` も、落ちずに理由を書いて 1 で止める。
 * 見る値は名前だけで、秘密の値は読まない・出さない（`.env*` は開かない）。
 * 期待は `release/configCheck.ts` の `EXPO_NAME`・`EXPO_SLUG`・`EXPO_SCHEME`・`EXPECTED_BUNDLE_ID` と同じ値（試験で見張る）。
 * `scripts/ios-build.sh` が、組み立ての前に必ず呼ぶ。使い方：node scripts/check-app-names.mjs [調べる場所（既定は apps/catcha）]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const EXPECTED_NAME = 'nekoasobi';
const EXPECTED_BUNDLE_ID = 'com.llamune.nekoasobi';
const here = path.dirname(fileURLToPath(import.meta.url));
const dir = path.resolve(process.argv[2] ?? path.join(here, '..'));
const file = path.join(dir, 'app.json');

/** 知らせに出す値の形（名前だけの値。長いものは切る） */
function show(value) {
  if (value === undefined) return 'なし';
  const text = typeof value === 'string' ? `「${value}」` : JSON.stringify(value);
  return text.length > 60 ? `${text.slice(0, 60)}…` : text;
}

let expo;
try {
  const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
  expo = parsed !== null && typeof parsed === 'object' && 'expo' in parsed ? parsed.expo : parsed;
  if (expo === null || typeof expo !== 'object' || Array.isArray(expo)) throw new Error('expo の項目が、オブジェクトでない');
} catch (error) {
  console.error(`app.json を読めない（${file}）：${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
}

const ios = expo.ios !== null && typeof expo.ios === 'object' ? expo.ios : {};
const wanted = [
  ['expo.name', expo.name, EXPECTED_NAME],
  ['expo.slug', expo.slug, EXPECTED_NAME],
  ['expo.scheme', expo.scheme, EXPECTED_NAME],
  ['expo.ios.bundleIdentifier', ios.bundleIdentifier, EXPECTED_BUNDLE_ID],
];
const wrong = wanted.filter(([, actual, expected]) => actual !== expected);

if (wrong.length > 0) {
  for (const [key, actual, expected] of wrong) {
    console.error(`名前が食い違っている：${key} は「${expected}」のはずが、${show(actual)}`);
  }
  console.error('app.json の名前を直してから、もう一度作る（古い名前・古い bundle id に戻っていないかを見る）。');
  process.exit(1);
}
console.log(`名前：そろっている（name・slug・scheme は ${EXPECTED_NAME}。bundle id は ${EXPECTED_BUNDLE_ID}）`);
