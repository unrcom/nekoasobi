/**
 * u4-checks（NFR1.2・NFR1.3・NFR1.4・NFR1.6）：④ `configCheck` を単独で走らせる入口（`scripts/run-config-check.mjs`）。
 * 本物のスクリプトを `node` で呼ぶ。見本の木は、`apps/catcha/.tmp-git/` の下に作って消す。偽の鍵は、試験の中で組み立てた物だけ。
 */
import { spawnSync } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';

import { appRoot, cleanEnv, makeTempTree, removeSandboxes, repoRoot, writeIn } from './gitSandbox';

const SCRIPT = path.join(appRoot, 'scripts', 'run-config-check.mjs');
const FOUR = ['apps/catcha/app.json', 'apps/catcha/package.json', 'apps/catcha/.env.example', 'supabase/config.toml'];
const FAKE_JWT = [['eyJ', 'hbGciOiJIUzI1NiJ9'].join(''), ['eyJ', 'zdWIiOiJGQUtFLU5PVC1BLUtFWSJ9'].join(''), 'ZmFrZXNpZ25hdHVyZS1ub3QtcmVhbF8'].join('.');
const FAKE_SB_VALUE = 'FAKE_VALUE_MUST_NOT_APPEAR_4455';

function run(args: string[] = [], cwd: string = appRoot) {
  const r = spawnSync('node', [SCRIPT, ...args], { cwd, encoding: 'utf8', env: cleanEnv() });
  return { code: r.status, stdout: r.stdout, stderr: r.stderr, out: `${r.stdout}${r.stderr}` };
}

/** 本物の 4 ファイルを写した見本の木（アイコンのファイルも、空で作る）。 */
function makeTree(): string {
  const tree = makeTempTree('config');
  for (const rel of FOUR) writeIn(tree, rel, fs.readFileSync(path.join(repoRoot, rel), 'utf8'));
  const expo = JSON.parse(fs.readFileSync(path.join(appRoot, 'app.json'), 'utf8')).expo;
  const icons: string[] = [expo.icon, expo.ios.icon.light, expo.ios.icon.dark, expo.ios.icon.tinted, expo.android.adaptiveIcon.foregroundImage, expo.android.adaptiveIcon.monochromeImage];
  for (const icon of icons) writeIn(tree, path.join('apps/catcha', icon), '');
  return tree;
}

afterAll(removeSandboxes);

describe('run-config-check.mjs（④ の入口）', () => {
  test('本物の木で通る（0）。引数なし（既定は、スクリプトの場所から見たリポジトリ）でも、リポジトリを指す引数でも、cwd がどこでも', () => {
    expect(run().code).toBe(0);
    expect(run([repoRoot]).code).toBe(0);
    const away = run([], makeTempTree('cwd'));
    expect(away.code).toBe(0);
    expect(away.stdout).toContain('ずれなし');
  });

  test('見本の木（4 ファイルの写し）で通る（0）', () => {
    const tree = makeTree();
    expect(run([tree]).code).toBe(0);
  });

  test.each(FOUR)('4 つのうち「%s」がない → 1。静かに通さず、「ファイルがない（道）」と、その道を知らせる', (rel) => {
    const tree = makeTree();
    fs.rmSync(path.join(tree, rel));
    const r = run([tree]);
    expect(r.code).toBe(1);
    expect(r.stderr).toContain(`ファイルがない（道）：${rel}`);
  });

  test('ファイルでない物（フォルダ）があっても、「ファイルがない」で 1', () => {
    const tree = makeTree();
    fs.rmSync(path.join(tree, 'supabase/config.toml'));
    fs.mkdirSync(path.join(tree, 'supabase/config.toml'));
    const r = run([tree]);
    expect(r.code).toBe(1);
    expect(r.stderr).toContain('ファイルがない（道）：supabase/config.toml');
  });

  test.each([
    ['apps/catcha/app.json', (t: string) => t.replace('"expo": {', `"expo": {\n    "extraKey": "${FAKE_JWT}",`)],
    ['apps/catcha/package.json', (t: string) => t.replace('"private": true,', `"private": true,\n  "extraKey": "${FAKE_JWT}",`)],
    ['apps/catcha/.env.example', (t: string) => `${t}\nEXTRA=${FAKE_JWT}\n`],
    ['supabase/config.toml', (t: string) => `${t}\nextra = "${FAKE_JWT}"\n`],
  ])('eyJ… が 4 つのうち「%s」にある → 1。場所と形の名前（jwt）だけ出して、値は出さない', (rel, edit) => {
    const tree = makeTree();
    const file = path.join(tree, rel);
    const before = fs.readFileSync(file, 'utf8');
    const after = edit(before);
    expect(after).not.toBe(before); // 見本を実際に書き換えられている
    fs.writeFileSync(file, after);
    const r = run([tree]);
    expect(r.code).toBe(1);
    expect(r.stderr).toContain(`${rel} に秘密の鍵の形（jwt）がある`);
    for (const part of FAKE_JWT.split('.')) expect(r.out).not.toContain(part);
  });

  test('見るファイルの外（試験のファイル・docs・本物の .env）にある eyJ… では、止まらない', () => {
    const tree = makeTree();
    writeIn(tree, 'apps/catcha/__tests__/release/sample.test.ts', `const k = "${FAKE_JWT}";\n`);
    writeIn(tree, 'docs/note.md', `${FAKE_JWT}\n`);
    writeIn(tree, 'apps/catcha/.env', `EXPO_PUBLIC_SUPABASE_ANON_KEY=${FAKE_JWT}\n`);
    writeIn(tree, 'supabase/functions/x/index.ts', `const k = "${FAKE_JWT}";\n`);
    const r = run([tree]);
    expect(r.code).toBe(0);
    expect(r.out).not.toContain(FAKE_JWT);
  });

  test('今の形の鍵（sb_secret_）が見つかっても、形の名前だけで、値は出ない。知らせは 1 行ずつ', () => {
    const tree = makeTree();
    fs.appendFileSync(path.join(tree, 'apps/catcha/.env.example'), `\nKEY=sb_secret_${FAKE_SB_VALUE}\n`);
    const r = run([tree]);
    expect(r.code).toBe(1);
    expect(r.stderr).toContain('apps/catcha/.env.example に秘密の鍵の形（sb_secret_）がある');
    expect(r.out).not.toContain(FAKE_SB_VALUE);
    expect(r.stderr.split('\n').filter((l) => l.startsWith('[secret]'))).toHaveLength(1);
  });

  test('ほかの決まり（版・名前・Android の設定）のずれも、同じ入口で見つかる。版は、ずれた物の名前が出る', () => {
    const tree = makeTree();
    const pkgFile = path.join(tree, 'apps/catcha/package.json');
    const pkg = JSON.parse(fs.readFileSync(pkgFile, 'utf8'));
    pkg.version = '9.9.9';
    fs.writeFileSync(pkgFile, JSON.stringify(pkg, null, 2));
    const appFile = path.join(tree, 'apps/catcha/app.json');
    const app = JSON.parse(fs.readFileSync(appFile, 'utf8'));
    app.expo.plugins = app.expo.plugins.filter((p: unknown) => !(Array.isArray(p) && p[0] === 'expo-build-properties'));
    fs.writeFileSync(appFile, JSON.stringify(app, null, 2));
    const r = run([tree]);
    expect(r.code).toBe(1);
    expect(r.stderr).toMatch(/\[version\] package\.json の version（9\.9\.9）だけが違う/);
    expect(r.stderr).toContain('[minSdk]');
  });

  test('app.json が JSON として読めない → 1。理由に中身（値）を出さず、場所だけを知らせる', () => {
    const tree = makeTree();
    fs.writeFileSync(path.join(tree, 'apps/catcha/app.json'), `{"expo": "${FAKE_SB_VALUE}" oops`);
    const r = run([tree]);
    expect(r.code).toBe(1);
    expect(r.stderr).toContain('JSON として読めない：apps/catcha/app.json');
    expect(r.out).not.toContain(FAKE_SB_VALUE);
  });

  test('使い方の誤り（引数が多い）→ 2', () => {
    expect(run(['a', 'b']).code).toBe(2);
  });

  test('出力に、「型の指定がない」知らせ（Node の雑音）が出ない', () => {
    const r = run();
    expect(r.out).not.toContain('MODULE_TYPELESS_PACKAGE_JSON');
    expect(r.out).not.toContain('Reparsing as ES module');
  });
});
