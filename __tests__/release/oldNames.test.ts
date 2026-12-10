/**
 * 古い名前（`catcha`・`CATCHA`・`nekoui`）が、直す範囲に残っていないことを見る（U8。NFR8.2 の (a)(b)・AC4.3.1）。
 *
 * - 探す範囲：`app.json`・`scripts/`・`plugins/`・`release/`・`src/ui/pageUrls.ts`・`apps/catcha/README.md`・`docs/product-concept.md`
 *   （`scripts/audition/` のような下の階は、直す範囲の外）。
 * - 残ってよい物は、下の ALLOWED の 1 つの表に、理由つきで書く。表の外の古い名前が出たら、落ちる。
 *   表の言葉は、その行から取り除いて残りを見るので、「許す言葉と、ほかの古い名前が同じ行にある」ときも落ちる。
 * - 表の行が、どこにも当たらなくなったら、落ちる（使われない許しを、残さない）。
 * - 試験の中の古い名前（古い名前を「ない」と見る試験・期待値）は、この範囲の外（`__tests__/`）。
 */
import * as fs from 'fs';
import * as path from 'path';

const appRoot = path.resolve(__dirname, '../..');
const docsRoot = path.resolve(appRoot, '../../docs');

const OLD_NAME = /catcha|nekoui/i;

type Allowed = { file: string; token: string; reason: string };

/** 残ってよい物の表。1 行 = 1 つの言葉。`file` は、`apps/catcha` からの道（docs は `docs/` から）。 */
const ALLOWED: Allowed[] = [
  { file: 'app.json', token: 'dev.nekoui.app', reason: 'iOS の bundle id。変えない（FR5.3）' },
  { file: 'scripts/ios-build.sh', token: 'dev.nekoui.app', reason: 'iOS の bundle id を説く文。変えない（FR5.3）' },
  { file: 'scripts/check-app-names.mjs', token: 'dev.nekoui.app', reason: '名前の検査が守る iOS の bundle id（FR5.3）' },
  { file: 'scripts/check-app-names.mjs', token: 'apps/catcha', reason: 'フォルダの道。変えない（[NR-Q5]）' },
  { file: 'scripts/check-no-probe.mjs', token: 'apps/catcha', reason: 'フォルダの道。変えない（[NR-Q5]）' },
  { file: 'scripts/check-no-measure.mjs', token: 'apps/catcha', reason: 'フォルダの道。変えない（[NR-Q5]）' },
  { file: 'release/configCheck.ts', token: 'apps/catcha', reason: 'フォルダの道。変えない（[NR-Q5]）' },
  { file: 'README.md', token: 'unrcom_catcha', reason: 'SonarCloud 側の project の名前（バッジの住所）。文字だけ変えると壊れる（決めていないこと 4）' },
  { file: 'docs/product-concept.md', token: 'dev.nekoui.app', reason: 'PoC の bundle id の記述（過去の事実）' },
];

/** 探す範囲の固定の一覧（階は降りない）。 */
const FIXED_FILES = ['app.json', 'src/ui/pageUrls.ts', 'README.md'];
const DIRS = ['scripts', 'plugins', 'release'];
const SCANNED_EXT = ['.sh', '.mjs', '.js', '.ts', '.json'];

function pathOf(label: string): string {
  return label.startsWith('docs/') ? path.join(docsRoot, label.slice('docs/'.length)) : path.join(appRoot, label);
}

function scopeFiles(): string[] {
  const files = [...FIXED_FILES, 'docs/product-concept.md'];
  for (const dir of DIRS) {
    for (const entry of fs.readdirSync(path.join(appRoot, dir), { withFileTypes: true })) {
      if (entry.isFile() && SCANNED_EXT.includes(path.extname(entry.name))) files.push(`${dir}/${entry.name}`);
    }
  }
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
    ]) {
      expect(files).toContain(must);
    }
    for (const file of files) expect(fs.existsSync(pathOf(file))).toBe(true);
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

  test('見本：表から許しを 1 つ外すと、その行が落ちる（本物のファイルで）', () => {
    const without = ALLOWED.filter((a) => !(a.file === 'README.md' && a.token === 'unrcom_catcha'));
    const readme = fs.readFileSync(pathOf('README.md'), 'utf8');
    expect(scan('README.md', readme, ALLOWED).hits).toEqual([]);
    expect(scan('README.md', readme, without).hits.length).toBeGreaterThan(0);
    const appJson = fs.readFileSync(pathOf('app.json'), 'utf8');
    const noBundleId = ALLOWED.filter((a) => a.file !== 'app.json');
    expect(scan('app.json', appJson, noBundleId).hits.map((h) => h.text)).toEqual(['"bundleIdentifier": "dev.nekoui.app",']);
  });
});
