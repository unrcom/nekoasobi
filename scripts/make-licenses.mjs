#!/usr/bin/env node
/**
 * ライセンスの一覧を作る（1.0.0 の U1。FR3.2・BR2.3・NFR1.2）。アプリが起動時に作るのではなく、この手順が作って、リポジトリに置く（`src/data/`）。
 *
 * 使い方（アプリのフォルダで）：
 *   node scripts/make-licenses.mjs            npm の部分を作る → `src/data/licenses.npm.json`
 *   node scripts/make-licenses.mjs --native   ネイティブの部品（Pods）の部分を作る → `src/data/licenses.native.json`（`ios/Podfile.lock` と `ios/Pods` がある Mac で）
 *   --root <場所>  調べる場所（既定は、このスクリプトの 1 つ上＝アプリのフォルダ）
 *   --out <場所>   出す場所（既定は、`<root>/src/data`）。試験が、リポジトリを汚さずに試すための物
 *
 * npm の部分：`package-lock.json`（lockfile v3）の、`dev: true` でない物（`devOptional`・`optional`・`peer` は入れる＝載せすぎの側）を、
 *   **名前と版の組ごとに 1 行**、名前の昇順・同じ名前では版の昇順（自前の版の比べ。依存は足さない）で並べる。
 *   ライセンスの名前は、`package-lock.json` の `license` の欄。足りない物だけ、`node_modules/<名前>/package.json` を読む。
 * ネイティブの部分：`ios/Podfile.lock` の PODS（名前と版。サブスペックは、親の部品にまとめる）。ライセンスの名前は、`ios/Pods/Local Podspecs/<部品>.podspec.json` の
 *   `license`、なければ `ios/Pods/<部品>/LICENSE*` の本文から推定する。取れない物は、「不明」と出さず、`license: null` にして、出力で一覧にして知らせる（人が決める）。
 *   `ios/` がなければ、黙って空にせず、止まる（終わりの番号 1。何も書かない）。
 * 同じ入力なら、同じ出力（作った時刻は書かない・並びは固定）。出力の項目は、名前・版・ライセンス名・どの一覧かだけ。絶対パスと環境の値は入れない（NFR1.2）。
 * 先頭に、入力の内容の要約（sha256）と件数を書く：試験が、今の `package-lock.json` から計算し直して、古い一覧を見つける。
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** 数の部分（`1.2.3`）と、前版の印（`-beta.1`）に分けて比べる。ビルドの印（`+...`）は比べない */
export function compareVersions(a, b) {
  const split = (v) => {
    const [main, ...rest] = String(v).split('+')[0].split('-');
    return { nums: main.split('.'), pre: rest.length > 0 ? rest.join('-').split('.') : undefined };
  };
  const x = split(a);
  const y = split(b);
  const length = Math.max(x.nums.length, y.nums.length);
  for (let i = 0; i < length; i += 1) {
    const p = x.nums[i] ?? '0';
    const q = y.nums[i] ?? '0';
    const bothNumbers = /^\d+$/.test(p) && /^\d+$/.test(q);
    if (bothNumbers) {
      if (Number(p) !== Number(q)) return Number(p) < Number(q) ? -1 : 1;
    } else if (p !== q) {
      return p < q ? -1 : 1;
    }
  }
  // 数が同じとき：前版の印があるほうが前（`1.0.0-beta` < `1.0.0`）
  if (x.pre === undefined && y.pre === undefined) return 0;
  if (x.pre === undefined) return 1;
  if (y.pre === undefined) return -1;
  const count = Math.max(x.pre.length, y.pre.length);
  for (let i = 0; i < count; i += 1) {
    const p = x.pre[i];
    const q = y.pre[i];
    if (p === undefined) return -1; // 短いほうが前
    if (q === undefined) return 1;
    const pn = /^\d+$/.test(p);
    const qn = /^\d+$/.test(q);
    if (pn && qn) {
      if (Number(p) !== Number(q)) return Number(p) < Number(q) ? -1 : 1;
    } else if (pn !== qn) {
      return pn ? -1 : 1; // 数だけの印は、文字の印より前
    } else if (p !== q) {
      return p < q ? -1 : 1;
    }
  }
  return 0;
}

/** 名前の昇順（文字コードの順。環境によらず同じ）、同じ名前では版の昇順 */
export function compareEntries(a, b) {
  if (a.name !== b.name) return a.name < b.name ? -1 : 1;
  return compareVersions(a.version, b.version);
}

/** `license` の欄（文字・`{type}`・古い形の配列）から、ライセンスの名前を取り出す。読めなければ null */
export function normalizeLicense(value) {
  if (typeof value === 'string') {
    const text = value.trim();
    return text === '' || /^unknown$/i.test(text) ? null : text;
  }
  if (Array.isArray(value)) {
    const names = value.map((item) => normalizeLicense(item)).filter((item) => item !== null);
    return names.length > 0 ? names.join(' OR ') : null;
  }
  if (value !== null && typeof value === 'object') return normalizeLicense(value.type);
  return null;
}

/** `package-lock.json` の道（`node_modules/a/node_modules/@b/c`）から、名前を取る */
function nameFromKey(key) {
  const marker = 'node_modules/';
  const at = key.lastIndexOf(marker);
  return at < 0 ? key : key.slice(at + marker.length);
}

function readPackageLicense(root, key) {
  try {
    const raw = JSON.parse(fs.readFileSync(path.join(root, key, 'package.json'), 'utf8'));
    return normalizeLicense(raw.license ?? raw.licenses);
  } catch {
    return null;
  }
}

const sha256 = (data) => crypto.createHash('sha256').update(data).digest('hex');

/** npm の部分を作る。戻り：`{ file, unknown }`（`file` は出す中身、`unknown` はライセンス名が読めなかった「名前@版」の一覧） */
export function buildNpmList(root) {
  const lockPath = path.join(root, 'package-lock.json');
  const lockText = fs.readFileSync(lockPath);
  const lock = JSON.parse(lockText.toString('utf8'));
  const seen = new Map();
  for (const [key, info] of Object.entries(lock.packages ?? {})) {
    if (key === '' || info.link === true || info.dev === true) continue;
    const name = typeof info.name === 'string' ? info.name : nameFromKey(key);
    const version = typeof info.version === 'string' ? info.version : '';
    const id = `${name}@${version}`;
    const license = normalizeLicense(info.license) ?? readPackageLicense(root, key);
    const had = seen.get(id);
    if (had === undefined || (had.license === null && license !== null)) seen.set(id, { name, version, license, list: 'npm' });
  }
  const entries = [...seen.values()].sort(compareEntries);
  return {
    file: { list: 'npm', source: 'package-lock.json', sourceSha256: sha256(lockText), count: entries.length, entries },
    unknown: entries.filter((e) => e.license === null).map((e) => `${e.name}@${e.version}`),
  };
}

/** LICENSE の本文から、ライセンスの名前を推定する（読めなければ null） */
export function licenseNameFromText(text) {
  if (/Apache License[\s\S]{0,40}Version 2\.0/i.test(text)) return 'Apache-2.0';
  if (/Permission is hereby granted, free of charge/i.test(text)) return 'MIT';
  if (/Redistribution and use in source and binary forms/i.test(text)) return /Neither the name|nor the names of/i.test(text) ? 'BSD-3-Clause' : 'BSD-2-Clause';
  if (/Permission to use, copy, modify, and\/or distribute this software/i.test(text)) return 'ISC';
  return null;
}

/** `Podfile.lock` の PODS から、部品の名前と版を取る（サブスペック `A/B` は、親 `A` にまとめる） */
export function parsePods(podfileLock) {
  const lines = podfileLock.split('\n');
  const end = lines.findIndex((line) => /^[A-Z]/.test(line) && line !== 'PODS:');
  const pods = new Map();
  for (const line of lines.slice(1, end < 0 ? lines.length : end)) {
    const m = line.match(/^ {2}- (\S+) \(([^)]+)\)/);
    if (!m) continue;
    const name = m[1].split('/')[0];
    if (!pods.has(name)) pods.set(name, m[2]);
  }
  return pods;
}

function podLicense(podsDir, name) {
  try {
    const spec = JSON.parse(fs.readFileSync(path.join(podsDir, 'Local Podspecs', `${name}.podspec.json`), 'utf8'));
    const fromSpec = normalizeLicense(spec.license);
    if (fromSpec !== null) return fromSpec;
  } catch {
    // Local Podspecs にない部品は、本文から推定する
  }
  try {
    const dir = path.join(podsDir, name);
    const file = fs.readdirSync(dir).find((f) => /^licen[sc]e(\.|$)/i.test(f));
    if (file !== undefined) return licenseNameFromText(fs.readFileSync(path.join(dir, file), 'utf8'));
  } catch {
    // 読めなければ null
  }
  return null;
}

/**
 * 自作の部品（このアプリの `modules/` にあり、ライセンスの表示の義務がない物）。ネイティブの一覧から外す（本人の決め）。
 * 一覧を作り直しても、出ない。名前は、`Podfile.lock` の部品の名前のまま。
 */
export const OWN_NATIVE_PODS = ['LookDetector'];

/** ネイティブの部分を作る。`ios/Podfile.lock` と `ios/Pods` がなければ、投げる（黙って空にしない） */
export function buildNativeList(root) {
  const lockPath = path.join(root, 'ios', 'Podfile.lock');
  const podsDir = path.join(root, 'ios', 'Pods');
  if (!fs.existsSync(lockPath) || !fs.existsSync(podsDir) || !fs.statSync(podsDir).isDirectory()) {
    throw new Error('ios/Podfile.lock と ios/Pods がない。--native は、ios/ がある Mac（npx expo prebuild と pod install のあと）で打つ');
  }
  const lockText = fs.readFileSync(lockPath);
  const pods = parsePods(lockText.toString('utf8'));
  const entries = [...pods.entries()]
    .filter(([name]) => !OWN_NATIVE_PODS.includes(name))
    .map(([name, version]) => ({ name, version, license: podLicense(podsDir, name), list: 'native' }))
    .sort(compareEntries);
  return {
    file: { list: 'native', source: 'ios/Podfile.lock', sourceSha256: sha256(lockText), count: entries.length, entries },
    unknown: entries.filter((e) => e.license === null).map((e) => `${e.name}@${e.version}`),
  };
}

function parseArgs(argv) {
  const args = { native: false, root: undefined, out: undefined };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--native') args.native = true;
    else if (arg === '--root' || arg === '--out') {
      const value = argv[i + 1];
      if (value === undefined || value.startsWith('--')) throw new Error(`${arg} には、場所を続ける`);
      args[arg.slice(2)] = value;
      i += 1;
    } else throw new Error(`知らない引数：${arg}`);
  }
  return args;
}

function main() {
  const here = path.dirname(fileURLToPath(import.meta.url));
  let args;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (error) {
    console.error(error.message);
    console.error('使い方：node scripts/make-licenses.mjs [--native] [--root <場所>] [--out <場所>]');
    process.exit(2);
  }
  const root = path.resolve(args.root ?? path.join(here, '..'));
  const outDir = path.resolve(args.out ?? path.join(root, 'src', 'data'));
  let built;
  try {
    built = args.native ? buildNativeList(root) : buildNpmList(root);
  } catch (error) {
    console.error(args.native ? error.message : `package-lock.json を読めない：${error.message}`);
    process.exit(1);
  }
  const fileName = args.native ? 'licenses.native.json' : 'licenses.npm.json';
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, fileName), `${JSON.stringify(built.file, null, 2)}\n`);
  console.log(`${fileName}：${built.file.count} 件（入力の sha256 ${built.file.sourceSha256.slice(0, 12)}…）`);
  if (built.unknown.length > 0) {
    console.log(`ライセンスの名前が読めなかった物（${built.unknown.length} 件。「不明」とは書かず、license を null にした。人が決める）：`);
    for (const id of built.unknown) console.log(`  ${id}`);
  }
}

if (process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
