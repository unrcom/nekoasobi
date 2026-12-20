/**
 * 古い名前（`catcha`・`CATCHA`・`nekoui`）が、直す範囲に残っていないことを見る（U8。NFR8.2 の (a)(b)・AC4.3.1）。
 *
 * - 探す範囲：`app.json`・`scripts/`・`plugins/`・`release/`・`src/ui/pageUrls.ts`・`apps/catcha/README.md`・`docs/product-concept.md`
 *   （`scripts/audition/` のような下の階は、直す範囲の外）。
 *   1.0.0 の U5（NFR1.3）で足した範囲：`supabase/config.toml`・`supabase/functions/`（下の階も全部）・`apps/catcha/ios/` の 2 ファイル
 *   （`ios/nekoasobi/Info.plist`・`ios/nekoasobi.xcodeproj/project.pbxproj`。`ios/` は git に記録されないので、ないときは skip と数え、通ったことにしない）。
 *   古い bundle id（`ios/` と `app.json` と `supabase/config.toml` と `scripts/` の中のもの）は、もう残さない（許しの表に行がない）。
 *   残るのは、過去の事実を書いた `docs/product-concept.md` の 1 行だけ。
 * - 残ってよい物は、下の ALLOWED の 1 つの表に、理由つきで書く。表の外の古い名前が出たら、落ちる。
 *   表の言葉は、その行から取り除いて残りを見るので、「許す言葉と、ほかの古い名前が同じ行にある」ときも落ちる。
 * - 表の行が、どこにも当たらなくなったら、落ちる（使われない許しを、残さない）。
 * - 試験の中の古い名前（古い名前を「ない」と見る試験・期待値）は、この範囲の外（`__tests__/`）。
 */
import * as fs from 'fs';
import * as path from 'path';

const appRoot = path.resolve(__dirname, '../..');
const repoRoot = path.resolve(appRoot, '../..');
const docsRoot = path.resolve(repoRoot, 'docs');

const OLD_NAME = /catcha|nekoui/i;

type Allowed = { file: string; token: string; reason: string };

/**
 * 残ってよい物の表。1 行 = 1 つの言葉。`file` は、`apps/catcha` からの道（docs は `docs/` から。supabase は `supabase/` から）。
 * 1.0.0 の U5 で、古い bundle id の行（`app.json`・`scripts/ios-build.sh`・`scripts/check-app-names.mjs`）を消した（新しい bundle id に替えたため）。
 */
const ALLOWED: Allowed[] = [
  { file: 'scripts/check-app-names.mjs', token: 'apps/catcha', reason: 'フォルダの道。変えない（[NR-Q5]）' },
  { file: 'scripts/check-no-probe.mjs', token: 'apps/catcha', reason: 'フォルダの道。変えない（[NR-Q5]）' },
  { file: 'scripts/check-no-measure.mjs', token: 'apps/catcha', reason: 'フォルダの道。変えない（[NR-Q5]）' },
  { file: 'release/configCheck.ts', token: 'apps/catcha', reason: 'フォルダの道。変えない（[NR-Q5]）' },
  { file: 'docs/product-concept.md', token: 'dev.nekoui.app', reason: 'PoC の bundle id の記述（過去の事実）' },
];

/** 探す範囲の固定の一覧（階は降りない）。 */
const FIXED_FILES = ['app.json', 'src/ui/pageUrls.ts', 'README.md'];
const DIRS = ['scripts', 'plugins', 'release'];
const SCANNED_EXT = ['.sh', '.mjs', '.js', '.ts', '.json'];
/** U5：サーバーの設定の 1 ファイルと、入口の関数の置き場（下の階も全部）。 */
const SERVER_FILE = 'supabase/config.toml';
const SERVER_DIR = 'supabase/functions';
/** U5：`ios/`（git に記録されない）の 2 ファイル。`apps/catcha` からの道。 */
const IOS_FILES = ['ios/nekoasobi/Info.plist', 'ios/nekoasobi.xcodeproj/project.pbxproj'];
const iosPresent = IOS_FILES.every((file) => fs.existsSync(path.join(appRoot, file)));

function pathOf(label: string): string {
  if (label.startsWith('docs/')) return path.join(docsRoot, label.slice('docs/'.length));
  if (label.startsWith('supabase/')) return path.join(repoRoot, label);
  return path.join(appRoot, label);
}

/** フォルダの下の階まで降りて、探す種類のファイルの道を集める（`base` からの道）。 */
function walkScanned(base: string, rel: string, into: string[]): void {
  for (const entry of fs.readdirSync(path.join(base, rel), { withFileTypes: true })) {
    const child = `${rel}/${entry.name}`;
    if (entry.isDirectory()) walkScanned(base, child, into);
    else if (entry.isFile() && SCANNED_EXT.includes(path.extname(entry.name))) into.push(child);
  }
}

function scopeFiles(): string[] {
  const files = [...FIXED_FILES, 'docs/product-concept.md', SERVER_FILE];
  for (const dir of DIRS) {
    for (const entry of fs.readdirSync(path.join(appRoot, dir), { withFileTypes: true })) {
      if (entry.isFile() && SCANNED_EXT.includes(path.extname(entry.name))) files.push(`${dir}/${entry.name}`);
    }
  }
  walkScanned(repoRoot, SERVER_DIR, files);
  // `ios/` がないときは、範囲に入れない（入れると、ないファイルを探して落ちる。通ったことにもしない：下の試験が skip と数える）
  if (iosPresent) files.push(...IOS_FILES);
  return files.sort();
}

/** 1 つのファイルの文字を探す。許す言葉を行から取り除き、それでも残る古い名前の行を返す。当たった許す言葉も返す。 */
function scan(file: string, text: string, allowed: Allowed[]): { hits: { line: number; text: string }[]; used: Set<Allowed> } {
  const mine = allowed.filter((a) => a.file === file);
  const used = new Set<Allowed>();
  const hits: { line: number; text: string }[] = [];
  text.split('\n').forEach((raw, index) => {
    let rest = raw;
    for (const entry of mine) {
      if (rest.includes(entry.token)) {
        used.add(entry);
        rest = rest.split(entry.token).join('');
      }
    }
    if (OLD_NAME.test(rest)) hits.push({ line: index + 1, text: raw.trim().slice(0, 120) });
  });
  return { hits, used };
}

describe('古い名前を探す（直す範囲に残っていない。U8・AC4.3.1）', () => {
  const files = scopeFiles();

  test('探す範囲の固定の一覧が、要のファイルを全部含む（ファイルの名前が変わって、探す範囲から外れていないこと）', () => {
    for (const must of [
      'app.json',
      'README.md',
      'docs/product-concept.md',
      'src/ui/pageUrls.ts',
      'scripts/ios-build.sh',
      'scripts/check-app-names.mjs',
      'scripts/check-no-probe.mjs',
      'plugins/withAndroidAppLabel.js',
      'plugins/withAndroidBackupRules.js',
      'plugins/withAndroidReleaseSigning.js',
      'release/configCheck.ts',
      // 1.0.0 の U5：サーバーの設定と入口の関数（下の階まで）
      'supabase/config.toml',
      'supabase/functions/account-ops/index.ts',
      'supabase/functions/account-ops/src/appleClient.ts',
      'supabase/functions/account-ops/src/tokenVerifier.ts',
      'supabase/functions/monitor-notify/src/handler.ts',
    ]) {
      expect(files).toContain(must);
    }
    for (const file of files) expect(fs.existsSync(pathOf(file))).toBe(true);
  });

  // `ios/` は git に記録されない。ないとき、この試験は skip と数える（通ったことにしない。その守りは、ビルドの前の検査 check-ios-config.mjs）
  (iosPresent ? test : test.skip)('ios/ の 2 ファイル（Info.plist・project.pbxproj）が、探す範囲に入っていて、古い名前が残っていない（U5）', () => {
    for (const file of IOS_FILES) {
      expect(files).toContain(file);
      expect({ file, hits: scan(file, fs.readFileSync(pathOf(file), 'utf8'), ALLOWED).hits }).toEqual({ file, hits: [] });
    }
  });

  test('古い bundle id の許しは、表に 1 行（docs/product-concept.md の過去の事実）だけ。app.json・scripts・ios・supabase には、許しがない（U5）', () => {
    expect(ALLOWED.filter((a) => a.token === 'dev.nekoui.app').map((a) => a.file)).toEqual(['docs/product-concept.md']);
    // 本物の app.json・supabase/config.toml は、許しがなくても（表の中の許しを全部外しても）、古い名前が出ない
    for (const file of ['app.json', 'supabase/config.toml']) {
      expect({ file, hits: scan(file, fs.readFileSync(pathOf(file), 'utf8'), []).hits }).toEqual({ file, hits: [] });
    }
  });

  test('直す範囲に、表の外の古い名前が残っていない（出たら、ファイルと行を出して落ちる）', () => {
    const found: string[] = [];
    for (const file of files) {
      for (const hit of scan(file, fs.readFileSync(pathOf(file), 'utf8'), ALLOWED).hits) {
        found.push(`${file}:${hit.line}: ${hit.text}`);
      }
    }
    expect(found).toEqual([]);
  });

  test('表のどの行も、実際にどこかに当たっている（使われない許しを残さない）', () => {
    const used = new Set<Allowed>();
    for (const file of files) {
      for (const entry of scan(file, fs.readFileSync(pathOf(file), 'utf8'), ALLOWED).used) used.add(entry);
    }
    expect(ALLOWED.filter((a) => !used.has(a)).map((a) => `${a.file}: ${a.token}`)).toEqual([]);
    // どの行にも、理由がある
    for (const entry of ALLOWED) expect(entry.reason.length).toBeGreaterThan(0);
  });

  test('見本：表の外の古い名前を入れると見つける（小文字・大文字・環境変数・scheme・道具の名前・混ぜた書き方）', () => {
    const table: Allowed[] = [{ file: 'a.txt', token: 'dev.nekoui.app', reason: 'bundle id' }];
    for (const bad of [
      'name: CATCHA',
      'const catchaProp = 1',
      'CATCHA_UPLOAD_STORE_FILE',
      'scheme: nekoui://home',
      'Catcha!',
      'catcha_data_extraction_rules',
    ]) {
      expect(scan('a.txt', bad, table).hits).toHaveLength(1);
    }
    // 許す言葉と、ほかの古い名前が、同じ行にあっても見つける（許す言葉を取り除いた残りを見る）
    expect(scan('a.txt', 'id: dev.nekoui.app / name: CATCHA', table).hits).toHaveLength(1);
    // 別のファイルの許しは、このファイルには効かない
    expect(scan('b.txt', 'id: dev.nekoui.app', table).hits).toHaveLength(1);
  });

  test('見本：表のとおりの行は通る。許しに当たったことも分かる。新しい名前だけの行も通る', () => {
    const table: Allowed[] = [{ file: 'a.txt', token: 'dev.nekoui.app', reason: 'bundle id' }];
    const result = scan('a.txt', 'bundleIdentifier: dev.nekoui.app\nname: nekoasobi\n', table);
    expect(result.hits).toEqual([]);
    expect([...result.used]).toEqual(table);
    expect(scan('a.txt', 'name: nekoasobi', table).used.size).toBe(0);
  });

  test('見本：表から許しを 1 つ外すと、その行が落ちる（見本の文字列で）。本物の README には、古い名前がない', () => {
    // README の SonarCloud の名前は、公開のリポジトリを作り直して、新しい名前（unrcom_nekoasobi）になった。許しの行は要らなくなったので消した。
    // 同じ見方を、見本の文字列で試す（題材を、見本に移した。期待は弱めていない）
    const sample = '[![Quality Gate Status](https://sonarcloud.io/api/project_badges/measure?project=unrcom_catcha&metric=alert_status)]';
    const sampleTable: Allowed[] = [{ file: 'README.md', token: 'unrcom_catcha', reason: '見本' }];
    expect(scan('README.md', sample, sampleTable).hits).toEqual([]);
    expect(scan('README.md', sample, []).hits.length).toBeGreaterThan(0);
    const readme = fs.readFileSync(pathOf('README.md'), 'utf8');
    expect(readme).not.toContain('unrcom_catcha');
    expect(scan('README.md', readme, ALLOWED).hits).toEqual([]);
    // 古い bundle id の行は、もう本物の app.json にない（U5）。同じ見方を、見本の文字列で試す（題材を、見本に移した。期待は弱めていない）
    expect(scan('app.json', '"bundleIdentifier": "dev.nekoui.app",', []).hits.map((h) => h.text)).toEqual(['"bundleIdentifier": "dev.nekoui.app",']);
    expect(scan('supabase/config.toml', 'client_id = "dev.nekoui.app"', []).hits.map((h) => h.text)).toEqual(['client_id = "dev.nekoui.app"']);
    expect(scan('apps/catcha/ios/nekoasobi/Info.plist', '<string>dev.nekoui.app</string>', []).hits).toHaveLength(1);
  });
});
