/**
 * u4-checks（NFR4.1〜NFR4.3・NFR1.4・NFR1.5・NFR4.6）：pre-push の本体（`scripts/pre-push-checks.sh`）と、入口の 1 行。
 * 本物の本体を `/bin/bash`（macOS は 3.2）で動かす。①〜⑥ の命令は、環境変数 PREPUSH_TEST_CMD_1〜6（⑦ は _7）で偽の命令に替える
 * （本物の Jest・本物の `run.sh` を、試験の中で呼ばない。時間と再帰のため）。`docker`・`npm`・`node` は、PATH の先頭に置いた偽物。
 * 仮のリポジトリは、`apps/catcha/.tmp-git/` の下。鍵の形の材料は、試験の中で組み立てた偽物だけ。
 */
import { spawnSync } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';

import { checkSecrets } from '../../release/configCheck';
import {
  appRoot,
  cleanEnv,
  commitAll,
  git,
  gitLocalEnvNames,
  gitOk,
  makeSandbox,
  makeTempTree,
  removeSandboxes,
  repoRoot,
  snapshot,
  writeIn,
} from './gitSandbox';

const BODY = path.join(appRoot, 'scripts', 'pre-push-checks.sh');
const GUARD_SCRIPT = path.join(appRoot, 'scripts', 'check-guarded-paths.mjs');
const GUARDED = 'apps/catcha/scripts/guarded-paths.txt';
const ALLOW = 'apps/catcha/scripts/guarded-allow.txt';
const BASH = '/bin/bash';
const ZEROS = '0'.repeat(40);
const NAMES = {
  1: '① 型の検査（アプリ）',
  2: '② Jest（アプリ）',
  3: '③ check-*.mjs の 4 本',
  4: '④ configCheck',
  5: '⑤ サーバーの試験と型',
  6: '⑥ 手元の SQL の確かめ',
  7: '⑦ 守る場所の差分',
} as const;

// 偽の鍵の形（試験の中で組み立てた物。本物ではない）
const FAKE_ROLE = ['service', '_role'].join('');
const FAKE_SB = ['sb_secret', '_'].join('') + 'FAKEVALUE9988';
const FAKE_PEM = ['-----BEGIN RSA PRIV', 'ATE KEY-----'].join('');
const FAKE_PEM_END = ['-----END RSA PRIV', 'ATE KEY-----'].join('');
const FAKE_PEM_BODY = ['MIIEvQIBADANBgkqhkiG9w0BAQEFAASCBKcwggSjAgEAAoIBAQC', 'FAKEBODYLINE_NOT_A_REAL_KEY_0123456789abcdef'];
const FAKE_JWT = [['eyJ', 'hbGciOiJIUzI1NiJ9'].join(''), ['eyJ', 'zdWIiOiJGQUtFLU5PVC1BLUtFWSJ9'].join(''), 'ZmFrZXNpZ25hdHVyZS1ub3QtcmVhbF8'].join('.');

type Cmds = Partial<Record<1 | 2 | 3 | 4 | 5 | 6 | 7, string>>;
type RunOptions = { cwd?: string; stdin?: string; cmds?: Cmds; env?: Record<string, string>; path?: string; docker?: 'up' | 'down' | 'boxoff' };

/** 端末を作る道具（macOS では /usr/bin/script）。ない機械では、端末の試験は「飛ばした」と出る。 */
const SCRIPT_TOOL: string | undefined = fs.existsSync('/usr/bin/script') ? '/usr/bin/script' : undefined;

let S: string; // 仮のリポジトリ（基準 c0・一覧と ⑦ の本物のスクリプトが入った c1）
let c0: string;
let c1: string;
let fakeBin: string; // 偽の docker・npm・node

function resetTo(sha: string): void {
  gitOk(S, ['checkout', '-q', '-f', '-B', 'work', sha]);
  gitOk(S, ['clean', '-fdq']);
}
function build(mutate: (dir: string) => void): string {
  resetTo(c1);
  mutate(S);
  const sha = commitAll(S, 'variant');
  resetTo(c1);
  return sha;
}
function guardedList(base: string): string {
  return ['base ' + base, 'path apps/catcha/src/prey/', 'path apps/catcha/src/ui/PlayField.tsx', ''].join('\n');
}
const pushLine = (sha: string, remoteSha = ZEROS) => `refs/heads/work ${sha} refs/heads/work ${remoteSha}\n`;

function which(name: string): string {
  for (const dir of (process.env.PATH ?? '').split(path.delimiter)) {
    const file = path.join(dir, name);
    if (dir !== '' && fs.existsSync(file) && !dir.startsWith(TMP_BIN_GUARD)) return file;
  }
  throw new Error(`${name} が見つからない`);
}
const TMP_BIN_GUARD = path.join(appRoot, '.tmp-git');

function installFakes(): string {
  const bin = makeTempTree('fakebin');
  const script = (name: string, body: string) => fs.writeFileSync(path.join(bin, name), `#!/bin/bash\n${body}\n`, { mode: 0o755 });
  script('npm', 'exit 0'); // 道具があるかを見る確かめのため。命令は、環境変数で偽に替えるので、呼ばれない（node は本物を使う：⑦ の本物の通しがあるため）
  script(
    'docker',
    [
      'case "$1" in',
      '  info) [ "${FAKE_DOCKER:-up}" = down ] && { echo "Cannot connect to the Docker daemon" >&2; exit 1; }; exit 0 ;;',
      '  inspect) [ "${FAKE_DOCKER:-up}" = boxoff ] && { echo false; exit 0; }; echo true; exit 0 ;;',
      'esac',
      'exit 0',
    ].join('\n'),
  );
  return bin;
}

/** 本物の道具のうち、名前を選んだ物だけの記号リンクを置いた PATH（道具が見つからない形を作る）。 */
function minimalPath(include: string[], withFakeDocker: boolean): string {
  const dir = makeTempTree('minpath');
  for (const name of include) fs.symlinkSync(which(name), path.join(dir, name));
  if (withFakeDocker) fs.copyFileSync(path.join(fakeBin, 'docker'), path.join(dir, 'docker'));
  if (withFakeDocker) fs.chmodSync(path.join(dir, 'docker'), 0o755);
  return dir;
}

function runBody(options: RunOptions = {}) {
  const cmds: Cmds = { 1: 'true', 2: 'true', 3: 'true', 4: 'true', 5: 'true', 6: 'true', 7: 'echo "args=$*"; echo 結果：通った', ...options.cmds };
  const env: NodeJS.ProcessEnv = {
    ...cleanEnv(),
    PATH: options.path ?? `${fakeBin}${path.delimiter}${process.env.PATH ?? ''}`,
    FAKE_DOCKER: options.docker ?? 'up',
    ...options.env,
  };
  for (const [n, cmd] of Object.entries(cmds)) env[`PREPUSH_TEST_CMD_${n}`] = cmd;
  const r = spawnSync(BASH, [BODY], { cwd: options.cwd ?? S, encoding: 'utf8', env, input: options.stdin ?? '' });
  return { code: r.status, out: `${r.stdout}${r.stderr}`, stdout: r.stdout };
}

/** まとめの 1 行（名前の行）を取り出す。 */
function summaryLine(out: string, n: keyof typeof NAMES): string {
  const summary = out.slice(out.indexOf('== まとめ'));
  return summary.split('\n').find((l) => l.includes(NAMES[n])) ?? '';
}

beforeAll(() => {
  fakeBin = installFakes();
  S = makeSandbox('prepush');
  writeIn(S, 'apps/catcha/src/prey/a.ts', 'export const a = 1;\n');
  writeIn(S, 'apps/catcha/src/ui/PlayField.tsx', 'export const f = 1;\n');
  writeIn(S, 'apps/catcha/src/other.ts', 'export const o = 1;\n');
  c0 = commitAll(S, 'base');
  writeIn(S, GUARDED, guardedList(c0));
  writeIn(S, ALLOW, '# 試験\n');
  writeIn(S, 'apps/catcha/scripts/check-guarded-paths.mjs', fs.readFileSync(GUARD_SCRIPT, 'utf8')); // ⑦ の本物
  c1 = commitAll(S, 'lists');
  resetTo(c1);
});
afterAll(removeSandboxes);

describe('7 つの確かめ：通る・失敗・全部を走らせる', () => {
  test('全部通る → 0。7 つの名前が、通った（まとめ）。通った確かめの出力は出さない', () => {
    const r = runBody({ cmds: { 2: 'echo PASSING-OUTPUT-NOT-SHOWN' } });
    expect(r.code).toBe(0);
    for (const n of [1, 2, 3, 4, 5, 6, 7] as const) expect(summaryLine(r.out, n)).toContain('通った');
    expect(r.out).toContain('全部の確かめを通った');
    expect(r.out).not.toContain('PASSING-OUTPUT-NOT-SHOWN');
    expect(r.out).not.toContain('失敗');
  });

  test('差し替え中の確かめは、確かめの行とまとめの行に「差し替え中（PREPUSH_TEST_CMD_n）」と出る。差し替えても、通った・失敗の判定は変わらない', () => {
    const r = runBody({ cmds: { 2: 'exit 4' } });
    expect(r.code).toBe(1);
    for (const n of [1, 2, 3, 4, 5, 6, 7] as const) {
      const tag = `［差し替え中（PREPUSH_TEST_CMD_${n}）］`;
      const header = r.out.split('\n').find((l) => l.startsWith('== ') && l.includes(NAMES[n]));
      expect({ n, header: header?.includes(tag) }).toEqual({ n, header: true });
      expect({ n, summary: summaryLine(r.out, n).includes(tag) }).toEqual({ n, summary: true });
    }
    expect(summaryLine(r.out, 2)).toContain('失敗'); // 判定は、差し替えていても、同じ
    expect(summaryLine(r.out, 1)).toContain('通った');
  });

  test('差し替えていない確かめには、「差し替え中」と出ない（本体の既定の命令の ⑦ を、本物のまま通す）', () => {
    const rig = makeSandbox('plain');
    writeIn(rig, 'apps/catcha/scripts/pre-push-checks.sh', fs.readFileSync(BODY, 'utf8'));
    writeIn(rig, 'apps/catcha/scripts/check-guarded-paths.mjs', fs.readFileSync(GUARD_SCRIPT, 'utf8'));
    writeIn(rig, 'apps/catcha/src/prey/a.ts', 'x\n');
    const base = commitAll(rig, 'base');
    writeIn(rig, GUARDED, guardedList(base));
    writeIn(rig, ALLOW, '# 試験\n');
    const head = commitAll(rig, 'lists');
    const env: NodeJS.ProcessEnv = { ...cleanEnv(), PATH: `${fakeBin}${path.delimiter}${process.env.PATH ?? ''}`, FAKE_DOCKER: 'up' };
    for (const n of [1, 2, 3, 4, 5, 6]) env[`PREPUSH_TEST_CMD_${n}`] = 'true'; // ⑦ だけ、替えない
    const r = spawnSync(BASH, [path.join(rig, 'apps/catcha/scripts/pre-push-checks.sh')], { cwd: rig, encoding: 'utf8', env, input: pushLine(head) });
    const out = `${r.stdout}${r.stderr}`;
    expect(r.status).toBe(0);
    expect(summaryLine(out, 6)).toContain('差し替え中（PREPUSH_TEST_CMD_6）');
    expect(summaryLine(out, 7)).toContain('通った');
    expect(summaryLine(out, 7)).not.toContain('差し替え中');
    expect(out.split('\n').find((l) => l.startsWith('== ') && l.includes(NAMES[7]))).not.toContain('差し替え中');
  });

  test('1 つ壊す → 1。その確かめの名前と「失敗」が出る。ほかは通ったまま。失敗した確かめの出力は出る', () => {
    const r = runBody({ cmds: { 2: 'echo "JEST-FAILED-HERE"; exit 3' } });
    expect(r.code).toBe(1);
    expect(summaryLine(r.out, 2)).toContain('失敗');
    expect(summaryLine(r.out, 2)).toContain('終わりの番号 3');
    for (const n of [1, 3, 4, 5, 6, 7] as const) expect(summaryLine(r.out, n)).toContain('通った');
    expect(r.out).toContain('JEST-FAILED-HERE');
    expect(r.out).toContain('通らない確かめがある');
    expect(r.out).not.toContain('全部の確かめを通った');
  });

  test('2 つ壊す → 2 つとも一覧に出る。壊れたあとの確かめも、走る（最後まで走らせる）', () => {
    const r = runBody({ cmds: { 1: 'exit 1', 5: 'exit 2', 4: 'touch ran-4', 6: 'touch ran-6', 7: 'touch ran-7; echo 結果：通った' } });
    expect(r.code).toBe(1);
    expect(summaryLine(r.out, 1)).toContain('失敗');
    expect(summaryLine(r.out, 5)).toContain('失敗');
    for (const marker of ['ran-4', 'ran-6', 'ran-7']) expect(fs.existsSync(path.join(S, marker))).toBe(true);
    for (const marker of ['ran-4', 'ran-6', 'ran-7']) fs.rmSync(path.join(S, marker));
  });

  test('③ は、4 本の既定の命令を並べて呼ぶ（既定の命令の文：1 本が失敗しても、残りを走らせる形）', () => {
    const text = fs.readFileSync(BODY, 'utf8');
    for (const name of ['check-app-names', 'check-no-measure', 'check-no-probe', 'check-no-temp-danger']) expect(text).toContain(name);
    expect(text).toContain('rc=1; done; exit $rc');
    expect(text).toContain('run-config-check.mjs');
    expect(text).toContain('check-guarded-paths.mjs');
    expect(text).toContain('supabase/checks/local/run.sh');
  });
});

describe('Docker・箱・道具が見つからない：「走らせられなかった」（失敗とは別の文）', () => {
  test('Docker が起きていない → ⑥ は「走らせられなかった（Docker が起きていない）」。失敗とは別の文。終わりの番号は 1。①〜⑤ と ⑦ は走る', () => {
    const r = runBody({ docker: 'down', cmds: { 1: 'touch ran-1', 5: 'touch ran-5', 6: 'touch ran-6', 7: 'touch ran-7; echo 結果：通った' } });
    expect(r.code).toBe(1);
    expect(summaryLine(r.out, 6)).toContain('走らせられなかった（Docker が起きていない）');
    expect(summaryLine(r.out, 6)).not.toContain('失敗');
    for (const n of [1, 2, 3, 4, 5, 7] as const) expect(summaryLine(r.out, n)).toContain('通った');
    expect(fs.existsSync(path.join(S, 'ran-1'))).toBe(true);
    expect(fs.existsSync(path.join(S, 'ran-5'))).toBe(true);
    expect(fs.existsSync(path.join(S, 'ran-7'))).toBe(true);
    expect(fs.existsSync(path.join(S, 'ran-6'))).toBe(false); // 箱を見て、run.sh は呼ばない
    for (const marker of ['ran-1', 'ran-5', 'ran-7']) fs.rmSync(path.join(S, marker));
  });

  test('箱が止まっている（Docker は動く）→ 同じく「走らせられなかった（Docker の箱 … が動いていない）」。箱の名前は U5_LOCAL_PG_CONTAINER で替わる', () => {
    const r = runBody({ docker: 'boxoff', env: { U5_LOCAL_PG_CONTAINER: 'my-box' }, cmds: { 6: 'touch ran-6' } });
    expect(r.code).toBe(1);
    expect(summaryLine(r.out, 6)).toContain('走らせられなかった（Docker の箱 my-box が動いていない）');
    expect(fs.existsSync(path.join(S, 'ran-6'))).toBe(false);
    const dflt = runBody({ docker: 'boxoff' });
    expect(summaryLine(dflt.out, 6)).toContain('Docker の箱 u5-local-pg が動いていない');
  });

  test('Docker は動いていて、run.sh が 0 以外 → 「失敗」（走らせられなかった、ではない）。run.sh の出力が出る', () => {
    const r = runBody({ cmds: { 6: 'echo "SQL-CHECK-FAILED-LINE"; exit 2' } });
    expect(r.code).toBe(1);
    expect(summaryLine(r.out, 6)).toContain('失敗');
    expect(summaryLine(r.out, 6)).not.toContain('走らせられなかった');
    expect(r.out).toContain('SQL-CHECK-FAILED-LINE');
  });

  test('道具が見つからない：npm がない → ①②⑤ は「走らせられなかった（道具が見つからない：npm）」、node がない → ③④⑦ も同じ。docker がない → ⑥ も', () => {
    const noNpmNode = runBody({ path: minimalPath(['git', 'tail'], true) });
    expect(noNpmNode.code).toBe(1);
    for (const n of [1, 2, 5] as const) expect(summaryLine(noNpmNode.out, n)).toContain('走らせられなかった（道具が見つからない：npm）');
    for (const n of [3, 4, 7] as const) expect(summaryLine(noNpmNode.out, n)).toContain('走らせられなかった（道具が見つからない：node）');
    expect(summaryLine(noNpmNode.out, 6)).toContain('通った'); // docker は偽物が PATH にある
    const noDocker = runBody({ path: minimalPath(['git', 'tail'], false) });
    expect(summaryLine(noDocker.out, 6)).toContain('走らせられなかった（道具が見つからない：docker）');
    expect(noDocker.code).toBe(1);
  });
});

describe('標準入力・出力の伏せ・.env', () => {
  test('標準入力は、確かめに渡らない（確かめが読もうとしても空）。控えた行は、⑦ に届く（①〜⑥ が標準入力を読み尽くしても）', () => {
    const sha = c1;
    const r = runBody({
      stdin: pushLine(sha),
      cmds: {
        1: 'read -r l; [ -z "$l" ] || exit 9',
        2: 'cat > /dev/null',
        3: 'cat > /dev/null; true',
        4: 'read -r l; [ -z "$l" ] || exit 9',
        5: 'read -r l; [ -z "$l" ] || exit 9',
        6: 'read -r l; [ -z "$l" ] || exit 9',
        7: 'echo "args=$*"; echo 結果：通った',
      },
    });
    expect(r.code).toBe(0);
    for (const n of [1, 2, 3, 4, 5, 6, 7] as const) expect(summaryLine(r.out, n)).toContain('通った');
    expect(r.out).toContain(`args=${sha}`); // 局所の sha（2 つ目の項目）だけが、⑦ に渡る
    expect(r.out).not.toContain('refs/heads/work');
  });

  // script（端末を作る道具）がない機械では、この確かめはできない。何もせずに「通った」にせず、「飛ばした」と、試験の結果に出す。
  const ttyTest = SCRIPT_TOOL === undefined ? test.skip : test;
  ttyTest('端末（tty）から手で動かしたときは、標準入力を読まない（控えない）。確かめは、端末に打った文字を、読まない（標準入力を空にして走らせる）', () => {
    const scriptTool = SCRIPT_TOOL as string;
    const env: NodeJS.ProcessEnv = {
      ...cleanEnv(),
      PATH: `${fakeBin}${path.delimiter}${process.env.PATH ?? ''}`,
      FAKE_DOCKER: 'up',
      // 確かめが動き出してから、端末に文字が届く（1 秒後）。確かめが標準入力を端末のまま読むなら、その文字を読んでしまう
      PREPUSH_TEST_CMD_1: 'sleep 2; read -r -t 3 l; [ -z "$l" ] || exit 9',
      PREPUSH_TEST_CMD_2: 'true',
      PREPUSH_TEST_CMD_3: 'true',
      PREPUSH_TEST_CMD_4: 'true',
      PREPUSH_TEST_CMD_5: 'true',
      PREPUSH_TEST_CMD_6: 'true',
      PREPUSH_TEST_CMD_7: 'echo "args=$*"; echo 結果：通った',
    };
    const r = spawnSync('/bin/sh', ['-c', '(sleep 1; printf "typed-into-terminal\\n") | "$0" -q /dev/null "$1" "$2"', scriptTool, BASH, BODY], { cwd: S, encoding: 'utf8', env });
    const out = r.stdout.replace(/\r/g, '');
    expect(out).toMatch(/① 型の検査（アプリ）.* … 通った/); // 確かめが、端末の文字を読んでいれば、ここは「失敗」になる
    expect(out).toContain('args=\n'); // 端末の入力は、送る物として控えない（端末の画面には、打った文字の写しが出るので、出力の中身は見ない）
  });

  test('標準入力の行が複数 → 局所の sha が、全部、⑦ にまとめて渡る', () => {
    const r = runBody({ stdin: pushLine(c1) + pushLine(c0, c1) + `refs/tags/t ${c1} refs/tags/t ${ZEROS}\n` });
    expect(r.code).toBe(0);
    expect(r.out).toContain(`args=${c1} ${c0} ${c1}`);
  });

  test('標準入力の行が読めない形（項目が足りない・sha でない）→ ⑦ だけ失敗として一覧に出る。ほかの確かめは走る。終わりの番号 1', () => {
    for (const stdin of ['refs/heads/work only-two-fields\n', `refs/heads/work not-a-sha refs/heads/work ${ZEROS}\n`, 'a b c d e\n']) {
      const r = runBody({ stdin, cmds: { 7: 'touch ran-7; echo 結果：通った' } });
      expect({ stdin, code: r.code }).toEqual({ stdin, code: 1 });
      expect(summaryLine(r.out, 7)).toContain('失敗');
      expect(summaryLine(r.out, 7)).toContain('標準入力の行が読めない形');
      for (const n of [1, 2, 3, 4, 5, 6] as const) expect(summaryLine(r.out, n)).toContain('通った');
      expect(fs.existsSync(path.join(S, 'ran-7'))).toBe(false);
    }
  });

  test('失敗の出力の終わりの 40 行に、鍵の形（service_role・sb_secret_・PRIVATE KEY・3 つに分かれた eyJ…）があれば、その行は伏せる。それ以外は出る。40 行より前は出ない', () => {
    const filler = 'for i in $(seq 1 60); do echo "filler-line-$i"; done';
    // 鍵の始まりと終わりの行は、本文なしで閉じた形（本文のある形・終わりのない形は、下の別の試験）
    const secrets = [`echo "key: ${FAKE_ROLE}-value-1"`, `echo "k=${FAKE_SB}"`, `echo "${FAKE_PEM}"`, `echo "${FAKE_PEM_END}"`, `echo "token ${FAKE_JWT} end"`].join('; ');
    const r = runBody({ cmds: { 1: `echo "very-early-line"; ${filler}; ${secrets}; echo "last-visible-line"; exit 1` } });
    expect(r.code).toBe(1);
    expect(r.out.match(/（値は伏せました）/g)).toHaveLength(5);
    for (const leaked of [FAKE_ROLE, FAKE_SB, 'FAKEVALUE9988', FAKE_PEM, FAKE_JWT, 'zdWIiOiJGQUtFLU5PVC1BLUtFWSJ9']) expect(r.out).not.toContain(leaked);
    expect(r.out).toContain('last-visible-line');
    expect(r.out).toContain('filler-line-60');
    expect(r.out).not.toContain('very-early-line');
    expect(r.out).not.toContain('filler-line-10\n'); // 40 行より前
  });

  test('複数行の鍵：始まりの行から終わりの行まで全部伏せる（本文の行が出ない）。鍵の前後の普通の行は、出る', () => {
    const lines = ['before-key-line', FAKE_PEM, ...FAKE_PEM_BODY, FAKE_PEM_END, 'after-key-line'];
    const r = runBody({ cmds: { 2: `${lines.map((l) => `echo "${l}"`).join('; ')}; exit 1` } });
    expect(r.code).toBe(1);
    for (const secret of [FAKE_PEM, FAKE_PEM_END, ...FAKE_PEM_BODY]) expect(r.out).not.toContain(secret);
    expect(r.out.match(/（値は伏せました）/g)).toHaveLength(4); // 始まり・本文 2 行・終わり
    expect(r.out).toContain('before-key-line');
    expect(r.out).toContain('after-key-line');
  });

  test('終わりのない鍵：始まりの行から、出力の終わりまで、全部伏せる', () => {
    const lines = ['before-key-line', FAKE_PEM, ...FAKE_PEM_BODY, 'trailing-line-inside-block'];
    const r = runBody({ cmds: { 2: `${lines.map((l) => `echo "${l}"`).join('; ')}; exit 1` } });
    expect(r.code).toBe(1);
    expect(r.out).toContain('before-key-line');
    for (const hidden of [FAKE_PEM, ...FAKE_PEM_BODY, 'trailing-line-inside-block']) expect(r.out).not.toContain(hidden);
    expect(r.out.match(/（値は伏せました）/g)).toHaveLength(4); // 始まり・本文 2 行・そのあとの 1 行
  });

  test('鍵の始まりの行が、40 行より前に出ていても、40 行の中の本文の行は伏せる。2 つ目の鍵が終わったあとの行は、出る', () => {
    const filler = 'for i in $(seq 1 50); do echo "inner-$i"; done';
    const r = runBody({ cmds: { 2: `echo "${FAKE_PEM}"; ${filler}; echo "${FAKE_PEM_END}"; echo "plain-after"; echo "${FAKE_PEM}"; echo "${FAKE_PEM_BODY[1]}"; echo "${FAKE_PEM_END}"; echo "plain-last"; exit 1` } });
    expect(r.code).toBe(1);
    expect(r.out).not.toContain('inner-');
    expect(r.out).not.toContain(FAKE_PEM_BODY[1]);
    expect(r.out).toContain('plain-after');
    expect(r.out).toContain('plain-last');
  });

  test('⑦ の出力にも、同じ伏せを通す。2 つに分かれただけの eyJ…・短い eyJ の文字は、伏せない', () => {
    const r = runBody({ cmds: { 7: `echo "x ${FAKE_JWT}"; echo "short eyJabc only"; echo "two eyJabc.def"; echo 結果：通った` } });
    expect(r.code).toBe(0);
    expect(r.out).not.toContain(FAKE_JWT);
    expect(r.out).toContain('（値は伏せました）');
    expect(r.out).toContain('short eyJabc only');
    expect(r.out).toContain('two eyJabc.def');
  });

  test('.env を開かない：.env に偽の値があっても出力に出ない。本体の文に、.env を読む記述がない。鍵の形の文字もない', () => {
    writeIn(S, 'apps/catcha/.env', 'EXPO_PUBLIC_SUPABASE_ANON_KEY=ENV-FILE-VALUE-MUST-NOT-APPEAR-31\n');
    const r = runBody({ cmds: { 1: 'exit 1' } });
    expect(r.out).not.toContain('ENV-FILE-VALUE-MUST-NOT-APPEAR-31');
    fs.rmSync(path.join(S, 'apps/catcha/.env'));
    const code = fs
      .readFileSync(BODY, 'utf8')
      .split('\n')
      .filter((l) => !l.trim().startsWith('#'))
      .join('\n');
    expect(code).not.toMatch(/\.env/);
    // 秘密の検査（checkSecrets）と同じ形で、本体の文字を見る（鍵・パスワード・あて先を書いていない）
    expect(checkSecrets({ 'pre-push-checks.sh': fs.readFileSync(BODY, 'utf8') })).toEqual([]);
    expect(checkSecrets({ 'check-guarded-paths.mjs': fs.readFileSync(GUARD_SCRIPT, 'utf8') })).toEqual([]);
    expect(checkSecrets({ 'run-config-check.mjs': fs.readFileSync(path.join(appRoot, 'scripts/run-config-check.mjs'), 'utf8') })).toEqual([]);
  });
});

describe('⑦ の見張りの外・本物の ⑦ との通し', () => {
  test('⑦ が「見張りの外」→ 一覧に「見張りの外」と出て、全体は 0', () => {
    const r = runBody({ cmds: { 7: 'echo 見張りの外：x; echo 結果：見張りの外' } });
    expect(r.code).toBe(0);
    expect(summaryLine(r.out, 7)).toContain('見張りの外');
    expect(r.out).toContain('全部の確かめを通った');
  });

  test('本物の ⑦ で通す（偽でない ⑦。ほかは偽）：基準を含む変更なし → 通った。守る場所を変えた → 失敗で名前が出て 1', () => {
    const clean = runBody({ stdin: pushLine(c1), cmds: { 7: 'node apps/catcha/scripts/check-guarded-paths.mjs "$@"' } });
    expect(clean.code).toBe(0);
    expect(summaryLine(clean.out, 7)).toContain('通った');
    expect(clean.out).toContain('rive/ は記録されていないので、見張れない');
    const bad = build((d) => writeIn(d, 'apps/catcha/src/prey/a.ts', 'export const a = 2;\n'));
    const failing = runBody({ stdin: pushLine(bad), cmds: { 7: 'node apps/catcha/scripts/check-guarded-paths.mjs "$@"' } });
    expect(failing.code).toBe(1);
    expect(summaryLine(failing.out, 7)).toContain('失敗');
    expect(failing.out).toContain('変えた：apps/catcha/src/prey/a.ts');
    for (const n of [1, 2, 3, 4, 5, 6] as const) expect(summaryLine(failing.out, n)).toContain('通った');
  });

  test('許しの行と、守る場所の変更（変えた・消した・名前を変えた）を、同じコミットに入れて、本体を通す → ⑦ は通り、全体は 0。許しの行がないと、止まる（1）', () => {
    const real7 = 'node apps/catcha/scripts/check-guarded-paths.mjs "$@"';
    const cases: [string, (d: string) => void, string[]][] = [
      ['変えた', (d) => writeIn(d, 'apps/catcha/src/prey/a.ts', 'export const a = 5;\n'), ['apps/catcha/src/prey/a.ts']],
      ['消した', (d) => fs.rmSync(path.join(d, 'apps/catcha/src/ui/PlayField.tsx')), ['apps/catcha/src/ui/PlayField.tsx']],
      [
        '名前を変えた',
        (d) => gitOk(d, ['mv', 'apps/catcha/src/prey/a.ts', 'apps/catcha/src/prey/renamed.ts']),
        ['apps/catcha/src/prey/a.ts', 'apps/catcha/src/prey/renamed.ts'],
      ],
    ];
    for (const [name, mutate, allowed] of cases) {
      const allowLines = allowed.map((p) => `allow ${p} # 試験：${name}`).join('\n');
      const withAllow = build((d) => {
        mutate(d);
        writeIn(d, ALLOW, `# 試験\n${allowLines}\n`);
      });
      const without = build(mutate);
      const passing = runBody({ stdin: pushLine(withAllow), cmds: { 7: real7 } });
      expect({ name, code: passing.code }).toEqual({ name, code: 0 });
      expect(summaryLine(passing.out, 7)).toContain('通った');
      expect(passing.out).toContain('許しの一覧で通した変更が');
      expect(passing.out).toContain('全部の確かめを通った');
      const failing = runBody({ stdin: pushLine(without), cmds: { 7: real7 } });
      expect({ name, code: failing.code }).toEqual({ name, code: 1 });
      expect(summaryLine(failing.out, 7)).toContain('失敗');
      for (const p of allowed) expect(failing.out).toContain(`変えた：${p}`);
    }
  });

  test('本物の ⑦：基準を含まない線の送り（main のような）→ 見張りの外で、全体は 0。標準入力が空（行が 0）→ 送る物がない、で通る', () => {
    gitOk(S, ['checkout', '-q', '-f', '--orphan', 'orphan-main']);
    gitOk(S, ['rm', '-rfq', '--ignore-unmatch', '.']);
    gitOk(S, ['clean', '-fdq']);
    writeIn(S, 'apps/catcha/src/prey/a.ts', 'orphan\n');
    const orphan = commitAll(S, 'orphan');
    resetTo(c1);
    const out = runBody({ stdin: pushLine(orphan), cmds: { 7: 'node apps/catcha/scripts/check-guarded-paths.mjs "$@"' } });
    expect(out.code).toBe(0);
    expect(summaryLine(out.out, 7)).toContain('見張りの外');
    const none = runBody({ stdin: '', cmds: { 7: 'node apps/catcha/scripts/check-guarded-paths.mjs "$@"' } });
    expect(none.code).toBe(0);
    expect(summaryLine(none.out, 7)).toContain('送る物がない');
    const del = runBody({ stdin: pushLine(ZEROS, c1), cmds: { 7: 'node apps/catcha/scripts/check-guarded-paths.mjs "$@"' } });
    expect(del.code).toBe(0);
    expect(summaryLine(del.out, 7)).toContain('見張りの外');
  });
});

describe('局所の環境変数（GIT_DIR など）を外す（本人の追加の指示。計画 1.4）', () => {
  function makeDecoy(): string {
    const decoy = makeSandbox('decoy');
    writeIn(decoy, 'apps/catcha/src/prey/a.ts', 'decoy\n');
    const decoyBase = commitAll(decoy, 'decoy base');
    writeIn(decoy, GUARDED, guardedList(decoyBase));
    writeIn(decoy, ALLOW, '# 囮\n');
    commitAll(decoy, 'decoy lists');
    return decoy;
  }

  test('GIT_DIR・GIT_WORK_TREE・GIT_INDEX_FILE（ほか）を別の仮のリポジトリに向けても、その別のリポジトリには何も書かれず、本体は cwd の仮のリポジトリを見て動く', () => {
    const decoy = makeDecoy();
    const before = snapshot(decoy);
    const top = fs.realpathSync(S);
    const bad = build((d) => writeIn(d, 'apps/catcha/src/prey/a.ts', 'export const a = 3;\n'));
    const polluted: Record<string, string> = {
      GIT_DIR: path.join(decoy, '.git'),
      GIT_WORK_TREE: decoy,
      GIT_INDEX_FILE: path.join(decoy, '.git', 'index'),
      GIT_OBJECT_DIRECTORY: path.join(decoy, '.git', 'objects'),
      GIT_ALTERNATE_OBJECT_DIRECTORIES: path.join(decoy, '.git', 'objects'),
      GIT_COMMON_DIR: path.join(decoy, '.git'),
      GIT_PREFIX: 'somewhere/',
      GIT_NO_REPLACE_OBJECTS: '1',
    };
    const listed = new Set(gitLocalEnvNames());
    for (const key of Object.keys(polluted)) expect(listed.has(key)).toBe(true);
    // ①：子の確かめに、局所の環境変数が 1 つも渡らない・cwd が、仮のリポジトリのいちばん上
    const names = [...listed].join(' ');
    const noLeak = `for n in ${names}; do [ -z "$(printenv "$n")" ] || { echo "LEAK $n"; exit 1; }; done; [ "$(pwd -P)" = "${top}" ] || { echo "WRONG-CWD $(pwd -P)"; exit 1; }`;
    const real7 = 'node apps/catcha/scripts/check-guarded-paths.mjs "$@"';
    const passing = runBody({ env: polluted, stdin: pushLine(c1), cmds: { 1: noLeak, 4: noLeak, 7: real7 } });
    expect(passing.code).toBe(0);
    expect(passing.out).not.toContain('LEAK');
    expect(summaryLine(passing.out, 7)).toContain('通った');
    // ②：⑦ は、cwd のリポジトリ（S）を見て判定する（囮を見たなら、この sha は読めず、守る場所の名前も出ない）
    const failing = runBody({ env: polluted, stdin: pushLine(bad), cmds: { 7: real7 } });
    expect(failing.code).toBe(1);
    expect(failing.out).toContain('変えた：apps/catcha/src/prey/a.ts');
    // ③：囮は、refs・HEAD・オブジェクトの数・ファイルが、何も変わらない
    const after = snapshot(decoy);
    expect(after.refs).toBe(before.refs);
    expect(after.head).toBe(before.head);
    expect(after.objects).toBe(before.objects);
    expect(after).toEqual(before);
  });

  test('外す環境変数の一覧は、本体の中に書き写されていない（git rev-parse --local-env-vars から読む）。一覧は git の出力と同じ', () => {
    const code = fs
      .readFileSync(BODY, 'utf8')
      .split('\n')
      .filter((l) => !l.trim().startsWith('#'))
      .join('\n');
    expect(code).toContain('git rev-parse --local-env-vars');
    expect(code).not.toMatch(/GIT_[A-Z_]{3,}/);
    const fromGit = spawnSync('git', ['rev-parse', '--local-env-vars'], { encoding: 'utf8' }).stdout.split('\n').filter((l) => l !== '');
    expect(gitLocalEnvNames()).toEqual(fromGit);
    expect(fromGit.length).toBeGreaterThan(5);
  });
});

describe('入口の 1 行（`.git/hooks/pre-push`）：仮のリポジトリの中の本物の git push（NFR4.6・V5）', () => {
  // infrastructure-specification.md の 5 章の 1 行。書き換える所はない（打つ場所の cwd が、対象のリポジトリ）。
  const ENTRY_ONE_LINER =
    'printf \'#!/bin/sh\\nexec bash "$(git rev-parse --show-toplevel)/apps/catcha/scripts/pre-push-checks.sh" "$@"\\n\' > "$(git rev-parse --git-path hooks/pre-push)" && chmod +x "$(git rev-parse --git-path hooks/pre-push)"';
  const EXPECTED_HOOK = '#!/bin/sh\nexec bash "$(git rev-parse --show-toplevel)/apps/catcha/scripts/pre-push-checks.sh" "$@"\n';

  function typeOneLiner(dir: string, shell: string) {
    return spawnSync(shell, ['-c', ENTRY_ONE_LINER], { cwd: dir, encoding: 'utf8', env: cleanEnv() });
  }

  /** 入口を入れた仮のリポジトリ（本体の写しと、送り先の bare）。 */
  function pushRig(shell = BASH) {
    const work = makeSandbox('push');
    const remote = makeSandbox('remote', true);
    writeIn(work, 'apps/catcha/scripts/pre-push-checks.sh', fs.readFileSync(BODY, 'utf8'));
    writeIn(work, 'apps/catcha/scripts/check-guarded-paths.mjs', fs.readFileSync(GUARD_SCRIPT, 'utf8'));
    writeIn(work, 'apps/catcha/src/prey/a.ts', 'export const a = 1;\n');
    const base = commitAll(work, 'base');
    writeIn(work, GUARDED, guardedList(base));
    writeIn(work, ALLOW, '# 試験\n');
    commitAll(work, 'lists');
    gitOk(work, ['remote', 'add', 'origin', remote]);
    const typed = typeOneLiner(work, shell);
    return { work, remote, typed, hook: path.join(work, '.git', 'hooks', 'pre-push') };
  }

  /** 見たこと（V5）：端末でない（パイプの）git push では、pre-push の出力は、標準出力に出る。標準出力と標準エラーの両方を見る。 */
  const both = (r: { stdout: string; stderr: string }) => `${r.stdout}${r.stderr}`;

  const pushEnv = (cmds: Cmds, extra: Record<string, string> = {}): Record<string, string> => {
    const env: Record<string, string> = { PATH: `${fakeBin}${path.delimiter}${process.env.PATH ?? ''}`, FAKE_DOCKER: 'up', ...extra };
    // ⑦ は、替えない（本体の既定の命令。アプリのフォルダは、本体の置き場所から決まる）。①〜⑥ だけ、偽の命令に替える
    const all: Cmds = { 1: 'true', 2: 'true', 3: 'true', 4: 'true', 5: 'true', 6: 'true', ...cmds };
    for (const [n, cmd] of Object.entries(all)) env[`PREPUSH_TEST_CMD_${n}`] = cmd;
    return env;
  };

  test('1 行を打つと、決めた文のファイルができ、実行の印が付く（bash でも zsh でも同じ）。pre-push の場所は、git が答える', () => {
    const shells = [BASH, ...(fs.existsSync('/bin/zsh') ? ['/bin/zsh'] : [])];
    for (const shell of shells) {
      const rig = pushRig(shell);
      expect({ shell, code: rig.typed.status, err: rig.typed.stderr }).toEqual({ shell, code: 0, err: '' });
      expect(fs.readFileSync(rig.hook, 'utf8')).toBe(EXPECTED_HOOK);
      expect((fs.statSync(rig.hook).mode & 0o111) !== 0).toBe(true);
      expect(gitOk(rig.work, ['rev-parse', '--git-path', 'hooks/pre-push']).trim()).toBe('.git/hooks/pre-push');
    }
    // 入口の文字は、bash と本体の道だけ（鍵・あて先を書かない）
    expect(EXPECTED_HOOK).not.toMatch(/key|token|password|secret|http|[a-z0-9]@[a-z]/i);
  });

  test('手順の文書（docs/release/pre-push.md）の 1 行が、決めた 1 行（infrastructure-specification.md の 5 章）と、同じ文字。外す 1 行・飛ばす文も書いてある', () => {
    const doc = fs.readFileSync(path.join(repoRoot, 'docs/release/pre-push.md'), 'utf8');
    expect(doc.split('\n')).toContain(ENTRY_ONE_LINER);
    expect(doc).toContain('rm "$(git rev-parse --git-path hooks/pre-push)"');
    expect(doc).toContain('git push --no-verify');
    expect(doc).toContain('`ln -sf` ではなく `printf` にした理由');
    expect(doc).toContain('rive/');
  });

  test('本物の git push：全部通る → 送れる（送り先に ref ができる）。1 つ壊す → 送れない（送り先に ref ができない）', () => {
    const rig = pushRig();
    const ok = git(rig.work, ['push', 'origin', 'HEAD:refs/heads/ok'], { env: pushEnv({}) });
    expect({ code: ok.code, err: ok.stderr }).toMatchObject({ code: 0 });
    expect(gitOk(rig.remote, ['for-each-ref', '--format=%(refname)']).split('\n')).toContain('refs/heads/ok');
    expect(both(ok)).toContain('全部の確かめを通った');
    const ng = git(rig.work, ['push', 'origin', 'HEAD:refs/heads/ng'], { env: pushEnv({ 2: 'echo BROKEN-JEST; exit 1' }) });
    expect(ng.code).not.toBe(0);
    expect(both(ng)).toContain('② Jest（アプリ）');
    expect(both(ng)).toContain('BROKEN-JEST');
    expect(gitOk(rig.remote, ['for-each-ref', '--format=%(refname)']).split('\n')).not.toContain('refs/heads/ng');
  });

  test('本物の git push で、守る場所を変えた線は送れない（⑦ が止める）。基準を含まない線（orphan）は、見張りの外で送れる。--no-verify は、飛ばせる', () => {
    const rig = pushRig();
    writeIn(rig.work, 'apps/catcha/src/prey/a.ts', 'export const a = 2;\n');
    commitAll(rig.work, 'change guarded');
    const blocked = git(rig.work, ['push', 'origin', 'HEAD:refs/heads/changed'], { env: pushEnv({}) });
    expect(blocked.code).not.toBe(0);
    expect(both(blocked)).toContain('変えた：apps/catcha/src/prey/a.ts');
    expect(gitOk(rig.remote, ['for-each-ref', '--format=%(refname)']).split('\n')).not.toContain('refs/heads/changed');
    const skipped = git(rig.work, ['push', '--no-verify', 'origin', 'HEAD:refs/heads/changed'], { env: pushEnv({}) });
    expect(skipped.code).toBe(0);
    expect(gitOk(rig.remote, ['for-each-ref', '--format=%(refname)']).split('\n')).toContain('refs/heads/changed');
    // 基準を含まない線（main のような）
    gitOk(rig.work, ['checkout', '-q', '--orphan', 'orphan']);
    gitOk(rig.work, ['rm', '-rfq', '--ignore-unmatch', '.']);
    writeIn(rig.work, 'apps/catcha/scripts/pre-push-checks.sh', fs.readFileSync(BODY, 'utf8'));
    writeIn(rig.work, 'apps/catcha/scripts/check-guarded-paths.mjs', fs.readFileSync(GUARD_SCRIPT, 'utf8'));
    writeIn(rig.work, 'apps/catcha/src/prey/a.ts', 'orphan\n');
    commitAll(rig.work, 'orphan');
    gitOk(rig.work, ['checkout', '-q', '-f', 'main']); // 一覧のある線に戻る（今の HEAD）
    const free = git(rig.work, ['push', 'origin', 'orphan:refs/heads/orphan-line'], { env: pushEnv({}) });
    expect(free.code).toBe(0);
    expect(both(free)).toContain('見張りの外');
  });

  test('入口が実際に受け取る標準入力の行の形と、pre-push の中の環境変数を、実際に見る（見たことは code-summary.md に書く）', () => {
    const rig = pushRig();
    const record = makeTempTree('record');
    const hook = [
      '#!/bin/sh',
      'cat > "$RECORD_DIR/stdin.txt"',
      'env | sed -n "s/=.*//p" | grep "^GIT_" | sort > "$RECORD_DIR/env-names.txt"',
      'printf "%s\\n" "${GIT_DIR-<unset>}" > "$RECORD_DIR/git-dir.txt"',
      'printf "%s\\n" "${GIT_WORK_TREE-<unset>}" > "$RECORD_DIR/git-work-tree.txt"',
      'printf "%s\\n" "${GIT_INDEX_FILE-<unset>}" > "$RECORD_DIR/git-index-file.txt"',
      'pwd -P > "$RECORD_DIR/cwd.txt"',
      'printf "%s\\n" "$#" > "$RECORD_DIR/argc.txt"',
      'exit 0',
    ].join('\n');
    fs.writeFileSync(rig.hook, `${hook}\n`, { mode: 0o755 });
    const head = gitOk(rig.work, ['rev-parse', 'HEAD']).trim();
    const first = git(rig.work, ['push', 'origin', 'HEAD:refs/heads/newbranch'], { env: { RECORD_DIR: record } });
    expect(first.code).toBe(0);
    const stdinNew = fs.readFileSync(path.join(record, 'stdin.txt'), 'utf8');
    expect(stdinNew).toBe(`HEAD ${head} refs/heads/newbranch ${ZEROS}\n`); // 見たまま：HEAD を送ると、局所の ref は「HEAD」。新しい線：送り先の sha は全部 0
    // 名前（main）で送ると、局所の ref は、refs/heads/main
    const byName = git(rig.work, ['push', 'origin', 'main:refs/heads/viamain'], { env: { RECORD_DIR: record } });
    expect(byName.code).toBe(0);
    expect(fs.readFileSync(path.join(record, 'stdin.txt'), 'utf8')).toBe(`refs/heads/main ${head} refs/heads/viamain ${ZEROS}\n`);
    // 2 回目：送り先に ref がある状態で、1 つ進めて送る
    writeIn(rig.work, 'apps/catcha/src/other.ts', 'x\n');
    const next = commitAll(rig.work, 'next');
    const second = git(rig.work, ['push', 'origin', 'HEAD:refs/heads/newbranch'], { env: { RECORD_DIR: record } });
    expect(second.code).toBe(0);
    expect(fs.readFileSync(path.join(record, 'stdin.txt'), 'utf8')).toBe(`HEAD ${next} refs/heads/newbranch ${head}\n`);
    // 消す送り：局所の sha が全部 0
    const del = git(rig.work, ['push', 'origin', ':refs/heads/newbranch'], { env: { RECORD_DIR: record } });
    expect(del.code).toBe(0);
    expect(fs.readFileSync(path.join(record, 'stdin.txt'), 'utf8')).toBe(`(delete) ${ZEROS} refs/heads/newbranch ${next}\n`);
    // 注釈つきのタグ：局所の sha は、タグの物の sha（コミットの sha ではない）
    gitOk(rig.work, ['tag', '-a', 'v-test', '-m', 'annotated']);
    const tagSha = gitOk(rig.work, ['rev-parse', 'v-test']).trim();
    expect(tagSha).not.toBe(next);
    const tagPush = git(rig.work, ['push', 'origin', 'refs/tags/v-test'], { env: { RECORD_DIR: record } });
    expect(tagPush.code).toBe(0);
    expect(fs.readFileSync(path.join(record, 'stdin.txt'), 'utf8')).toBe(`refs/tags/v-test ${tagSha} refs/tags/v-test ${ZEROS}\n`);
    // 見たままを出す（値は、パスと名前だけ。秘密はない）
    const seen = ['env-names.txt', 'git-dir.txt', 'git-work-tree.txt', 'git-index-file.txt', 'cwd.txt', 'argc.txt'].map(
      (f) => `${f}: ${fs.readFileSync(path.join(record, f), 'utf8').trim().replace(rig.work, '<仮のリポジトリ>').replace(/\n/g, ' ')}`,
    );
    // eslint-disable-next-line no-console
    console.info(`[V5 入口が実際に見た物]\n${seen.join('\n')}`);
    expect(fs.readFileSync(path.join(record, 'cwd.txt'), 'utf8').trim()).toBe(fs.realpathSync(rig.work));
  });

  test('本体のファイルがない作業フォルダから送ると、入口は 0 でない終わりの番号で止まる（送れない）。bash の知らせに、探した道が出る', () => {
    const rig = pushRig();
    fs.rmSync(path.join(rig.work, 'apps/catcha/scripts/pre-push-checks.sh'));
    const r = git(rig.work, ['push', 'origin', 'HEAD:refs/heads/nobody'], { env: pushEnv({}) });
    expect(r.code).not.toBe(0);
    expect(r.stderr).toContain('apps/catcha/scripts/pre-push-checks.sh');
    expect(gitOk(rig.remote, ['for-each-ref', '--format=%(refname)']).split('\n')).not.toContain('refs/heads/nobody');
  });
});

test('本物の本体は、bash 3.2 の構文で読める（bash -n）', () => {
  const r = spawnSync(BASH, ['-n', BODY], { encoding: 'utf8' });
  expect({ code: r.status, err: r.stderr }).toEqual({ code: 0, err: '' });
  expect(spawnSync(BASH, ['--version'], { encoding: 'utf8' }).stdout).toMatch(/version 3\./);
});
