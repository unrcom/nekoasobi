/**
 * 名前の検査の道具（`scripts/check-app-names.mjs`。U8・NFR8.2・NFR8.4）と、
 * 配る版を作る手順（`scripts/ios-build.sh`）が、その検査を、組み立ての前に呼ぶこと。
 * 試す `app.json` は、試験の中で作る小さな見本（一時の場所）。本物の `app.json`・`.env*`・署名の値は読まない。
 */
import { spawnSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { EXPECTED_BUNDLE_ID, EXPO_NAME, EXPO_SCHEME, EXPO_SLUG } from '../../release/configCheck';
import { OLD_BUNDLE_ID_SAMPLE } from './oldBundleIdSample';

const root = path.resolve(__dirname, '../..');
const SECRET = 'VALUE-THAT-MUST-NOT-APPEAR-456';

let dir: string;

/** 名前の決まりに合う見本（期待は configCheck の値から作る）。 */
function sample(): { expo: Record<string, unknown> } {
  return {
    expo: {
      name: EXPO_NAME,
      slug: EXPO_SLUG,
      scheme: EXPO_SCHEME,
      ios: { bundleIdentifier: EXPECTED_BUNDLE_ID, appleTeamId: SECRET },
    },
  };
}

function writeApp(value: unknown): void {
  fs.writeFileSync(path.join(dir, 'app.json'), typeof value === 'string' ? value : JSON.stringify(value));
}

function check(target: string = dir) {
  const r = spawnSync('node', ['scripts/check-app-names.mjs', target], {
    cwd: root,
    env: { PATH: process.env.PATH ?? '', HOME: process.env.HOME ?? '' } as unknown as NodeJS.ProcessEnv,
    encoding: 'utf8',
  });
  return { code: r.status, stdout: r.stdout, stderr: r.stderr, out: `${r.stdout}${r.stderr}` };
}

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'app-names-'));
});
afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

describe('check-app-names.mjs：名前が新しい名前のままかを見る', () => {
  test('正しい app.json：0。「名前：そろっている」。見本の別の値（秘密の形）は出さない', () => {
    writeApp(sample());
    const r = check();
    expect(r.code).toBe(0);
    expect(r.stdout).toContain('名前：そろっている');
    expect(r.out).not.toContain(SECRET);
  });

  test('`expo` で包まない書き方（中身だけ）でも、同じに見る', () => {
    writeApp(sample().expo);
    expect(check().code).toBe(0);
  });

  test.each([
    ['name', 'CATCHA', 'expo.name'],
    ['slug', 'nekoui', 'expo.slug'],
    ['scheme', 'nekoui', 'expo.scheme'],
  ])('%s が古い名前（%s）：1。どの値か（%s）が出る。値の秘密は出さない', (key, oldValue, label) => {
    const app = sample();
    app.expo[key] = oldValue;
    writeApp(app);
    const r = check();
    expect(r.code).toBe(1);
    expect(r.stderr).toContain(label);
    expect(r.stderr).toContain(oldValue);
    expect(r.stderr).toContain(EXPO_NAME);
    expect(r.out).not.toContain(SECRET);
  });

  test('項目がない・文字でない：1（name も slug も scheme も、1 つずつ見る）', () => {
    const app = sample();
    delete app.expo.scheme;
    app.expo.slug = 5;
    writeApp(app);
    const r = check();
    expect(r.code).toBe(1);
    expect(r.stderr).toContain('expo.scheme');
    expect(r.stderr).toContain('expo.slug');
    expect(r.stderr).not.toContain('expo.name');
  });

  test('bundle id が違うと：1。「expo.ios.bundleIdentifier」と、守る値（新しい bundle id）が出る', () => {
    const app = sample();
    (app.expo.ios as Record<string, unknown>).bundleIdentifier = 'com.example.nekoasobi';
    writeApp(app);
    const r = check();
    expect(r.code).toBe(1);
    expect(r.stderr).toContain('expo.ios.bundleIdentifier');
    expect(r.stderr).toContain(EXPECTED_BUNDLE_ID);
    // ios の項目ごとなくなっても、通さない
    delete app.expo.ios;
    writeApp(app);
    expect(check().code).toBe(1);
  });

  test('古い bundle id に戻ると：1。「expo.ios.bundleIdentifier」・守る値（新しい bundle id）・今の値（古い見本）が出る', () => {
    const app = sample();
    (app.expo.ios as Record<string, unknown>).bundleIdentifier = OLD_BUNDLE_ID_SAMPLE;
    writeApp(app);
    const r = check();
    expect(r.code).toBe(1);
    expect(r.stderr).toContain('expo.ios.bundleIdentifier');
    expect(r.stderr).toContain(EXPECTED_BUNDLE_ID);
    expect(r.stderr).toContain(OLD_BUNDLE_ID_SAMPLE);
    expect(r.out).not.toContain(SECRET);
  });

  test('道具の bundle id の期待は、configCheck の EXPECTED_BUNDLE_ID と同じ値（片方だけ変わると、ここで落ちる）', () => {
    const script = fs.readFileSync(path.join(root, 'scripts', 'check-app-names.mjs'), 'utf8');
    const declared = /const EXPECTED_BUNDLE_ID = '([^']+)';/.exec(script)?.[1];
    expect(declared).toBe(EXPECTED_BUNDLE_ID);
    expect(declared).toBe('com.llamune.nekoasobi');
    // configCheck の値で作った見本を、道具が通す（見本の 1 文字違いは、上で止まる）
    writeApp(sample());
    expect(check().code).toBe(0);
    expect(check().stdout).toContain(EXPECTED_BUNDLE_ID);
  });

  test('読めない app.json（ファイルがない・JSON でない・中身が空・expo がオブジェクトでない）：落ちずに、理由を出して 1', () => {
    // ファイルがない
    const missing = check();
    expect(missing.code).toBe(1);
    expect(missing.stderr).toContain('app.json を読めない');
    // JSON でない
    writeApp('{ broken');
    const broken = check();
    expect(broken.code).toBe(1);
    expect(broken.stderr).toContain('app.json を読めない');
    expect(broken.stderr).not.toMatch(/\n\s+at /); // 道具の内側の呼び出しの跡を、そのまま見せない
    // null・expo が配列
    writeApp('null');
    expect(check().code).toBe(1);
    writeApp({ expo: [] });
    expect(check().code).toBe(1);
  });

  test('道具の期待は、configCheck の EXPO_NAME・EXPO_SLUG・EXPO_SCHEME と同じ値（片方だけ変わると、ここで落ちる）', () => {
    // configCheck の値で作った見本を、道具が通す
    writeApp(sample());
    expect(check().code).toBe(0);
    // 3 つの値は、どれも nekoasobi（道具の期待と同じ。ずれたら、上の見本が通らない）
    expect([EXPO_NAME, EXPO_SLUG, EXPO_SCHEME]).toEqual(['nekoasobi', 'nekoasobi', 'nekoasobi']);
    // 値が 1 文字でも違えば、道具は止める（何でも通る形ではない）
    for (const key of ['name', 'slug', 'scheme']) {
      const app = sample();
      app.expo[key] = `${EXPO_NAME}x`;
      writeApp(app);
      expect(check().code).toBe(1);
    }
    // 名前を探す場所を引数で変えられる（既定は、スクリプトの 1 つ上）
    const other = fs.mkdtempSync(path.join(os.tmpdir(), 'app-names-other-'));
    try {
      fs.writeFileSync(path.join(other, 'app.json'), JSON.stringify(sample()));
      expect(check(other).code).toBe(0);
    } finally {
      fs.rmSync(other, { recursive: true, force: true });
    }
  });
});

describe('ios-build.sh：組み立ての前に、名前の検査を呼ぶ（行を読む）', () => {
  const text = fs.readFileSync(path.join(root, 'scripts', 'ios-build.sh'), 'utf8');
  const lines = text.split('\n');
  const lineOf = (needle: RegExp) => lines.findIndex((l) => needle.test(l) && !l.trimStart().startsWith('#'));

  test('名前の検査を呼ぶ行が 1 か所あり、診断の検査より前、組み立ての命令（xcodebuild）より前にある', () => {
    expect(text.match(/node scripts\/check-app-names\.mjs/g)).toHaveLength(1);
    const names = lineOf(/node scripts\/check-app-names\.mjs/);
    const probe = lineOf(/node scripts\/check-no-probe\.mjs/);
    const build = lineOf(/run xcodebuild/);
    expect(names).toBeGreaterThan(-1);
    expect(names).toBeLessThan(probe);
    expect(names).toBeLessThan(build);
    // 条件の内側（診断の有無で飛ばされる所）ではなく、どの形でも通る位置：行頭に字下げがない（`if`・`else` の中ではない）
    expect(lines[names]).not.toMatch(/^\s+/);
  });

  test('組み立ての道は、新しい名前（nekoasobi）で、古い名前（CATCHA）は残っていない', () => {
    expect(text).toContain('ios/nekoasobi.xcworkspace');
    expect(text).toContain('-scheme nekoasobi');
    expect(text).toContain('Release-iphoneos/nekoasobi.app');
    expect(text).toContain('ios/build/nekoasobi.xcarchive');
    expect(text).not.toMatch(/CATCHA/i);
  });
});
