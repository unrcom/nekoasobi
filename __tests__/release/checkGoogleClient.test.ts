/**
 * 1.0.0 の U5（コードの確認 R-01(2)・NFR1.2）：環境ファイルの `EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID` から作った URL scheme が、
 * `app.json` の Google の `iosUrlScheme` と同じかを見る検査（`scripts/check-google-client.mjs`）と、配る版を作る手順（`scripts/ios-build.sh`）が、
 * `.env.prod.local` を読んだあとで、その検査を呼ぶこと。
 *   A. 検査を、見本の木で直接走らせる：同じ → 通る・違う・空・ない・形が違う・`app.json` に scheme がない → 止まる。**どの場合も、偽の値が出力に出ない**
 *   B. 作る手順が、`device`・`archive`・`device --probe` のどれでも呼ぶ（`DRY_RUN=1`）。合わなければ、組み立て（xcodebuild）に進まない
 * 値は全部、偽の値（`SAMPLE-…NOT-REAL`・`OTHER-…NOT-REAL`）。本物の `app.json`・`ios/`・`.env*` は読まない。見本の木は `apps/catcha/.tmp-git/` の下に作って消す。
 */
import { spawnSync } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';

import { appRoot, makeTempTree, removeSandboxes } from './gitSandbox';
import { GOOGLE_PLUGIN, SAMPLE_GOOGLE_CLIENT_ID, SAMPLE_GOOGLE_SCHEME, sampleAppJson, sampleEnvProd, writeSampleApp } from './iosSampleTree';

const SCRIPT = path.join(appRoot, 'scripts', 'check-google-client.mjs');
const OTHER_ID = 'OTHER-CLIENT-ID-NOT-REAL.apps.googleusercontent.com';
const ENV_NAME = 'EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID';
/** 出力に出てはいけない、偽の値の断片（クライアント ID の頭の部分と、scheme の頭） */
const LEAK_PARTS = ['SAMPLE-CLIENT-ID', 'OTHER-CLIENT-ID', 'com.googleusercontent.apps', 'apps.googleusercontent.com'];

let tree: string;

function check(env: Record<string, string>, args: string[] = [tree]) {
  const r = spawnSync('node', [SCRIPT, ...args], {
    cwd: appRoot,
    env: { PATH: process.env.PATH ?? '', HOME: process.env.HOME ?? '', ...env } as unknown as NodeJS.ProcessEnv,
    encoding: 'utf8',
  });
  return { code: r.status, stdout: r.stdout, stderr: r.stderr, out: `${r.stdout}${r.stderr}` };
}
const noLeak = (out: string) => {
  for (const part of LEAK_PARTS) expect({ part, has: out.includes(part) }).toEqual({ part, has: false });
};

beforeEach(() => {
  tree = makeTempTree('google-client');
});
afterAll(removeSandboxes);

describe('A. check-google-client.mjs：環境ファイルのクライアント ID と app.json の iosUrlScheme を見る', () => {
  test('同じ（クライアント ID から作った scheme ＝ iosUrlScheme）→ 0。「合っている」。値は出さない', () => {
    writeSampleApp(tree);
    const r = check({ [ENV_NAME]: SAMPLE_GOOGLE_CLIENT_ID });
    expect(r.code).toBe(0);
    expect(r.stdout).toContain('合っている');
    expect(r.stderr).toBe('');
    noLeak(r.out);
  });

  test('違う（環境ファイルだけ新しいクライアント）→ 1。「違う」と、3 か所をそろえることだけを書き、値は出さない', () => {
    writeSampleApp(tree);
    const r = check({ [ENV_NAME]: OTHER_ID });
    expect(r.code).toBe(1);
    expect(r.stderr).toContain('iosUrlScheme と違う');
    expect(r.stderr).toContain('3 か所');
    noLeak(r.out);
  });

  test('逆向きに違う（app.json の iosUrlScheme だけ新しい）→ 1。値は出さない', () => {
    writeSampleApp(tree, { app: sampleAppJson((e) => (e.plugins[1] = [GOOGLE_PLUGIN, { iosUrlScheme: 'com.googleusercontent.apps.OTHER-CLIENT-ID-NOT-REAL' }])) });
    const r = check({ [ENV_NAME]: SAMPLE_GOOGLE_CLIENT_ID });
    expect(r.code).toBe(1);
    expect(r.stderr).toContain('iosUrlScheme と違う');
    noLeak(r.out);
  });

  test('空の文字・環境変数がない → 1（空を通さない）。「空」と書く', () => {
    writeSampleApp(tree);
    const empty = check({ [ENV_NAME]: '' });
    expect(empty.code).toBe(1);
    expect(empty.stderr).toContain('空');
    const missing = check({});
    expect(missing.code).toBe(1);
    expect(missing.stderr).toContain('空');
    noLeak(`${empty.out}${missing.out}`);
  });

  test.each([
    ['ドメインがない', 'SAMPLE-CLIENT-ID-NOT-REAL'],
    ['ドメインが違う', 'SAMPLE-CLIENT-ID-NOT-REAL.example.com'],
    ['ドメインのあとに続きがある', `${SAMPLE_GOOGLE_CLIENT_ID}.evil`],
    ['前に空白がある', ` ${SAMPLE_GOOGLE_CLIENT_ID}`],
    ['頭の部分が空', '.apps.googleusercontent.com'],
    ['頭の部分に . が入る', 'SAMPLE.CLIENT.apps.googleusercontent.com'],
    ['使えない文字が入る', 'SAMPLE CLIENT.apps.googleusercontent.com'],
    ['scheme の形のまま', SAMPLE_GOOGLE_SCHEME],
  ])('形が違う（%s）→ 1。「形が違う」と書き、値は出さない', (_label, value) => {
    writeSampleApp(tree);
    const r = check({ [ENV_NAME]: value });
    expect(r.code).toBe(1);
    expect(r.stderr).toContain('形が違う');
    noLeak(r.out);
  });

  test('app.json の Google の部品がない・iosUrlScheme が文字でない・空 → 1（比べられないので、通さない）', () => {
    for (const edit of [
      (e: Record<string, any>) => (e.plugins = ['expo-router']),
      (e: Record<string, any>) => (e.plugins[1] = [GOOGLE_PLUGIN, { iosUrlScheme: 5 }]),
      (e: Record<string, any>) => (e.plugins[1] = [GOOGLE_PLUGIN, { iosUrlScheme: '' }]),
    ]) {
      writeSampleApp(tree, { app: sampleAppJson(edit) });
      const r = check({ [ENV_NAME]: SAMPLE_GOOGLE_CLIENT_ID });
      expect(r.code).toBe(1);
      expect(r.stderr).toContain('iosUrlScheme が文字で書かれていない');
      noLeak(r.out);
    }
  });

  test('app.json の iosUrlScheme が、頭（com.googleusercontent.apps.）なしの文字 → 1（頭を補って通さない）', () => {
    writeSampleApp(tree, { app: sampleAppJson((e) => (e.plugins[1] = [GOOGLE_PLUGIN, { iosUrlScheme: 'SAMPLE-CLIENT-ID-NOT-REAL' }])) });
    const r = check({ [ENV_NAME]: SAMPLE_GOOGLE_CLIENT_ID });
    expect(r.code).toBe(1);
    noLeak(r.out);
  });

  test('読めない app.json（ない・JSON でない）→ 1。落ちずに理由を出す。引数が多いのは 2', () => {
    const missing = check({ [ENV_NAME]: SAMPLE_GOOGLE_CLIENT_ID });
    expect(missing.code).toBe(1);
    expect(missing.stderr).toContain('app.json を読めない');
    fs.writeFileSync(path.join(tree, 'app.json'), '{ broken');
    const broken = check({ [ENV_NAME]: SAMPLE_GOOGLE_CLIENT_ID });
    expect(broken.code).toBe(1);
    expect(broken.stderr).not.toMatch(/\n\s+at /);
    const usage = check({}, [tree, 'extra']);
    expect(usage.code).toBe(2);
  });

  test('この検査は、.env のファイルを開かない：調べる場所に .env.prod.local があっても、環境変数だけを見る', () => {
    writeSampleApp(tree);
    fs.writeFileSync(path.join(tree, '.env.prod.local'), sampleEnvProd());
    // ファイルには合う値があるが、環境変数が空なら止まる（ファイルを読んで通ることはない）
    expect(check({ [ENV_NAME]: '' }).code).toBe(1);
    expect(check({}).code).toBe(1);
  });
});

/** 作る手順を動かす木：`ios-build.sh` と、それが呼ぶ検査を写し、見本の `app.json`・`ios/`・`.env.prod.local`・測りの条件を置く。 */
function setUpBuildTree(envText: string): string {
  const dir = makeTempTree('google-build');
  fs.mkdirSync(path.join(dir, 'scripts'));
  for (const name of ['ios-build.sh', 'check-no-probe.mjs', 'check-no-measure.mjs', 'check-app-names.mjs', 'check-no-temp-danger.mjs', 'check-ios-config.mjs', 'check-google-client.mjs']) {
    fs.copyFileSync(path.join(appRoot, 'scripts', name), path.join(dir, 'scripts', name));
  }
  writeSampleApp(dir);
  fs.mkdirSync(path.join(dir, 'src', 'prey'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'src', 'prey', 'measureCondition.ts'), 'export const MEASURE_CONDITION: unknown = null;\n');
  fs.writeFileSync(path.join(dir, '.env.prod.local'), envText);
  return dir;
}

describe('B. ios-build.sh：.env.prod.local を読んだあとで、Google のクライアント ID の検査を呼ぶ', () => {
  const DEVICE = { DEVICE_ID: 'DEVICECTL-ID', DEVICE_UDID: 'UDID-0000' };

  function runBuild(dir: string, args: string[], extra: Record<string, string> = {}) {
    const r = spawnSync('bash', ['scripts/ios-build.sh', ...args], {
      cwd: dir,
      env: { PATH: process.env.PATH ?? '', HOME: process.env.HOME ?? '', DRY_RUN: '1', ...extra } as unknown as NodeJS.ProcessEnv,
      encoding: 'utf8',
    });
    return { code: r.status, stdout: r.stdout, stderr: r.stderr, out: `${r.stdout}${r.stderr}` };
  }
  const at = (s: string, needle: string) => s.split('\n').findIndex((l) => l.includes(needle));

  test('手順の文を読む：検査を呼ぶ行が 1 か所で、.env.prod.local を読む行のあと・ios の検査のあと・診断の検査より前・組み立てより前。字下げなし・run で包まない', () => {
    const text = fs.readFileSync(path.join(appRoot, 'scripts', 'ios-build.sh'), 'utf8');
    const rows = text.split('\n');
    const lineOf = (needle: RegExp) => rows.findIndex((l) => needle.test(l) && !l.trimStart().startsWith('#'));
    expect(text.match(/node scripts\/check-google-client\.mjs/g)).toHaveLength(1);
    const source = lineOf(/^\. \.\/\.env\.prod\.local/);
    const ios = lineOf(/node scripts\/check-ios-config\.mjs/);
    const google = lineOf(/node scripts\/check-google-client\.mjs/);
    const probe = lineOf(/node scripts\/check-no-probe\.mjs/);
    const build = lineOf(/run xcodebuild/);
    expect(source).toBeGreaterThan(-1);
    expect(google).toBeGreaterThan(source);
    expect(google).toBeGreaterThan(ios);
    expect(google).toBeLessThan(probe);
    expect(google).toBeLessThan(build);
    expect(rows[google]).not.toMatch(/^\s+/);
    expect(rows[google]).not.toMatch(/\brun\b/);
  });

  test.each<[string, Record<string, string>]>([
    ['archive', {}],
    ['device', DEVICE],
    ['device --probe', DEVICE],
  ])('%s：合っていれば、組み立ての前に「Google のクライアント ID：…合っている」が出る。終わりの番号は 0', (form, extra) => {
    const dir = setUpBuildTree(sampleEnvProd());
    const r = runBuild(dir, form.split(' '), extra);
    expect(r.code).toBe(0);
    const ios = at(r.stdout, 'ios の設定：そろっている');
    const google = at(r.stdout, 'Google のクライアント ID：');
    const xcodebuild = at(r.stdout, '[DRY_RUN] xcodebuild');
    expect(google).toBeGreaterThan(ios);
    expect(google).toBeLessThan(xcodebuild);
    noLeak(r.out);
  });

  test.each<[string, string, Record<string, string>, string]>([
    ['archive', '違う', {}, `EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID=${OTHER_ID}\n`],
    ['device', '違う', DEVICE, `EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID=${OTHER_ID}\n`],
    ['device --probe', '違う', DEVICE, `EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID=${OTHER_ID}\n`],
    ['archive', '空', {}, 'EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID=\n'],
    ['device', '空', DEVICE, 'EXPO_PUBLIC_SUPABASE_URL=https://example.invalid\n'],
    ['archive', '形が違う', {}, 'EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID=not-a-client-id\n'],
    ['device', '形が違う', DEVICE, 'EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID=not-a-client-id\n'],
  ])('%s：環境ファイルが「%s」の形なら、1 で止まり、組み立て・端末への入れ込みに進まない。値は出さない', (form, word, extra, envText) => {
    const dir = setUpBuildTree(envText);
    const r = runBuild(dir, form.split(' '), extra);
    expect(r.code).toBe(1);
    expect(r.stderr).toContain(word);
    expect(r.stdout).not.toContain('[DRY_RUN]');
    expect(r.stdout).not.toContain('診断：');
    noLeak(r.out);
  });
});
