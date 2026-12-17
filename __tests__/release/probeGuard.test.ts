/**
 * 向きの診断（確かめ用）を、配る物に入れない守り（Step 25。Build and Test の戻り 1）。
 * 検査の関数を置くだけでは、作る手順で呼ばれなければ防げない。ここでは、作る手順（`scripts/ios-build.sh`）と、
 * 検査（`scripts/check-no-probe.mjs`）を、本物のまま動かして確かめる（`DRY_RUN=1`：打つ命令を出すだけで、何も作らない・消さない）。
 * 試す場所は、本物のスクリプトを写した一時の場所。本物の `.env*`・秘密には触れない。
 */
import { spawnSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import { sampleAppJson, sampleEnvProd, writeSampleApp } from './iosSampleTree';

const root = path.resolve(__dirname, '../..');
const NAME = 'EXPO_PUBLIC_ORIENTATION_PROBE';
const SOUND_NAME = 'EXPO_PUBLIC_SOUND_PROBE';
const SECRET = 'VALUE-THAT-MUST-NOT-APPEAR-123';

let tree: string;

/** 名前の検査（check-app-names.mjs）と、ios/ のそろいの検査（check-ios-config.mjs。1.0.0 の U5）が通る、小さな app.json の見本（`ios/` の見本と、そろっている）。 */
const goodAppJson = () => sampleAppJson();

function setUpTree(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'probe-guard-'));
  fs.mkdirSync(path.join(dir, 'scripts'));
  // check-no-measure.mjs（U2。測りの条件の守り）も、ios-build.sh が呼ぶので写す。測りの条件は入っていない（null）形の物を置く
  // check-app-names.mjs（U8。名前の検査）も、ios-build.sh が呼ぶので写す。見る app.json は、名前の決まりに合う小さな見本（本物の app.json は読まない）
  // check-no-temp-danger.mjs（1.0.0 の U1。確かめ画面の危ない部品の検査）も、ios-build.sh が呼ぶので写す（DRY_RUN では、命令を出すだけで、中身は読まない）
  // check-ios-config.mjs（1.0.0 の U5。ios/ と app.json のそろいの検査）も、ios-build.sh が呼ぶので写す。DRY_RUN でも読むので、見本の ios/（pbxproj・Info.plist）を置く
  for (const name of ['ios-build.sh', 'check-no-probe.mjs', 'check-no-measure.mjs', 'check-app-names.mjs', 'check-no-temp-danger.mjs', 'check-ios-config.mjs', 'check-google-client.mjs']) {
    fs.copyFileSync(path.join(root, 'scripts', name), path.join(dir, 'scripts', name));
  }
  writeSampleApp(dir);
  fs.mkdirSync(path.join(dir, 'src', 'prey'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'src', 'prey', 'measureCondition.ts'), 'export const MEASURE_CONDITION: unknown = null;\n');
  fs.writeFileSync(path.join(dir, '.env.prod.local'), sampleEnvProd());
  return dir;
}

/** 診断の変数を持たない、まっさらな環境（PATH だけ）で動かす。`extra` で足す */
function run(command: string, args: string[], extra: Record<string, string> = {}) {
  const result = spawnSync(command, args, {
    cwd: tree,
    env: { PATH: process.env.PATH ?? '', HOME: process.env.HOME ?? '', DRY_RUN: '1', ...extra } as unknown as NodeJS.ProcessEnv,
    encoding: 'utf8',
  });
  return { code: result.status, out: `${result.stdout}${result.stderr}`, stdout: result.stdout, stderr: result.stderr };
}
const build = (args: string[], extra: Record<string, string> = {}) => run('bash', ['scripts/ios-build.sh', ...args], extra);
const check = (extra: Record<string, string> = {}, dir?: string) => run('node', ['scripts/check-no-probe.mjs', ...(dir ? [dir] : [])], extra);
const DEVICE = { DEVICE_ID: 'DEVICECTL-ID', DEVICE_UDID: 'UDID-0000' };

beforeEach(() => {
  tree = setUpTree();
});
afterEach(() => {
  fs.rmSync(tree, { recursive: true, force: true });
});

describe('check-no-probe.mjs：診断が立っていたら止まる', () => {
  test('どこにも立っていない → 0。「診断：なし」', () => {
    const r = check();
    expect(r.code).toBe(0);
    expect(r.stdout).toContain('診断：なし');
  });

  test('環境変数に立っている → 1。「環境変数」と書く。値は出さない', () => {
    const r = check({ [NAME]: SECRET });
    expect(r.code).toBe(1);
    expect(r.stderr).toContain('環境変数');
    expect(r.out).not.toContain(SECRET);
  });

  test('環境変数が空の文字 → 立っていないのと同じ（0）', () => {
    expect(check({ [NAME]: '' }).code).toBe(0);
  });

  test.each(['.env', '.env.local', '.env.prod.local'])('%s に書いてある → 1。ファイルの名前を書く。値は出さない', (file) => {
    fs.writeFileSync(path.join(tree, file), `OTHER=1\n${NAME}=${SECRET}\n`);
    const r = check();
    expect(r.code).toBe(1);
    expect(r.stderr).toContain(file);
    expect(r.out).not.toContain(SECRET);
  });

  test('export 付きの書き方も見つける', () => {
    fs.writeFileSync(path.join(tree, '.env.local'), `export ${NAME}=1\n`);
    expect(check().code).toBe(1);
  });

  test('コメントにしてある行・名前だけで値のない行・別の名前は、立っているとは見なさない', () => {
    fs.writeFileSync(path.join(tree, '.env'), `# ${NAME}=1\n${NAME}=\nEXPO_PUBLIC_ORIENTATION_PROBE_OTHER=1\n`);
    expect(check().code).toBe(0);
  });

  test('調べる場所は引数で決められる（既定は、スクリプトの 1 つ上）', () => {
    const other = fs.mkdtempSync(path.join(os.tmpdir(), 'probe-guard-other-'));
    try {
      fs.writeFileSync(path.join(other, '.env'), `${NAME}=1\n`);
      expect(check({}, other).code).toBe(1);
      expect(check().code).toBe(0);
    } finally {
      fs.rmSync(other, { recursive: true, force: true });
    }
  });
});

describe('ios-build.sh：配る物を作る手順が、検査を呼ぶ（DRY_RUN=1）', () => {
  test('archive：診断が立っていなければ進み、アーカイブの命令を出し、「診断：なし」と言う。診断の変数は渡らない', () => {
    const r = build(['archive']);
    expect(r.code).toBe(0);
    expect(r.stdout).toContain('[DRY_RUN] xcodebuild archive');
    expect(r.stdout).toContain('診断：なし');
    expect(r.stdout).not.toContain('診断：あり');
  });

  test('archive：環境変数に診断が立っていたら、ビルドの命令を出す前に止まる（検査に呼ばれている）', () => {
    const r = build(['archive'], { [NAME]: '1' });
    expect(r.code).toBe(1);
    expect(r.stderr).toContain('診断が入る作り方になっている');
    expect(r.stdout).not.toContain('xcodebuild');
  });

  test('archive：.env.prod.local に診断が書いてあっても止まる（本物の接続先のファイルを読んだあとでも見つかる）', () => {
    fs.appendFileSync(path.join(tree, '.env.prod.local'), `${NAME}=1\n`);
    const r = build(['archive']);
    expect(r.code).toBe(1);
    expect(r.stdout).not.toContain('xcodebuild');
  });

  test('archive に --probe は付けられない（使い方を出して止まる）', () => {
    const r = build(['archive', '--probe']);
    expect(r.code).toBe(2);
    expect(r.stdout).not.toContain('xcodebuild');
  });

  test('device（診断なし）：診断が立っていたら止まる。配る物と同じ作りの物にも、診断は混ざらない', () => {
    const r = build(['device'], { ...DEVICE, [NAME]: '1' });
    expect(r.code).toBe(1);
    expect(r.stdout).not.toContain('xcodebuild');
  });

  test('device（診断なし）：立っていなければ進み、端末に入れる命令まで出す。診断：なし', () => {
    const r = build(['device'], DEVICE);
    expect(r.code).toBe(0);
    expect(r.stdout).toContain('[DRY_RUN] xcodebuild -workspace');
    expect(r.stdout).toContain('platform=iOS,id=UDID-0000');
    expect(r.stdout).toContain('[DRY_RUN] xcrun devicectl device install app --device DEVICECTL-ID');
    expect(r.stdout).toContain('診断：なし');
  });

  test('device --probe：診断を入れてよい形。「診断：あり（配らない）」と、はじめと終わりに言う', () => {
    const r = build(['device', '--probe'], DEVICE);
    expect(r.code).toBe(0);
    expect(r.stdout.match(/診断：あり（確かめ用。この物は配らない）/g)).toHaveLength(2);
    expect(r.stdout).not.toContain('診断：なし');
  });

  test.each([
    ['archive', ['archive'], {}],
    ['device', ['device'], DEVICE],
    ['device --probe', ['device', '--probe'], DEVICE],
  ])('%s：名前が正しければ進み（「名前：そろっている」）、app.json が古い名前に戻っていたら、ビルドの命令を出す前に止まる（U8）', (_label, args, extra) => {
    const ok = build(args as string[], extra as Record<string, string>);
    expect(ok.code).toBe(0);
    expect(ok.stdout).toContain('名前：そろっている');
    expect(ok.stdout).toContain('[DRY_RUN] xcodebuild');

    const app = goodAppJson();
    app.expo.scheme = 'nekoui';
    fs.writeFileSync(path.join(tree, 'app.json'), JSON.stringify(app));
    const stopped = build(args as string[], extra as Record<string, string>);
    expect(stopped.code).toBe(1);
    expect(stopped.stderr).toContain('expo.scheme');
    expect(stopped.stdout).not.toContain('xcodebuild');
  });

  test('device：端末の ID がなければ、止まる', () => {
    expect(build(['device']).code).toBe(1);
  });

  test('何も付けない・知らない形は、使い方を出して止まる', () => {
    expect(build([]).code).toBe(2);
    expect(build(['ship']).code).toBe(2);
  });

  test('DRY_RUN でないと実際に打つ作りのまま：スクリプトに、検査を呼ぶ行と、診断を渡す行が 1 か所ずつある', () => {
    const text = fs.readFileSync(path.join(root, 'scripts', 'ios-build.sh'), 'utf8');
    expect(text.match(/node scripts\/check-no-probe\.mjs/g)).toHaveLength(1);
    expect(text.match(/export EXPO_PUBLIC_ORIENTATION_PROBE=1/g)).toHaveLength(1);
    // 1.0.0（U1）：確かめ画面の危ない部品の検査は、①（ソース。配る物の側）が 1 か所、②（成果物）が `device` と `archive` で 1 か所ずつ（合わせて 3 行）
    expect(text.match(/node scripts\/check-no-temp-danger\.mjs/g)).toHaveLength(3);
    expect(text.match(/check-no-temp-danger\.mjs --artifact /g)).toHaveLength(2);
  });
});

describe('音の診断（EXPO_PUBLIC_SOUND_PROBE。0.4.0 の REDMI の実機）も、配る物に入れない', () => {
  test('環境変数に立っていたら、止まる（名前は書く。値は書かない）', () => {
    const r = check({ [SOUND_NAME]: SECRET });
    expect(r.code).toBe(1);
    expect(r.out).toContain(SOUND_NAME);
    expect(r.out).not.toContain(SECRET);
  });

  test('`.env.local` に書いてあっても止まる。ファイルの名前は書くが、値は書かない', () => {
    fs.writeFileSync(path.join(tree, '.env.local'), `${SOUND_NAME}=${SECRET}\n`);
    const r = check();
    expect(r.code).toBe(1);
    expect(r.out).toContain('.env.local');
    expect(r.out).not.toContain(SECRET);
  });

  test('配る物を作る手順（archive・診断なしの device）は、立っていたら止まる。診断なしの device も同じ', () => {
    expect(build(['archive'], { [SOUND_NAME]: '1' }).code).toBe(1);
    expect(build(['device'], { ...DEVICE, [SOUND_NAME]: '1' }).code).toBe(1);
  });

  test('立っていなければ通る', () => {
    expect(check().code).toBe(0);
  });
});
