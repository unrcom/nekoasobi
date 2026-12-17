/**
 * 1.0.0（U1。NFR1.1・NFR4.4・NFR4.5・NFR5.1 の一部）：確かめ画面の危ない部品を、配るビルドに入れない守り。
 *   A. 検査のスクリプト（`scripts/check-no-temp-danger.mjs`）の ①（ソース）を、小さな見本の木で直接走らせる：通る形・落ちる形・見るファイルがない形
 *   B. 同じ検査の ②（成果物）を、見本のバンドル（目印を含む物・含まない物）で直接走らせる：absent（既定）・present・パスがない・使い方の誤り
 *   C. 作る手順（`scripts/ios-build.sh`）が、①②を決めた順で呼ぶこと（`DRY_RUN=1`：命令を出すだけ。中身は読まない）
 *   D. `DRY_RUN` でない実行を模した試験：偽の `xcodebuild`・`xcrun` を PATH の先頭に置き、見本のバンドルを作らせて、②が破れたとき、`device` は `install` に進まず、`archive` は `.xcarchive` を消すこと
 * 試す場所は、本物のスクリプトを写した一時の場所（本物の `.env*`・秘密・`ios/` には触れない）。D は、本物のビルド（`xcodebuild`・`devicectl`）を動かさない。
 * 本物の成果物（Hermes の出力）に目印が残るかは、ここでは確かめたことにしない（本人が打つビルドと `--artifact`。Step 17）。
 */
import { spawnSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import { sampleEnvProd, writeSampleApp } from './iosSampleTree';

const root = path.resolve(__dirname, '../..');
const SCRIPT ='scripts/check-no-temp-danger.mjs';
const MARKERS = ['tc-danger/settings-write', 'tc-danger/d0-keys', 'tc-danger/d09-marks', 'tc-danger/key-delete', 'tc-danger/project-ref'];
const SECRET = 'SECRET-VALUE-MUST-NOT-APPEAR-987';
const DEVICE = { DEVICE_ID: 'DEVICECTL-ID', DEVICE_UDID: 'UDID-0000' };
const DEVICE_BUNDLE = 'ios/build/Build/Products/Release-iphoneos/nekoasobi.app/main.jsbundle';
const ARCHIVE_DIR = 'ios/build/nekoasobi.xcarchive';
const ARCHIVE_BUNDLE = `${ARCHIVE_DIR}/Products/Applications/nekoasobi.app/main.jsbundle`;

/** 配るビルドに残る側の、きれいな見本のソース（型の import と、条件つきの require だけ） */
const CLEAN_SOURCE = [
  "import type { TempCheckDangerProps } from '../src/dev/TempCheckDanger';",
  'const TempCheckDanger: React.ComponentType<TempCheckDangerProps> | null =',
  "  __DEV__ || process.env.EXPO_PUBLIC_ORIENTATION_PROBE === '1' ? require('../src/dev/TempCheckDanger').TempCheckDanger : null;",
  'export default function Screen() { return null; }',
  '',
].join('\n');

let tree: string;

function write(rel: string, data: string | Buffer) {
  const file = path.join(tree, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, data);
}

function run(command: string, args: string[], extra: Record<string, string> = {}, base: Record<string, string> = {}) {
  const result = spawnSync(command, args, {
    cwd: tree,
    env: { PATH: process.env.PATH ?? '', HOME: process.env.HOME ?? '', ...base, ...extra } as unknown as NodeJS.ProcessEnv,
    encoding: 'utf8',
  });
  return { code: result.status, stdout: result.stdout, stderr: result.stderr, out: `${result.stdout}${result.stderr}` };
}
const check = (args: string[] = []) => run('node', [SCRIPT, ...args]);

beforeEach(() => {
  tree = fs.mkdtempSync(path.join(os.tmpdir(), 'check-temp-danger-'));
  fs.mkdirSync(path.join(tree, 'scripts'));
  // check-ios-config.mjs（1.0.0 の U5）も、ios-build.sh が呼ぶので写す（DRY_RUN でも読むので、setUpBuildTree が、見本の ios/ を置く）
  for (const name of ['ios-build.sh', 'check-no-probe.mjs', 'check-no-measure.mjs', 'check-app-names.mjs', 'check-no-temp-danger.mjs', 'check-ios-config.mjs', 'check-google-client.mjs']) {
    fs.copyFileSync(path.join(root, 'scripts', name), path.join(tree, 'scripts', name));
  }
});
afterEach(() => {
  fs.rmSync(tree, { recursive: true, force: true });
});

describe('A. ①ソースの検査（引数なし・--source）', () => {
  test('きれいな見本（型の import と、条件つきの require だけ）→ 0。本物の app/temp-check.tsx も通る', () => {
    write('app/temp-check.tsx', CLEAN_SOURCE);
    expect(check().code).toBe(0);
    expect(check(['--source']).code).toBe(0);
    expect(check(['--source', tree]).code).toBe(0);
    const real = spawnSync('node', [path.join(root, SCRIPT)], { cwd: root, encoding: 'utf8' }); // 本物の木（既定は、スクリプトの 1 つ上）
    expect(real.status).toBe(0);
  });

  test.each([
    ['setItem', "await AsyncStorage.setItem('K', '" + SECRET + "');"],
    ['removeItem', "await AsyncStorage.removeItem('" + SECRET + "');"],
    ['multiRemove', "await AsyncStorage.multiRemove(['" + SECRET + "']);"],
    ['keyStore.delete', "await keyStore.delete('" + SECRET + "');"],
    ['ensureMarkKey', 'await padded2.ensureMarkKey(); // ' + SECRET],
    ['saveSettings', 'await store.saveSettings(' + SECRET + ');'],
    ['padded.', "await padded.read('" + SECRET + "');"],
    ['u6check.', "const k = 'u6check." + SECRET + "';"],
    ['projectRef', 'const name = projectRef(); // ' + SECRET],
  ])('危ない呼び出し・文字「%s」が 1 つでもあれば、落ちる（終わりの番号 1）。出力は、名前と行の番号だけ（値を出さない）', (name, line) => {
    write('app/temp-check.tsx', `${CLEAN_SOURCE}${line}\n`);
    const r = check();
    expect(r.code).toBe(1);
    expect(r.stderr).toContain(name);
    expect(r.stderr).toMatch(/temp-check\.tsx:\d+/);
    expect(r.out).not.toContain(SECRET);
  });

  test('見るファイル（app/temp-check.tsx）がなければ、通さずに止まる（終わりの番号 1。検査できていない）', () => {
    const r = check();
    expect(r.code).toBe(1);
    expect(r.stderr).toContain('temp-check.tsx');
    expect(r.stdout).toBe('');
  });

  test('見るファイルが空でも、通さない（条件つきの読み込みが 1 個もないため）', () => {
    write('app/temp-check.tsx', '');
    expect(check().code).toBe(1);
  });

  test('分けた部品（src/dev）を、条件なしの require・静的な import で読むと、落ちる。型の import・コメントの中の名前は、よい', () => {
    write('app/temp-check.tsx', `${CLEAN_SOURCE}const Plain = require('../src/dev/TempCheckDanger');\n`);
    const unguarded = check();
    expect(unguarded.code).toBe(1);
    expect(unguarded.stderr).toContain('条件なし');
    write('app/temp-check.tsx', `import { TempCheckDanger } from '../src/dev/TempCheckDanger';\n${CLEAN_SOURCE}`);
    expect(check().code).toBe(1);
    write('app/temp-check.tsx', `// src/dev/TempCheckDanger.tsx に分けた\n/* src/dev/ */\n${CLEAN_SOURCE}`);
    expect(check().code).toBe(0);
  });

  test('条件つきの require が 0 個・2 個のときも、落ちる（1 個だけが決まり）', () => {
    write('app/temp-check.tsx', "import type { P } from '../src/dev/TempCheckDanger';\nexport default function S() { return null; }\n");
    expect(check().code).toBe(1);
    write('app/temp-check.tsx', `${CLEAN_SOURCE}${CLEAN_SOURCE.split('\n').slice(1, 3).join('\n')}\n`);
    expect(check().code).toBe(1);
  });

  test('条件が、`__DEV__` か診断の印だけでない（`true ||`・条件なし）ときは、条件つきの読み込みと見なさず、落ちる', () => {
    write('app/temp-check.tsx', "const D = true || process.env.EXPO_PUBLIC_ORIENTATION_PROBE === '1' ? require('../src/dev/TempCheckDanger') : null;\n");
    expect(check().code).toBe(1);
    write('app/temp-check.tsx', "const D = process.env.EXPO_PUBLIC_ORIENTATION_PROBE === '1' ? require('../src/dev/TempCheckDanger') : null;\n");
    expect(check().code).toBe(1);
  });

  test('式が複数行に整形されていても、条件つきの読み込みと見る', () => {
    write('app/temp-check.tsx', "const D =\n  __DEV__ ||\n  process.env.EXPO_PUBLIC_ORIENTATION_PROBE === '1'\n    ? require('../src/dev/TempCheckDanger')\n    : null;\n");
    expect(check().code).toBe(0);
  });
});

describe('B. ②成果物の検査（--artifact）', () => {
  const bundleWith = (...markers: string[]) => Buffer.from(`prefix ${SECRET} ${markers.join(' ')} suffix`, 'latin1');

  test('目印が 1 つもないバンドル → 0（既定は absent）。--expect absent と同じ', () => {
    write('b.jsbundle', bundleWith());
    expect(check(['--artifact', 'b.jsbundle']).code).toBe(0);
    expect(check(['--artifact', 'b.jsbundle', '--expect', 'absent']).code).toBe(0);
  });

  test.each(MARKERS)('目印「%s」が 1 つでもあれば、落ちる（終わりの番号 1）。その目印の名前だけを出す（ほかの目印・バンドルの中身は出さない）', (marker) => {
    write('b.jsbundle', bundleWith(marker));
    const r = check(['--artifact', 'b.jsbundle']);
    expect(r.code).toBe(1);
    expect(r.stderr).toContain(marker);
    for (const other of MARKERS.filter((m) => m !== marker)) expect(r.stderr).not.toContain(other);
    expect(r.out).not.toContain(SECRET);
  });

  test('UTF-16 の並びで入っている目印も、見つける', () => {
    write('b.jsbundle', Buffer.concat([Buffer.from('x'), Buffer.from(MARKERS[1], 'utf16le')]));
    const r = check(['--artifact', 'b.jsbundle']);
    expect(r.code).toBe(1);
    expect(r.stderr).toContain(MARKERS[1]);
  });

  test('--expect present：目印が全部あれば 0。1 つ欠ければ落ちて、欠けた目印の名前を出す。1 つもなければ、全部の名前を出す', () => {
    write('all.jsbundle', bundleWith(...MARKERS));
    expect(check(['--artifact', 'all.jsbundle', '--expect', 'present']).code).toBe(0);
    for (const missing of MARKERS) {
      write('one-less.jsbundle', bundleWith(...MARKERS.filter((m) => m !== missing)));
      const r = check(['--artifact', 'one-less.jsbundle', '--expect', 'present']);
      expect(r.code).toBe(1);
      expect(r.stderr).toContain(missing);
      for (const found of MARKERS.filter((m) => m !== missing)) expect(r.stderr).not.toContain(found);
    }
    write('none.jsbundle', bundleWith());
    const none = check(['--artifact', 'none.jsbundle', '--expect', 'present']);
    expect(none.code).toBe(1);
    for (const m of MARKERS) expect(none.stderr).toContain(m);
  });

  test('目印は、ほかの目印の前の部分ではない：d09-marks だけのバンドルで、d0-keys は「見つからない」（数え違いがない）', () => {
    write('d09.jsbundle', bundleWith('tc-danger/d09-marks'));
    const r = check(['--artifact', 'd09.jsbundle', '--expect', 'present']);
    expect(r.code).toBe(1);
    expect(r.stderr).toContain('tc-danger/d0-keys');
    expect(r.stderr).not.toContain('tc-danger/d09-marks');
    for (const a of MARKERS) for (const b of MARKERS) if (a !== b) expect(b.includes(a)).toBe(false);
  });

  test('目印の一覧は、検査のスクリプトと、分けた部品（src/dev/TempCheckDanger.tsx の testID）で同じ。食い違うと、検査が空振りするので、ここで落ちる', () => {
    const script = fs.readFileSync(path.join(root, SCRIPT), 'utf8');
    const listed = /const MARKERS = \[([^\]]*)\]/.exec(script)?.[1].match(/'([^']+)'/g)?.map((s) => s.slice(1, -1)) ?? [];
    expect(listed).toEqual(MARKERS);
    const danger = fs.readFileSync(path.join(root, 'src', 'dev', 'TempCheckDanger.tsx'), 'utf8');
    for (const marker of MARKERS) expect({ marker, found: danger.includes(`testID="${marker}"`) }).toEqual({ marker, found: true });
    for (const marker of MARKERS) expect(/^[A-Za-z0-9/-]+$/.test(marker)).toBe(true); // 英数字・`-`・`/` だけ
  });

  test('パスがない・読めない（ディレクトリ）・空のバンドルは、通さずに止まる（終わりの番号 1）。present でも同じ', () => {
    expect(check(['--artifact', 'nothing.jsbundle']).code).toBe(1);
    expect(check(['--artifact', 'nothing.jsbundle', '--expect', 'present']).code).toBe(1);
    fs.mkdirSync(path.join(tree, 'dir.jsbundle'));
    expect(check(['--artifact', 'dir.jsbundle']).code).toBe(1);
    write('empty.jsbundle', '');
    expect(check(['--artifact', 'empty.jsbundle']).code).toBe(1);
  });

  test('--artifact なしで ② を求める（--expect だけ）のは、使い方の誤り（終わりの番号 2）。pre-push が、成果物なしで ② を走らせて、止まる形にしない', () => {
    expect(check(['--expect', 'absent']).code).toBe(2);
    expect(check(['--expect', 'present']).code).toBe(2);
  });

  test('そのほかの使い方の誤りも、終わりの番号 2：--artifact にパスがない・--expect に知らない値・知らない引数・①と②を同時に', () => {
    write('b.jsbundle', bundleWith());
    expect(check(['--artifact']).code).toBe(2);
    expect(check(['--artifact', 'b.jsbundle', '--expect', 'maybe']).code).toBe(2);
    expect(check(['--artifact', 'b.jsbundle', '--expect']).code).toBe(2);
    expect(check(['--nope']).code).toBe(2);
    expect(check(['--artifact', 'b.jsbundle', '--source']).code).toBe(2);
    expect(check(['--artifact', 'b.jsbundle', tree]).code).toBe(2);
  });
});

/** ビルドの手順を動かす木：app.json（名前の検査が通る見本）・見本の ios/（そろいの検査が通る。U5）・測りの条件（null）・.env.prod.local（偽）・見本のソース */
function setUpBuildTree() {
  writeSampleApp(tree);
  write('src/prey/measureCondition.ts', 'export const MEASURE_CONDITION: unknown = null;\n');
  write('.env.prod.local', sampleEnvProd());
  write('app/temp-check.tsx', CLEAN_SOURCE);
}

describe('C. 作る手順が、①②を決めた順で呼ぶ（DRY_RUN=1。命令を出すだけで、中身は読まない）', () => {
  const build = (args: string[], extra: Record<string, string> = {}) => run('bash', ['scripts/ios-build.sh', ...args], { DRY_RUN: '1', ...extra });
  const lines = (stdout: string) => stdout.split('\n');
  const at = (stdout: string, needle: string) => lines(stdout).findIndex((l) => l.includes(needle));

  beforeEach(setUpBuildTree);

  test('archive：①（ソース）→ xcodebuild archive → ②（成果物。archive の中の main.jsbundle）の順。終わりの番号は 0。「診断：なし」', () => {
    fs.rmSync(path.join(tree, 'app'), { recursive: true }); // 見るファイルがなくても、DRY_RUN は、中身を読まない
    const r = build(['archive']);
    expect(r.code).toBe(0);
    const first = at(r.stdout, '[DRY_RUN] node scripts/check-no-temp-danger.mjs ');
    const xcodebuild = at(r.stdout, '[DRY_RUN] xcodebuild archive');
    const second = at(r.stdout, `check-no-temp-danger.mjs --artifact ${ARCHIVE_BUNDLE}`);
    expect(first).toBeGreaterThanOrEqual(0);
    expect(first).toBeLessThan(xcodebuild);
    expect(xcodebuild).toBeLessThan(second);
    expect(lines(r.stdout)[first]).not.toContain('--artifact'); // ①は、成果物を見ない
    expect(r.stdout.match(/check-no-temp-danger\.mjs/g)).toHaveLength(2);
    expect(r.stdout).toContain('診断：なし');
  });

  test('device（診断なし）：①（ソース）→ xcodebuild → ②（成果物）→ devicectl install の順。終わりの番号は 0', () => {
    const r = build(['device'], DEVICE);
    expect(r.code).toBe(0);
    const first = at(r.stdout, '[DRY_RUN] node scripts/check-no-temp-danger.mjs ');
    const xcodebuild = at(r.stdout, '[DRY_RUN] xcodebuild -workspace');
    const second = at(r.stdout, `check-no-temp-danger.mjs --artifact ${DEVICE_BUNDLE}`);
    const install = at(r.stdout, '[DRY_RUN] xcrun devicectl device install app');
    expect(first).toBeGreaterThanOrEqual(0);
    expect(first).toBeLessThan(xcodebuild);
    expect(xcodebuild).toBeLessThan(second);
    expect(second).toBeLessThan(install);
    expect(r.stdout.match(/check-no-temp-danger\.mjs/g)).toHaveLength(2);
  });

  test('device --probe：①②とも通さない（この物は配らない。今の流儀のまま）', () => {
    const r = build(['device', '--probe'], DEVICE);
    expect(r.code).toBe(0);
    expect(r.stdout).not.toContain('check-no-temp-danger');
  });

  test('使い方の誤り（archive に --probe・知らない形）は、①②に進む前に止まる', () => {
    expect(build(['archive', '--probe']).stdout).not.toContain('check-no-temp-danger');
    expect(build(['ship']).stdout).not.toContain('check-no-temp-danger');
  });
});

/** 偽の xcodebuild・xcrun を PATH の先頭に置く。xcodebuild は、見本のバンドルを、本物と同じ道に作る（`STUB_BUNDLE`。`STUB_NO_BUNDLE=1` なら、作らない） */
function installStubs() {
  const bin = path.join(tree, 'bin');
  fs.mkdirSync(bin);
  const xcodebuild = [
    '#!/bin/bash',
    'echo "xcodebuild $1" >> "$STUB_LOG"',
    'archive=""; derived=""; prev=""',
    'for arg in "$@"; do',
    '  [ "$prev" = "-archivePath" ] && archive="$arg"',
    '  [ "$prev" = "-derivedDataPath" ] && derived="$arg"',
    '  prev="$arg"',
    'done',
    '[ "${STUB_NO_BUNDLE:-}" = "1" ] && exit 0',
    'if [ -n "$archive" ]; then out="$archive/Products/Applications/nekoasobi.app"; else out="$derived/Build/Products/Release-iphoneos/nekoasobi.app"; fi',
    'mkdir -p "$out"',
    'printf "%s" "$STUB_BUNDLE" > "$out/main.jsbundle"',
    '',
  ].join('\n');
  const xcrun = ['#!/bin/bash', 'echo "xcrun $*" >> "$STUB_LOG"', ''].join('\n');
  fs.writeFileSync(path.join(bin, 'xcodebuild'), xcodebuild, { mode: 0o755 });
  fs.writeFileSync(path.join(bin, 'xcrun'), xcrun, { mode: 0o755 });
}

describe('D. DRY_RUN でない実行を模す（偽の xcodebuild・xcrun。見本のバンドルで ② を動かす）', () => {
  const clean = 'plain bundle text without any danger marker';
  const dirty = `plain bundle text ${MARKERS[3]} more`;

  function buildReal(args: string[], extra: Record<string, string> = {}) {
    const stubEnv = { PATH: `${path.join(tree, 'bin')}:${process.env.PATH ?? ''}`, TMPDIR: tree, STUB_LOG: path.join(tree, 'stub.log'), ...extra };
    return run('bash', ['scripts/ios-build.sh', ...args], stubEnv);
  }
  const stubLog = () => (fs.existsSync(path.join(tree, 'stub.log')) ? fs.readFileSync(path.join(tree, 'stub.log'), 'utf8') : '');

  beforeEach(() => {
    setUpBuildTree();
    installStubs();
  });

  test('device：成果物がきれい → 0。xcodebuild のあと、端末に入れる（install）。「診断：なし」', () => {
    const r = buildReal(['device'], { ...DEVICE, STUB_BUNDLE: clean });
    expect(r.code).toBe(0);
    expect(stubLog()).toContain('xcodebuild');
    expect(stubLog()).toContain('xcrun devicectl device install app --device DEVICECTL-ID');
    expect(r.stdout.split('\n')).toContain('診断：なし'); // 作り終わりの 1 行
    expect(r.stdout).toContain('目印：なし');
  });

  test('device：成果物に目印が残っている → 1。端末に入れない（install の呼び出しが 0 回）。破れた目印の名前を出す。値は出さない', () => {
    const r = buildReal(['device'], { ...DEVICE, STUB_BUNDLE: dirty });
    expect(r.code).toBe(1);
    expect(stubLog()).toContain('xcodebuild'); // 先に「ビルドは動いた」を見る
    expect(stubLog()).not.toContain('devicectl');
    expect(r.stderr).toContain(MARKERS[3]);
    expect(r.stderr).toContain('端末には入れない');
    expect(r.stdout.split('\n')).not.toContain('診断：なし'); // 作り終わりの 1 行（成功のときだけ出る）は、出ない
  });

  test('device：xcodebuild が成果物を作らなかった（見るファイルがない）→ 1。通さない・端末に入れない', () => {
    const r = buildReal(['device'], { ...DEVICE, STUB_NO_BUNDLE: '1', STUB_BUNDLE: clean });
    expect(r.code).toBe(1);
    expect(stubLog()).not.toContain('devicectl');
  });

  test('device --probe：成果物に目印があっても、検査しない（診断ありの物は、目印がある形）。端末に入れる', () => {
    const r = buildReal(['device', '--probe'], { ...DEVICE, STUB_BUNDLE: dirty });
    expect(r.code).toBe(0);
    expect(stubLog()).toContain('devicectl device install');
  });

  test('archive：成果物がきれい → 0。.xcarchive が残る', () => {
    const r = buildReal(['archive'], { STUB_BUNDLE: clean });
    expect(r.code).toBe(0);
    expect(fs.existsSync(path.join(tree, ARCHIVE_BUNDLE))).toBe(true);
    expect(r.stdout.split('\n')).toContain('診断：なし');
  });

  test('archive：成果物に目印が残っている → 1。この実行が作った nekoasobi.xcarchive だけが消える。ほかの archive（隣の .xcarchive）は残る', () => {
    write('ios/build/other.xcarchive/keep.txt', 'someone else');
    const r = buildReal(['archive'], { STUB_BUNDLE: dirty });
    expect(r.code).toBe(1);
    expect(stubLog()).toContain('xcodebuild archive'); // 先に「作った」を見る
    expect(fs.existsSync(path.join(tree, ARCHIVE_DIR))).toBe(false);
    expect(fs.existsSync(path.join(tree, 'ios/build/other.xcarchive/keep.txt'))).toBe(true);
    expect(r.stderr).toContain(MARKERS[3]);
    expect(r.stderr).toContain('.xcarchive を消した');
    expect(r.stdout.split('\n')).not.toContain('診断：なし');
  });

  test('archive：①（ソース）が破れたら、xcodebuild を動かす前に止まる（成果物は作られない）。device も同じ', () => {
    write('app/temp-check.tsx', `${CLEAN_SOURCE}await AsyncStorage.removeItem('k');\n`);
    const archive = buildReal(['archive'], { STUB_BUNDLE: clean });
    expect(archive.code).toBe(1);
    expect(archive.stderr).toContain('removeItem');
    expect(stubLog()).toBe('');
    const device = buildReal(['device'], { ...DEVICE, STUB_BUNDLE: clean });
    expect(device.code).toBe(1);
    expect(stubLog()).toBe('');
    expect(fs.existsSync(path.join(tree, 'ios/build'))).toBe(false);
  });

  test('①の見るファイル（app/temp-check.tsx）がなければ、止まる（xcodebuild を動かさない）', () => {
    fs.rmSync(path.join(tree, 'app'), { recursive: true });
    expect(buildReal(['archive'], { STUB_BUNDLE: clean }).code).toBe(1);
    expect(stubLog()).toBe('');
  });
});
