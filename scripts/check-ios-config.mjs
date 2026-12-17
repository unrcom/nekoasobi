#!/usr/bin/env node
/**
 * `app.json` と `ios/`（git に記録されない 2 つのファイル）が、そろっているかを調べる（1.0.0 の U5。NFR1.4・NFR4.4）。
 * `ios/` は、`app.json` から作られた物を、中で直して使っている（`npx expo prebuild` で作り直さない）。直し忘れると、
 * `app.json` は新しいのに、配るビルドは古い bundle id・古い版で出てしまう。それを、ビルドの前に毎回見つける。
 *
 * 見る物（`app.json` の `expo`・`ios/<name>.xcodeproj/project.pbxproj`・`ios/<name>/Info.plist`。`<name>` は `expo.name`）：
 *   1. `ios.bundleIdentifier` ＝ `project.pbxproj` の `PRODUCT_BUNDLE_IDENTIFIER`（Debug・Release の両方。どちらかがない・違うと止まる）
 *   2. `ios.bundleIdentifier` が、`Info.plist` の URL scheme の中にある（Expo は bundle id を URL scheme に足す）
 *   3. `Info.plist` の URL scheme は、`app.json` から決まる 3 つだけ（`expo.scheme`・bundle id・Google の `iosUrlScheme`）。
 *      それ以外が残っていたら止まる（古い bundle id の URL scheme が残った形を、古い値の文字を持たずに見つけるため）
 *   4. `app.json` の Google の部品の `iosUrlScheme` が、`Info.plist` の URL scheme の 1 つにある（値は、本人が入れる。ここでは、そろいだけを見る）
 *   5. `Info.plist` の `CFBundleVersion` ＝ `ios.buildNumber`
 *   6. `Info.plist` の `CFBundleShortVersionString` ＝ `version`（`$(…)` の形なら、ずれとして止める）
 * `project.pbxproj` の `MARKETING_VERSION`・`CURRENT_PROJECT_VERSION` は、`Info.plist` が決まった文字を持つので使われず、見ない。
 * ずれたら、どのファイルのどの項目が、期待と今の値のどちらか（公開の値だけ。Google の値は伏せる）を書いて、終了コード 1 で止める。
 * `ios/` のファイルがなければ、黙って通さず「ios/ が見つからない」で止める（ビルドは `ios/` がないと作れない）。
 * 読むのは `app.json` と `ios/` の 2 ファイルだけ。`.env*` は開かない。何も作らない・消さない。
 *
 * `scripts/ios-build.sh` が、`check-app-names.mjs` の次に、`device`・`archive` の両方で呼ぶ（診断の有無によらず。`DRY_RUN=1` でも読む）。
 * 開発用の実機のビルド（`expo run:ios`）は `ios-build.sh` を通らないので、先に手で 1 回打つ。
 * 使い方：node scripts/check-ios-config.mjs [調べる場所（アプリのフォルダ。既定は、この 1 つ上）]
 * 終わりの番号：0 = そろっている、1 = ずれ・ファイルがない・読めない、2 = 使い方の誤り
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const GOOGLE_PLUGIN = '@react-native-google-signin/google-signin';
const GOOGLE_SCHEME_PREFIX = 'com.googleusercontent.apps.';

if (process.argv.length > 3) {
  console.error('使い方：node scripts/check-ios-config.mjs [調べる場所（アプリのフォルダ）]');
  process.exit(2);
}
const here = path.dirname(fileURLToPath(import.meta.url));
const dir = path.resolve(process.argv[2] ?? path.join(here, '..'));

/** 知らせに出す値の形（公開の値。長いものは切る。Google の URL scheme は、クライアント ID を含むので伏せる） */
function show(value) {
  if (value === undefined || value === null) return 'なし';
  if (typeof value === 'string' && value.startsWith(GOOGLE_SCHEME_PREFIX)) return 'Google の URL scheme（値は伏せる）';
  const text = typeof value === 'string' ? `「${value}」` : JSON.stringify(value);
  return text.length > 60 ? `${text.slice(0, 60)}…` : text;
}

const problems = [];

// --- app.json ---
const appFile = path.join(dir, 'app.json');
let expo;
try {
  const parsed = JSON.parse(fs.readFileSync(appFile, 'utf8'));
  expo = parsed !== null && typeof parsed === 'object' && 'expo' in parsed ? parsed.expo : parsed;
  if (expo === null || typeof expo !== 'object' || Array.isArray(expo)) throw new Error('expo の項目が、オブジェクトでない');
} catch (error) {
  console.error(`app.json を読めない（${appFile}）：${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
}
const ios = expo.ios !== null && typeof expo.ios === 'object' ? expo.ios : {};
const bundleId = ios.bundleIdentifier;
const buildNumber = ios.buildNumber;
const version = expo.version;
const appName = expo.name;

function googleScheme() {
  const plugins = Array.isArray(expo.plugins) ? expo.plugins : [];
  for (const entry of plugins) {
    if (Array.isArray(entry) && entry[0] === GOOGLE_PLUGIN && entry[1] !== null && typeof entry[1] === 'object') {
      return entry[1].iosUrlScheme;
    }
  }
  return undefined;
}
const gScheme = googleScheme();

for (const [key, value] of [
  ['expo.name', appName],
  ['expo.ios.bundleIdentifier', bundleId],
  ['expo.ios.buildNumber', buildNumber],
  ['expo.version', version],
  [`expo.plugins の ${GOOGLE_PLUGIN} の iosUrlScheme`, gScheme],
]) {
  if (typeof value !== 'string' || value.length === 0) problems.push(`app.json：${key} が、文字で書かれていない（今は ${show(value)}）`);
}
if (problems.length > 0) {
  for (const line of problems) console.error(line);
  console.error(`ios の設定：${problems.length} 件のずれ`);
  process.exit(1);
}

// --- ios/ の 2 ファイル ---
const pbxRel = `ios/${appName}.xcodeproj/project.pbxproj`;
const plistRel = `ios/${appName}/Info.plist`;
function readIos(rel) {
  try {
    return fs.readFileSync(path.join(dir, rel), 'utf8');
  } catch {
    problems.push(`ios/ が見つからない（読めない）：${rel}（ビルドは ios/ がないと作れない。作り直しは、本人が行う）`);
    return undefined;
  }
}
const pbx = readIos(pbxRel);
const plist = readIos(plistRel);

// 1. project.pbxproj：PRODUCT_BUNDLE_IDENTIFIER が Debug・Release の両方にあり、bundle id と同じ
if (pbx !== undefined) {
  const found = { Debug: [], Release: [] };
  for (const match of pbx.matchAll(/PRODUCT_BUNDLE_IDENTIFIER\s*=\s*([^;]*);/g)) {
    const after = pbx.slice(match.index + match[0].length);
    const config = /^\s*name\s*=\s*(Debug|Release)\s*;/m.exec(after)?.[1];
    if (config === undefined) continue;
    found[config].push(match[1].trim().replace(/^"(.*)"$/, '$1'));
  }
  for (const config of ['Debug', 'Release']) {
    if (found[config].length === 0) {
      problems.push(`${pbxRel}：${config} の PRODUCT_BUNDLE_IDENTIFIER が見つからない（期待は ${show(bundleId)}）`);
    }
    for (const actual of found[config]) {
      if (actual !== bundleId) {
        problems.push(`${pbxRel}：${config} の PRODUCT_BUNDLE_IDENTIFIER は ${show(bundleId)}（app.json の bundle id）のはずが、${show(actual)}`);
      }
    }
  }
}

// 2〜6. Info.plist
if (plist !== undefined) {
  const stringOf = (key) => new RegExp(`<key>${key}</key>\\s*<string>([^<]*)</string>`).exec(plist)?.[1];
  const schemes = [];
  for (const arr of plist.matchAll(/<key>CFBundleURLSchemes<\/key>\s*<array>([\s\S]*?)<\/array>/g)) {
    for (const s of arr[1].matchAll(/<string>([^<]*)<\/string>/g)) schemes.push(s[1]);
  }
  if (!schemes.includes(bundleId)) {
    problems.push(`${plistRel}：URL scheme の中に、bundle id ${show(bundleId)} がない（今ある scheme は ${schemes.length} 個）`);
  }
  const allowed = new Set([expo.scheme, bundleId, gScheme].filter((v) => typeof v === 'string'));
  for (const s of schemes) {
    if (!allowed.has(s)) {
      problems.push(`${plistRel}：知らない URL scheme が残っている（${show(s)}）。app.json から決まる scheme・bundle id・Google の iosUrlScheme のどれでもない（古い bundle id の URL scheme が残っていないか）`);
    }
  }
  if (!schemes.includes(gScheme)) {
    problems.push(`${plistRel}：URL scheme の中に、app.json の Google の iosUrlScheme（値は伏せる）がない`);
  }
  for (const [key, label, expected] of [
    ['CFBundleVersion', 'ビルド番号 CFBundleVersion は ios.buildNumber', buildNumber],
    ['CFBundleShortVersionString', '版 CFBundleShortVersionString は version', version],
  ]) {
    const actual = stringOf(key);
    if (actual === undefined) {
      problems.push(`${plistRel}：${key} が見つからない（期待は ${show(expected)}）`);
    } else if (actual.includes('$(')) {
      problems.push(`${plistRel}：${key} が変数の形（${show(actual)}）。決まった文字（${show(expected)}）にする`);
    } else if (actual !== expected) {
      problems.push(`${plistRel}：${label}（${show(expected)}）のはずが、${show(actual)}`);
    }
  }
}

if (problems.length > 0) {
  for (const line of problems) console.error(line);
  console.error(`ios の設定：${problems.length} 件のずれ。ios/ を直してから（app.json と同じ値に）、もう一度作る。`);
  process.exit(1);
}
console.log(`ios の設定：そろっている（bundle id ${bundleId}・版 ${version}・ビルド番号 ${buildNumber}。pbxproj の Debug・Release と Info.plist）`);
