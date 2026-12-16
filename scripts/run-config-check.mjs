#!/usr/bin/env node
/**
 * ④ `configCheck`（版・秘密・名前・Android の設定…）を、単独で走らせる入口（U4。NFR1.3・NFR1.6・NFR4.1）。
 * 今までは、② の Jest の中の `configCheck.test.ts` が本物の `app.json` などを読んでいた。pre-push の本体が、④ を別の確かめとして呼べるように、
 * 同じ検査（`release/configCheck.ts` の `checkAll`）を、この入口から走らせる。
 *
 * 読むファイルは、4 つだけ（本人の決め Q3＝A）：アプリの `app.json`・`package.json`・`.env.example`、サーバーの `supabase/config.toml`。
 *   この 4 つが、秘密の検査（`checkSecrets`）の見る範囲。docs・サーバーのコード・試験のファイル（偽物の見本を含む）は、見ない（範囲を広げる案 B は、本人が選ばなかった）。
 *   `.env`（本物の値）は、開かない。
 * 4 つのうち、ファイルがない物は、静かに通さず、「ファイルがない（道）」と知らせて、終わりの番号 1 で止める。
 * 知らせは、1 行ずつ。見つけた場所・決まり・形の名前だけで、値そのものは書かない（NFR1.4）。
 * 道は、リポジトリのいちばん上から見た形（このスクリプトの置き場所から決める。名前を直した版でも、書き直さない）。
 *
 * `release/configCheck.ts` は、Node 24 の型の取り除き（`.ts` をそのまま読む）で読む。新しい依存・新しい道具は足さない。
 * 使い方：node scripts/run-config-check.mjs [調べる場所（リポジトリのいちばん上。既定は、この場所から見たリポジトリ）]
 * 終わりの番号：0 = ずれなし、1 = ずれ・ファイルがない・読めない、2 = 使い方の誤り
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

// `.ts` を読むときの「型の指定がない」知らせ（毎回出る雑音）だけを消す。ほかの知らせは、そのまま出す。
process.removeAllListeners('warning');
process.on('warning', (warning) => {
  if (warning.code === 'MODULE_TYPELESS_PACKAGE_JSON') return;
  console.error(`${warning.name}: ${warning.message}`);
});

if (process.argv.length > 3) {
  console.error('使い方：node scripts/run-config-check.mjs [調べる場所]');
  process.exit(2);
}
/** このスクリプトは、リポジトリのいちばん上の 3 つ下（<アプリの置き場>/<アプリ>/scripts）にある。 */
const defaultRoot = path.join(here, '..', '..', '..');
const appRel = path.relative(defaultRoot, path.join(here, '..')).split(path.sep).join('/');
const root = path.resolve(process.argv[2] ?? defaultRoot);

/** 見る 4 つのファイル（調べる場所から見た道）。`checkSecrets` に渡す物と同じ 4 つ。 */
const APP_JSON = `${appRel}/app.json`;
const PACKAGE_JSON = `${appRel}/package.json`;
const FILES = [APP_JSON, PACKAGE_JSON, `${appRel}/.env.example`, 'supabase/config.toml'];

let configCheck;
try {
  configCheck = await import(pathToFileURL(path.join(here, '..', 'release', 'configCheck.ts')).href);
} catch (error) {
  console.error(`release/configCheck.ts を読めない（Node 24 の型の取り除きで読む）：${error instanceof Error ? error.message.split('\n')[0] : '理由は不明'}`);
  process.exit(1);
}

const problems = [];
const texts = {};
for (const rel of FILES) {
  try {
    const stat = fs.statSync(path.join(root, rel));
    if (!stat.isFile()) throw new Error('ファイルでない');
    texts[rel] = fs.readFileSync(path.join(root, rel), 'utf8');
  } catch {
    problems.push(`ファイルがない（道）：${rel}`);
  }
}

/** JSON を読む。読めないときは、理由に中身（値）を入れず、場所だけを知らせる。 */
function readJson(rel) {
  if (!(rel in texts)) return undefined;
  try {
    return JSON.parse(texts[rel]);
  } catch {
    problems.push(`JSON として読めない：${rel}`);
    return undefined;
  }
}

const appJson = readJson(APP_JSON);
const packageJson = readJson(PACKAGE_JSON);

if (appJson !== undefined && packageJson !== undefined) {
  const appDir = path.join(root, appRel);
  const issues = configCheck.checkAll({
    appJson,
    packageJson,
    files: texts,
    exists: (p) => fs.existsSync(path.join(appDir, p)),
  });
  for (const issue of issues) problems.push(`[${issue.rule}] ${issue.message}`);
}

if (problems.length > 0) {
  for (const line of problems) console.error(line);
  console.error(`configCheck：${problems.length} 件のずれ`);
  process.exit(1);
}
console.log(`configCheck：ずれなし（${FILES.length} ファイルを見た）`);
