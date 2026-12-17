/**
 * 滑らかさの測りの条件（確かめ用）を、配る物に入れない守り（U2 の BR4.5・NFR1.6）。
 * `probeGuard.test.ts`（向きの診断の守り）と同じ作り：検査の関数を置くだけでは、作る手順で呼ばれなければ防げない。
 * ここでは、作る手順（`scripts/ios-build.sh`）と検査（`scripts/check-no-measure.mjs`）を、本物のまま動かして確かめる
 * （`DRY_RUN=1`：打つ命令を出すだけで、何も作らない・消さない）。
 * 試す場所は、本物のスクリプトを写した一時の場所。本物の `src/prey/measureCondition.ts`・`.env*`・秘密には触れない（本物は、読むだけの 1 つの確かめを除き使わない）。
 */
import { spawnSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import { sampleEnvProd, writeSampleApp } from '../release/iosSampleTree';

const root =path.resolve(__dirname, '../..');
const FILE = path.join('src', 'prey', 'measureCondition.ts');
const SECRET = 'VALUE-THAT-MUST-NOT-APPEAR-123';
const NULL_DECLARATION = 'export const MEASURE_CONDITION: MeasureCondition | null = null;\n';
const MULTI_LINE_DECLARATION = `export const MEASURE_CONDITION: MeasureCondition | null = {\n  counts: { ${SECRET}: 5 },\n  sizeScale: 2,\n};\n`;

let tree: string;

function setUpTree(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'measure-guard-'));
  fs.mkdirSync(path.join(dir, 'scripts'));
  // check-app-names.mjs（U8。名前の検査）も、ios-build.sh が呼ぶので写す。見る app.json は、名前の決まりに合う小さな見本（本物の app.json は読まない）
  // check-no-temp-danger.mjs（1.0.0 の U1）も、ios-build.sh が呼ぶので写す
  // check-ios-config.mjs（1.0.0 の U5。ios/ と app.json のそろいの検査）も写す。DRY_RUN でも読むので、見本の ios/（pbxproj・Info.plist）を置く
  for (const name of ['ios-build.sh', 'check-no-probe.mjs', 'check-no-measure.mjs', 'check-app-names.mjs', 'check-no-temp-danger.mjs', 'check-ios-config.mjs', 'check-google-client.mjs']) {
    fs.copyFileSync(path.join(root, 'scripts', name), path.join(dir, 'scripts', name));
  }
  writeSampleApp(dir);
  fs.mkdirSync(path.join(dir, 'src', 'prey'), { recursive: true });
  fs.writeFileSync(path.join(dir, FILE), NULL_DECLARATION);
  fs.writeFileSync(path.join(dir, '.env.prod.local'), sampleEnvProd());
  return dir;
}
const setCondition = (text: string) => fs.writeFileSync(path.join(tree, FILE), text);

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
const check = (dir?: string) => run('node', ['scripts/check-no-measure.mjs', ...(dir ? [dir] : [])]);
const DEVICE = { DEVICE_ID: 'DEVICECTL-ID', DEVICE_UDID: 'UDID-0000' };

beforeEach(() => {
  tree = setUpTree();
});
afterEach(() => {
  fs.rmSync(tree, { recursive: true, force: true });
});

describe('V4-BR4.5: check-no-measure.mjs：測りの条件が入っていたら止まる', () => {
  it('V4-BR4.5: 宣言が null → 0。「測りの条件：なし」', () => {
    const r = check();
    expect(r.code).toBe(0);
    expect(r.stdout).toContain('測りの条件：なし');
  });

  it('V4-BR4.5: null のあとに空白・改行があっても通る。コメントの中の宣言に似た行は、見ない', () => {
    setCondition(`// export const MEASURE_CONDITION: MeasureCondition | null = { counts: {} };\n${NULL_DECLARATION.trimEnd()}   \n`);
    expect(check().code).toBe(0);
  });

  it('V4-BR4.5: 条件が複数行で入っている → 1。止まった理由を書き、値は出さない', () => {
    setCondition(MULTI_LINE_DECLARATION);
    const r = check();
    expect(r.code).toBe(1);
    expect(r.stderr).toContain('null でない');
    expect(r.out).not.toContain(SECRET);
    expect(r.out).not.toContain('sizeScale');
  });

  it('V4-BR4.5: 条件が 1 行に入っている → 1。値は出さない', () => {
    setCondition(`export const MEASURE_CONDITION: MeasureCondition | null = { counts: { ${SECRET}: 5 }, sizeScale: 2 };\n`);
    const r = check();
    expect(r.code).toBe(1);
    expect(r.out).not.toContain(SECRET);
  });

  it('V4-BR4.5: コメントに `= null;` と書いてあっても、本物の宣言に値が入っていれば止まる', () => {
    setCondition(`// 戻すときは = null;\n${MULTI_LINE_DECLARATION}`);
    expect(check().code).toBe(1);
  });

  it('V4-BR4.5: 宣言が見つからない・ファイルがない → 確かめられないので 1。値は出さない', () => {
    setCondition(`export const OTHER = 1;\n// MEASURE_CONDITION ${SECRET}\n`);
    const noDeclaration = check();
    expect(noDeclaration.code).toBe(1);
    expect(noDeclaration.out).not.toContain(SECRET);
    fs.rmSync(path.join(tree, FILE));
    expect(check().code).toBe(1);
  });

  it('V4-BR4.5: 調べる場所は引数で決められる（既定は、スクリプトの 1 つ上）', () => {
    const other = fs.mkdtempSync(path.join(os.tmpdir(), 'measure-guard-other-'));
    try {
      fs.mkdirSync(path.join(other, 'src', 'prey'), { recursive: true });
      fs.writeFileSync(path.join(other, FILE), MULTI_LINE_DECLARATION);
      expect(check(other).code).toBe(1);
      expect(check().code).toBe(0);
    } finally {
      fs.rmSync(other, { recursive: true, force: true });
    }
  });

  it('V4-BR4.5: 本物の src/prey/measureCondition.ts（git に記録する値）は null で、検査を通る', () => {
    expect(check(root).code).toBe(0);
  });
});

describe('V4-NFR1.6: ios-build.sh：配る物を作る手順が、この検査を呼ぶ（DRY_RUN=1）', () => {
  it('V4-NFR1.6: archive：測りの条件がなければ進み、アーカイブの命令を出す。「測りの条件：なし」と言う', () => {
    const r = build(['archive']);
    expect(r.code).toBe(0);
    expect(r.stdout).toContain('測りの条件：なし');
    expect(r.stdout).toContain('[DRY_RUN] xcodebuild archive');
  });

  it('V4-NFR1.6: archive：測りの条件が入っていたら、ビルドの命令を出す前に止まる。値は出さない', () => {
    setCondition(MULTI_LINE_DECLARATION);
    const r = build(['archive']);
    expect(r.code).toBe(1);
    expect(r.stderr).toContain('測りの条件が入る作り方になっている');
    expect(r.stdout).not.toContain('xcodebuild');
    expect(r.out).not.toContain(SECRET);
  });

  it('V4-NFR1.6: device（--probe なし）：測りの条件が入っていたら止まる。入っていなければ、端末に入れる命令まで出す', () => {
    setCondition(MULTI_LINE_DECLARATION);
    const stopped = build(['device'], DEVICE);
    expect(stopped.code).toBe(1);
    expect(stopped.stdout).not.toContain('xcodebuild');
    expect(stopped.out).not.toContain(SECRET);
    setCondition(NULL_DECLARATION);
    const passed = build(['device'], DEVICE);
    expect(passed.code).toBe(0);
    expect(passed.stdout).toContain('測りの条件：なし');
    expect(passed.stdout).toContain('[DRY_RUN] xcrun devicectl device install app --device DEVICECTL-ID');
  });

  it('V4-NFR1.6: device --probe（測りのビルド）：この検査を呼ばない。測りの条件が入っていても進み、命令を出す', () => {
    setCondition(MULTI_LINE_DECLARATION);
    const r = build(['device', '--probe'], DEVICE);
    expect(r.code).toBe(0);
    expect(r.stdout).toContain('[DRY_RUN] xcodebuild -workspace');
    expect(r.stdout).not.toContain('測りの条件：なし');
    expect(r.out).not.toContain('測りの条件が入る作り方になっている');
  });

  it('V4-NFR1.6: 診断の検査（check-no-probe）も、これまでどおり先に呼ばれる（診断が立っていたら止まる）', () => {
    const r = build(['archive'], { EXPO_PUBLIC_ORIENTATION_PROBE: '1' });
    expect(r.code).toBe(1);
    expect(r.stderr).toContain('診断が入る作り方になっている');
    expect(r.stdout).not.toContain('xcodebuild');
  });

  it('V4-NFR1.6: スクリプトに、この検査を呼ぶ行が 1 か所だけあり、`--probe` でない側（else）の中にある', () => {
    const text = fs.readFileSync(path.join(root, 'scripts', 'ios-build.sh'), 'utf8');
    expect(text.match(/node scripts\/check-no-measure\.mjs/g)).toHaveLength(1);
    // 診断の検査の行と同じ else の中（`if [ "$probe" = "1" ]; then … else … fi` の else 〜 fi の間）
    const elseBranch = /\nelse\n([\s\S]*?)\nfi\n/.exec(text.slice(text.indexOf('if [ "$probe" = "1" ]; then')))?.[1] ?? '';
    expect(elseBranch).toContain('node scripts/check-no-probe.mjs');
    expect(elseBranch).toContain('node scripts/check-no-measure.mjs');
    expect(elseBranch).toContain('node scripts/check-no-temp-danger.mjs'); // 1.0.0（U1）：①ソースの検査も、同じ else（配る物の側）の中
  });
});
