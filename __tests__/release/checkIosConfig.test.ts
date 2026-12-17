/**
 * 1.0.0 の U5（NFR1.4・NFR4.4・FR2.1）：`app.json` と `ios/`（git に記録されない 2 ファイル）のそろいの検査
 * （`scripts/check-ios-config.mjs`）と、配る版を作る手順（`scripts/ios-build.sh`）が、その検査を呼ぶこと。
 *
 *   A. 検査を、見本の木で直接走らせる：そろえば通る・1 か所ずらせば止まる（pbxproj の Debug・Release・URL scheme・Google の iosUrlScheme・版・ビルド番号）・`ios/` がない
 *   B. 作る手順が、`device`・`archive` の両方で、組み立て（xcodebuild）の前にこの検査を呼ぶ（`DRY_RUN=1`）。ずれていたら、組み立てに進まない
 *   C. 本物の `ios/` を読む 1 つの確かめ（`ios/` がないときは skip と数える。通ったことにしない）
 * 見本の木は、`apps/catcha/.tmp-git/` の下に作って消す。本物の `.env*`・鍵・クライアント ID は使わない（Google の scheme は、作り物）。
 */
import { spawnSync } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';

import { EXPECTED_BUNDLE_ID } from '../../release/configCheck';
import { appRoot, makeTempTree, removeSandboxes } from './gitSandbox';
import {
  GOOGLE_PLUGIN,
  PBX_REL,
  PLIST_REL,
  SAMPLE_BUILD,
  SAMPLE_GOOGLE_SCHEME,
  SAMPLE_VERSION,
  SAMPLE_GOOGLE_CLIENT_ID,
  pbxprojText,
  plistText,
  sampleAppJson,
  sampleEnvProd,
  writeSampleApp,
} from './iosSampleTree';
import { OLD_BUNDLE_ID_SAMPLE } from './oldBundleIdSample';

const SCRIPT = path.join(appRoot, 'scripts', 'check-ios-config.mjs');
const OTHER_GOOGLE = 'com.googleusercontent.apps.OTHER-SAMPLE-ID-NOT-REAL';

let tree: string;

function check(args: string[] = [tree]) {
  const r = spawnSync('node', [SCRIPT, ...args], {
    cwd: appRoot,
    env: { PATH: process.env.PATH ?? '', HOME: process.env.HOME ?? '' } as unknown as NodeJS.ProcessEnv,
    encoding: 'utf8',
  });
  return { code: r.status, stdout: r.stdout, stderr: r.stderr, out: `${r.stdout}${r.stderr}` };
}

beforeEach(() => {
  tree = makeTempTree('ios-config');
});
afterAll(removeSandboxes);

describe('A. check-ios-config.mjs：app.json と ios/ のそろいを見る', () => {
  test('そろっている（pbxproj の Debug・Release と Info.plist）→ 0。「そろっている」と、bundle id・版・ビルド番号（公開の値）が出る', () => {
    writeSampleApp(tree);
    const r = check();
    expect(r.code).toBe(0);
    expect(r.stdout).toContain('そろっている');
    expect(r.stdout).toContain(EXPECTED_BUNDLE_ID);
    expect(r.stdout).toContain(SAMPLE_VERSION);
    expect(r.stdout).toContain(SAMPLE_BUILD);
    expect(r.stderr).toBe('');
  });

  test('project.pbxproj の Debug だけ古い → 1。ファイルの名前・Debug・期待・今の値が出る。Release は責めない', () => {
    writeSampleApp(tree, { pbx: pbxprojText(OLD_BUNDLE_ID_SAMPLE, EXPECTED_BUNDLE_ID) });
    const r = check();
    expect(r.code).toBe(1);
    expect(r.stderr).toContain(PBX_REL);
    expect(r.stderr).toContain('Debug の PRODUCT_BUNDLE_IDENTIFIER');
    expect(r.stderr).toContain(EXPECTED_BUNDLE_ID);
    expect(r.stderr).toContain(OLD_BUNDLE_ID_SAMPLE);
    expect(r.stderr).not.toContain('Release の PRODUCT_BUNDLE_IDENTIFIER');
    expect(r.stderr).toContain('1 件のずれ');
  });

  test('project.pbxproj の Release だけ古い → 1。Release が責められ、Debug は責められない', () => {
    writeSampleApp(tree, { pbx: pbxprojText(EXPECTED_BUNDLE_ID, OLD_BUNDLE_ID_SAMPLE) });
    const r = check();
    expect(r.code).toBe(1);
    expect(r.stderr).toContain('Release の PRODUCT_BUNDLE_IDENTIFIER');
    expect(r.stderr).not.toContain('Debug の PRODUCT_BUNDLE_IDENTIFIER');
    expect(r.stderr).toContain('1 件のずれ');
  });

  test('project.pbxproj に、Debug または Release の PRODUCT_BUNDLE_IDENTIFIER がない → 1（ないのを、通さない）', () => {
    writeSampleApp(tree, { pbx: pbxprojText(null, EXPECTED_BUNDLE_ID) });
    const noDebug = check();
    expect(noDebug.code).toBe(1);
    expect(noDebug.stderr).toContain('Debug の PRODUCT_BUNDLE_IDENTIFIER が見つからない');
    writeSampleApp(tree, { pbx: pbxprojText(EXPECTED_BUNDLE_ID, null) });
    const noRelease = check();
    expect(noRelease.code).toBe(1);
    expect(noRelease.stderr).toContain('Release の PRODUCT_BUNDLE_IDENTIFIER が見つからない');
    writeSampleApp(tree, { pbx: '// 空の project\n' });
    expect(check().code).toBe(1);
  });

  test('Info.plist の URL scheme が古い bundle id のまま → 1。bundle id がない知らせと、知らない scheme が残っている知らせの両方が出る', () => {
    writeSampleApp(tree, { plist: plistText({ schemes: [['nekoasobi', OLD_BUNDLE_ID_SAMPLE], [SAMPLE_GOOGLE_SCHEME]] }) });
    const r = check();
    expect(r.code).toBe(1);
    expect(r.stderr).toContain(PLIST_REL);
    expect(r.stderr).toContain('URL scheme の中に、bundle id');
    expect(r.stderr).toContain('知らない URL scheme が残っている');
    expect(r.stderr).toContain(OLD_BUNDLE_ID_SAMPLE);
  });

  test('新しい bundle id の scheme があっても、古い scheme も残っていれば → 1（古い値が残った形を通さない）', () => {
    writeSampleApp(tree, { plist: plistText({ schemes: [['nekoasobi', EXPECTED_BUNDLE_ID, OLD_BUNDLE_ID_SAMPLE], [SAMPLE_GOOGLE_SCHEME]] }) });
    const r = check();
    expect(r.code).toBe(1);
    expect(r.stderr).toContain('知らない URL scheme が残っている');
    expect(r.stderr).not.toContain('URL scheme の中に、bundle id');
    expect(r.stderr).toContain('1 件のずれ');
  });

  test('app.json の bundle id だけが違う → 1。pbxproj の Debug・Release と、Info.plist の 3 か所がずれとして出る', () => {
    writeSampleApp(tree, { app: sampleAppJson((e) => (e.ios.bundleIdentifier = 'com.example.other')) });
    const r = check();
    expect(r.code).toBe(1);
    expect(r.stderr).toContain('Debug の PRODUCT_BUNDLE_IDENTIFIER');
    expect(r.stderr).toContain('Release の PRODUCT_BUNDLE_IDENTIFIER');
    expect(r.stderr).toContain('URL scheme の中に、bundle id');
    expect(r.stderr).toContain('com.example.other');
  });

  test('app.json の Google の iosUrlScheme が、Info.plist の URL scheme の中にない → 1。値は出さない（伏せる）', () => {
    writeSampleApp(tree, { app: sampleAppJson((e) => (e.plugins[1] = [GOOGLE_PLUGIN, { iosUrlScheme: OTHER_GOOGLE }])) });
    const r = check();
    expect(r.code).toBe(1);
    expect(r.stderr).toContain('app.json の Google の iosUrlScheme（値は伏せる）がない');
    // Info.plist の古い Google の scheme は、知らない scheme として残る。どちらの値も、画面に出さない
    expect(r.stderr).toContain('知らない URL scheme が残っている');
    expect(r.out).not.toContain(SAMPLE_GOOGLE_SCHEME);
    expect(r.out).not.toContain(OTHER_GOOGLE);
    expect(r.out).not.toContain('SAMPLE-CLIENT-ID');
  });

  test('app.json に Google の部品の iosUrlScheme がない・文字でない → 1（そろいを見られないので、通さない）', () => {
    writeSampleApp(tree, { app: sampleAppJson((e) => (e.plugins = ['expo-router'])) });
    const none = check();
    expect(none.code).toBe(1);
    expect(none.stderr).toContain('iosUrlScheme');
    writeSampleApp(tree, { app: sampleAppJson((e) => (e.plugins[1] = [GOOGLE_PLUGIN, { iosUrlScheme: 5 }])) });
    expect(check().code).toBe(1);
  });

  test('Info.plist の CFBundleVersion が、ios.buildNumber とずれる → 1。期待と今の値が出る', () => {
    writeSampleApp(tree, { plist: plistText({ buildVersion: '48' }) });
    const r = check();
    expect(r.code).toBe(1);
    expect(r.stderr).toContain('CFBundleVersion');
    expect(r.stderr).toContain(`「${SAMPLE_BUILD}」`);
    expect(r.stderr).toContain('「48」');
    expect(r.stderr).toContain('1 件のずれ');
  });

  test('Info.plist の CFBundleShortVersionString が、version とずれる → 1。期待と今の値が出る', () => {
    writeSampleApp(tree, { plist: plistText({ shortVersion: '0.4.0' }) });
    const r = check();
    expect(r.code).toBe(1);
    expect(r.stderr).toContain('CFBundleShortVersionString');
    expect(r.stderr).toContain(`「${SAMPLE_VERSION}」`);
    expect(r.stderr).toContain('「0.4.0」');
    expect(r.stderr).toContain('1 件のずれ');
  });

  test('版・ビルド番号が $(…) の形 → 1（決まった文字でないので、ずれとして止める）。項目がない場合も 1', () => {
    writeSampleApp(tree, { plist: plistText({ buildVersion: '$(CURRENT_PROJECT_VERSION)', shortVersion: '$(MARKETING_VERSION)' }) });
    const r = check();
    expect(r.code).toBe(1);
    expect(r.stderr).toContain('CFBundleVersion が変数の形');
    expect(r.stderr).toContain('CFBundleShortVersionString が変数の形');
    expect(r.stderr).toContain('2 件のずれ');
    writeSampleApp(tree, { plist: plistText({ buildVersion: null, shortVersion: null }) });
    const missing = check();
    expect(missing.code).toBe(1);
    expect(missing.stderr).toContain('CFBundleVersion が見つからない');
    expect(missing.stderr).toContain('CFBundleShortVersionString が見つからない');
  });

  test('ios/ がない → 1。「ios/ が見つからない」と、2 つのファイルの道が出る。落ちない。1 つだけない場合も 1', () => {
    fs.writeFileSync(path.join(tree, 'app.json'), JSON.stringify(sampleAppJson()));
    const none = check();
    expect(none.code).toBe(1);
    expect(none.stderr).toContain('ios/ が見つからない');
    expect(none.stderr).toContain(PBX_REL);
    expect(none.stderr).toContain(PLIST_REL);
    expect(none.stderr).not.toMatch(/\n\s+at /);
    writeSampleApp(tree);
    fs.rmSync(path.join(tree, PLIST_REL));
    const onlyPbx = check();
    expect(onlyPbx.code).toBe(1);
    expect(onlyPbx.stderr).toContain(`ios/ が見つからない（読めない）：${PLIST_REL}`);
    expect(onlyPbx.stderr).not.toContain(`読めない）：${PBX_REL}`);
  });

  test('読めない app.json（ファイルがない・JSON でない・expo がオブジェクトでない）→ 1。落ちずに、理由を出す', () => {
    const missing = check();
    expect(missing.code).toBe(1);
    expect(missing.stderr).toContain('app.json を読めない');
    fs.writeFileSync(path.join(tree, 'app.json'), '{ broken');
    const broken = check();
    expect(broken.code).toBe(1);
    expect(broken.stderr).toContain('app.json を読めない');
    expect(broken.stderr).not.toMatch(/\n\s+at /);
    fs.writeFileSync(path.join(tree, 'app.json'), JSON.stringify({ expo: [] }));
    expect(check().code).toBe(1);
  });

  test('app.json の name・bundle id・版・ビルド番号が、文字でない・空 → 1（ずれと同じに止める）', () => {
    for (const edit of [
      (e: Record<string, any>) => delete e.version,
      (e: Record<string, any>) => (e.ios.buildNumber = 49),
      (e: Record<string, any>) => delete e.ios.bundleIdentifier,
      (e: Record<string, any>) => (e.name = ''),
    ]) {
      writeSampleApp(tree, { app: sampleAppJson(edit) });
      const r = check();
      expect(r.code).toBe(1);
      expect(r.stderr).toContain('app.json：');
    }
  });

  test('調べる場所を引数で替えられる。引数が多いのは、使い方の誤り（2）', () => {
    writeSampleApp(tree);
    expect(check([tree]).code).toBe(0);
    const usage = check([tree, 'extra']);
    expect(usage.code).toBe(2);
    expect(usage.stderr).toContain('使い方');
  });

  test('いろいろなずれがあっても、全部を 1 度に出す（件数が合う）。値の秘密の形は出さない', () => {
    writeSampleApp(tree, {
      pbx: pbxprojText(OLD_BUNDLE_ID_SAMPLE, OLD_BUNDLE_ID_SAMPLE),
      plist: plistText({ schemes: [['nekoasobi', OLD_BUNDLE_ID_SAMPLE], [SAMPLE_GOOGLE_SCHEME]], buildVersion: '1', shortVersion: '0.1.0' }),
    });
    const r = check();
    expect(r.code).toBe(1);
    // pbxproj 2 件 + Info.plist（bundle id の scheme がない・知らない scheme・ビルド番号・版）4 件
    expect(r.stderr).toContain('6 件のずれ');
  });
});

/** 作る手順を動かす木：`ios-build.sh` と、それが呼ぶ検査を写し、見本の `app.json`・`ios/`・`.env.prod.local`・測りの条件を置く。 */
function setUpBuildTree(): string {
  const dir = makeTempTree('ios-build');
  fs.mkdirSync(path.join(dir, 'scripts'));
  for (const name of ['ios-build.sh', 'check-no-probe.mjs', 'check-no-measure.mjs', 'check-app-names.mjs', 'check-no-temp-danger.mjs', 'check-ios-config.mjs', 'check-google-client.mjs']) {
    fs.copyFileSync(path.join(appRoot, 'scripts', name), path.join(dir, 'scripts', name));
  }
  writeSampleApp(dir);
  fs.mkdirSync(path.join(dir, 'src', 'prey'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'src', 'prey', 'measureCondition.ts'), 'export const MEASURE_CONDITION: unknown = null;\n');
  fs.writeFileSync(path.join(dir, '.env.prod.local'), sampleEnvProd());
  return dir;
}

describe('B. ios-build.sh：組み立ての前に、ios/ のそろいの検査を呼ぶ', () => {
  const DEVICE = { DEVICE_ID: 'DEVICECTL-ID', DEVICE_UDID: 'UDID-0000' };
  let build: string;

  function runBuild(args: string[], extra: Record<string, string> = {}) {
    const r = spawnSync('bash', ['scripts/ios-build.sh', ...args], {
      cwd: build,
      env: { PATH: process.env.PATH ?? '', HOME: process.env.HOME ?? '', DRY_RUN: '1', ...extra } as unknown as NodeJS.ProcessEnv,
      encoding: 'utf8',
    });
    return { code: r.status, stdout: r.stdout, stderr: r.stderr, out: `${r.stdout}${r.stderr}` };
  }
  const lines = (s: string) => s.split('\n');
  const at = (s: string, needle: string) => lines(s).findIndex((l) => l.includes(needle));

  beforeEach(() => {
    build = setUpBuildTree();
  });

  test('手順の文を読む：検査を呼ぶ行が 1 か所で、名前の検査のあと・診断の検査より前・組み立ての命令より前にあり、字下げがない（どの形でも通る）', () => {
    const text = fs.readFileSync(path.join(appRoot, 'scripts', 'ios-build.sh'), 'utf8');
    const rows = text.split('\n');
    const lineOf = (needle: RegExp) => rows.findIndex((l) => needle.test(l) && !l.trimStart().startsWith('#'));
    expect(text.match(/node scripts\/check-ios-config\.mjs/g)).toHaveLength(1);
    const names = lineOf(/node scripts\/check-app-names\.mjs/);
    const iosConfig = lineOf(/node scripts\/check-ios-config\.mjs/);
    const probe = lineOf(/node scripts\/check-no-probe\.mjs/);
    const xcodebuild = lineOf(/run xcodebuild/);
    expect(iosConfig).toBeGreaterThan(names);
    expect(iosConfig).toBeLessThan(probe);
    expect(iosConfig).toBeLessThan(xcodebuild);
    expect(rows[iosConfig]).not.toMatch(/^\s+/); // if・else の中ではない
    expect(rows[iosConfig]).not.toMatch(/\brun\b/); // run で包まない（DRY_RUN でも読む）
  });

  test.each<[string, Record<string, string>]>([
    ['archive', {}],
    ['device', DEVICE],
    ['device --probe', DEVICE],
  ])('%s：検査が通り、組み立ての前に「ios の設定：そろっている」が出る。終わりの番号は 0', (form, extra) => {
    const r = runBuild(form.split(' '), extra);
    expect(r.code).toBe(0);
    const names = at(r.stdout, '名前：そろっている');
    const iosConfig = at(r.stdout, 'ios の設定：そろっている');
    const xcodebuild = at(r.stdout, '[DRY_RUN] xcodebuild');
    expect(names).toBeGreaterThanOrEqual(0);
    expect(iosConfig).toBeGreaterThan(names);
    expect(iosConfig).toBeLessThan(xcodebuild);
  });

  test.each<[string, Record<string, string>]>([
    ['archive', {}],
    ['device', DEVICE],
    ['device --probe', DEVICE],
  ])('%s：ios/ がずれている（pbxproj の Release が古い）と、1 で止まり、組み立て（xcodebuild）にも、端末への入れ込みにも進まない', (form, extra) => {
    writeSampleApp(build, { pbx: pbxprojText(EXPECTED_BUNDLE_ID, OLD_BUNDLE_ID_SAMPLE) });
    const r = runBuild(form.split(' '), extra);
    expect(r.code).toBe(1);
    expect(r.stderr).toContain('Release の PRODUCT_BUNDLE_IDENTIFIER');
    expect(r.stdout).not.toContain('[DRY_RUN]');
    expect(r.stdout).not.toContain('診断：');
  });

  test.each<[string, Record<string, string>]>([
    ['archive', {}],
    ['device', DEVICE],
  ])('%s：ios/ がない → 1 で止まる（DRY_RUN=1 でも、通さない）', (form, extra) => {
    fs.rmSync(path.join(build, 'ios'), { recursive: true });
    const r = runBuild(form.split(' '), extra);
    expect(r.code).toBe(1);
    expect(r.stderr).toContain('ios/ が見つからない');
    expect(r.stdout).not.toContain('[DRY_RUN]');
  });

  test('app.json が古い bundle id に戻ると、名前の検査が先に止まる（ios/ の検査には進まない）', () => {
    writeSampleApp(build, { app: sampleAppJson((e) => (e.ios.bundleIdentifier = OLD_BUNDLE_ID_SAMPLE)) });
    const r = runBuild(['archive']);
    expect(r.code).toBe(1);
    // 名前の検査が先に止まるので、ios/ の検査には進まない
    expect(r.stderr).toContain('expo.ios.bundleIdentifier');
    expect(r.stdout).not.toContain('ios の設定');
  });
});

describe('C. 本物の ios/ を読む（ios/ は git に記録されない。ないとき skip と数え、通ったことにしない）', () => {
  const realPlist = path.join(appRoot, PLIST_REL);
  const realPbx = path.join(appRoot, PBX_REL);
  const present = fs.existsSync(realPlist) && fs.existsSync(realPbx);
  const maybe = present ? test : test.skip;

  maybe('本物の app.json と ios/ の 2 ファイルが、そろっている（Google の iosUrlScheme も、本人が入れた値でそろっている）', () => {
    const r = spawnSync('node', [SCRIPT], { cwd: appRoot, encoding: 'utf8', env: { PATH: process.env.PATH ?? '', HOME: process.env.HOME ?? '' } as unknown as NodeJS.ProcessEnv });
    expect({ code: r.status, err: r.stderr }).toEqual({ code: 0, err: '' });
    expect(r.stdout).toContain('そろっている');
  });

  maybe('本物の ios/ の 2 ファイルに、古い bundle id の文字が残っていない（NFR1.3）', () => {
    for (const file of [realPlist, realPbx]) {
      expect({ file: path.basename(file), has: fs.readFileSync(file, 'utf8').includes(OLD_BUNDLE_ID_SAMPLE) }).toEqual({ file: path.basename(file), has: false });
    }
  });
});
