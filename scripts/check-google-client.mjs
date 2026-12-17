#!/usr/bin/env node
/**
 * Google の iOS 用クライアント ID と、URL scheme が合っているかを調べる（1.0.0 の U5。コードの確認 R-01(2)・NFR1.2）。
 * クライアント ID と URL scheme が合わないビルドは、Google のサインインで落ちる。`check-ios-config.mjs` は、
 * `app.json` の `iosUrlScheme` と `Info.plist` の 2 か所が同じかだけを見るので、環境ファイルの
 * `EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID` だけを新しくして、その 2 か所を直し忘れた形は見つけられない。この道具が、その 3 か所目を見る。
 *
 * 見る物：環境変数 `EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID`（`scripts/ios-build.sh` が `.env.prod.local` を読んだあとの値。**このスクリプトは `.env*` のファイルを開かない**）から作った URL scheme
 *   （`com.googleusercontent.apps.<クライアント ID の「.apps.googleusercontent.com」の前の部分>`）が、`app.json` の Google の部品の `iosUrlScheme` と同じ。
 * 止まる形（終わりの番号 1）：環境変数が空・ない／形が違う（`<英数字・-・_>.apps.googleusercontent.com` でない）／`app.json` に `iosUrlScheme` がない・文字でない／2 つが違う。
 * **値（クライアント ID・URL scheme）は、画面に出さない**。「空」「形が違う」「違う」とだけ書く。
 * 使い方：node scripts/check-google-client.mjs [調べる場所（アプリのフォルダ。既定は、この 1 つ上）]
 * 終わりの番号：0 = 合っている、1 = 合わない・読めない、2 = 使い方の誤り
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const GOOGLE_PLUGIN = '@react-native-google-signin/google-signin';
const SCHEME_PREFIX = 'com.googleusercontent.apps.';
const ID_SHAPE = /^([A-Za-z0-9_-]+)\.apps\.googleusercontent\.com$/;

if (process.argv.length > 3) {
  console.error('使い方：node scripts/check-google-client.mjs [調べる場所（アプリのフォルダ）]');
  process.exit(2);
}
const here = path.dirname(fileURLToPath(import.meta.url));
const dir = path.resolve(process.argv[2] ?? path.join(here, '..'));

function fail(message) {
  console.error(`Google のクライアント ID：${message}（値は出さない）`);
  process.exit(1);
}

let expo;
try {
  const parsed = JSON.parse(fs.readFileSync(path.join(dir, 'app.json'), 'utf8'));
  expo = parsed !== null && typeof parsed === 'object' && 'expo' in parsed ? parsed.expo : parsed;
  if (expo === null || typeof expo !== 'object' || Array.isArray(expo)) throw new Error('expo の項目が、オブジェクトでない');
} catch (error) {
  console.error(`app.json を読めない：${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
}

let appScheme;
for (const entry of Array.isArray(expo.plugins) ? expo.plugins : []) {
  if (Array.isArray(entry) && entry[0] === GOOGLE_PLUGIN && entry[1] !== null && typeof entry[1] === 'object') appScheme = entry[1].iosUrlScheme;
}
if (typeof appScheme !== 'string' || appScheme.length === 0) fail('app.json の Google の部品に、iosUrlScheme が文字で書かれていない');

const clientId = process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID ?? '';
if (clientId === '') fail('環境変数 EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID が空（または、ない）');
const match = ID_SHAPE.exec(clientId);
if (match === null) fail('環境変数 EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID の形が違う（Google の iOS 用クライアント ID の形でない）');

if (`${SCHEME_PREFIX}${match[1]}` !== appScheme) {
  fail('環境変数 EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID から作った URL scheme が、app.json の iosUrlScheme と違う（3 か所を、同じ新しいクライアントの値にそろえる）');
}
console.log('Google のクライアント ID：app.json の iosUrlScheme と合っている（値は出さない）');
