/**
 * u4-checks（NFR8.1〜NFR8.4）：⑦ 守る場所の差分の検査（`scripts/check-guarded-paths.mjs`）。
 * 本物のスクリプトを、使い捨ての仮のリポジトリ（`apps/catcha/.tmp-git/` の下。終わったら消す）で動かす。仮のリポジトリの中の一覧は、試験が書く。
 * 基準の本物の sha（327cf11…）は、ここでは使わない。仮のリポジトリの最初のコミットの sha を、一覧の `base` の行に書く。
 * git は、局所の環境変数（`git rev-parse --local-env-vars`）を外した環境で呼ぶ。GIT_DIR などを別の仮のリポジトリに向けても、そちらには何も書かれない。
 */
import { spawnSync } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';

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

const SCRIPT = path.join(appRoot, 'scripts', 'check-guarded-paths.mjs');
const GUARDED = 'apps/catcha/scripts/guarded-paths.txt';
const ALLOW = 'apps/catcha/scripts/guarded-allow.txt';
const ZEROS = '0'.repeat(40);

function guardedList(base: string, extra = ''): string {
  return [
    '# 試験の一覧',
    `base ${base}`,
    'path apps/catcha/src/prey/',
    'path apps/catcha/src/ui/PlayField.tsx',
    'path apps/catcha/src/screens/Prey*Screen.tsx',
    'path apps/catcha/__tests__/ui/soundProbe.test.ts',
    extra,
    '',
  ].join('\n');
}
const ALLOW_HEADER = '# 許しの一覧（試験）\n';

let S: string; // 仮のリポジトリ
let c0: string; // 基準（一覧のない、最初のコミット）
let c1: string; // 基準を含む線の、一覧が入ったコミット（変更なし）

function resetTo(sha: string): void {
  gitOk(S, ['checkout', '-q', '-f', '-B', 'work', sha]);
  gitOk(S, ['clean', '-fdq']);
}

/** `parent` から、`mutate` で作業中のファイルを変えて、コミットを 1 つ作る。終わったら、作業の位置を c1 に戻す（今の HEAD は、一覧のある c1）。 */
function build(parent: string, mutate: (dir: string) => void, message = 'variant'): string {
  resetTo(parent);
  mutate(S);
  const sha = commitAll(S, message);
  resetTo(c1);
  return sha;
}
const fromC1 = (mutate: (dir: string) => void) => build(c1, mutate);

function guard(args: string[], options: { cwd?: string; env?: NodeJS.ProcessEnv } = {}) {
  const r = spawnSync('node', [SCRIPT, ...args], { cwd: options.cwd ?? S, encoding: 'utf8', env: options.env ?? cleanEnv() });
  return { code: r.status, out: `${r.stdout}${r.stderr}`, stdout: r.stdout };
}

/** 許しの一覧を読む（試験のための部品。スクリプトの読み方と同じ形：`allow <道> # 理由`、理由は必須）。形が違う行は `bad` に出す。 */
function readAllowList(text: string): { entries: string[]; bad: string[] } {
  const entries: string[] = [];
  const bad: string[] = [];
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (line === '' || line.startsWith('#')) continue;
    const m = /^allow[ \t]+(\S.*?)[ \t]+#[ \t]*(\S.*)$/.exec(line);
    if (m) entries.push(m[1]);
    else bad.push(line);
  }
  return { entries, bad };
}

/**
 * 守る場所の道が、`root` の中に実在するかを見る。許しの一覧にある道（同じ文字・許しのフォルダの下）は、除く（許して消した・名前を変えた物は、ないのが正しい）。
 * `*` を含む形は、1 つ以上のファイルに当たること。`*` を含まない形は、あって、末尾の `/` と実物の形（フォルダ）が合うこと。問題があれば、文で返す。
 */
function guardedPathProblems(paths: string[], allowEntries: string[], root: string): string[] {
  const problems: string[] = [];
  for (const p of paths) {
    if (allowEntries.some((a) => a === p || (a.endsWith('/') && p.startsWith(a)))) continue;
    if (p.includes('*')) {
      const dir = path.join(root, path.dirname(p));
      const source = path.basename(p).split('*').map((s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('[^/]*');
      const hits = fs.existsSync(dir) ? fs.readdirSync(dir).filter((n) => new RegExp(`^${source}$`).test(n)).length : 0;
      if (hits === 0) problems.push(`${p}：当たるファイルがない`);
    } else if (!fs.existsSync(path.join(root, p))) {
      problems.push(`${p}：ない`);
    } else if (p.endsWith('/') !== fs.statSync(path.join(root, p)).isDirectory()) {
      problems.push(`${p}：末尾の / と実物の形（フォルダか）が合わない`);
    }
  }
  return problems;
}

beforeAll(() => {
  S = makeSandbox('guard');
  writeIn(S, 'apps/catcha/src/prey/a.ts', 'export const a = 1;\n');
  writeIn(S, 'apps/catcha/src/prey/b.ts', 'export const b = 1;\n');
  writeIn(S, 'apps/catcha/src/ui/PlayField.tsx', 'export const f = 1;\n');
  writeIn(S, 'apps/catcha/src/screens/PreyFirstScreen.tsx', 'export const s = 1;\n');
  writeIn(S, 'apps/catcha/src/screens/HomeScreen.tsx', 'export const h = 1;\n');
  writeIn(S, 'apps/catcha/__tests__/ui/soundProbe.test.ts', 'test("x", () => {});\n');
  writeIn(S, 'apps/catcha/src/other.ts', 'export const o = 1;\n');
  c0 = commitAll(S, 'base');
  writeIn(S, GUARDED, guardedList(c0));
  writeIn(S, ALLOW, ALLOW_HEADER);
  c1 = commitAll(S, 'lists');
  resetTo(c1);
});
afterAll(removeSandboxes);

describe('基準を含む線（変更なし・変更あり）', () => {
  test('守る場所に変更なし → 0（通った）。守る場所の外を変えても → 0', () => {
    const same = guard([c1]);
    expect(same.code).toBe(0);
    expect(same.out).toContain('結果：通った');
    const outside = fromC1((d) => {
      writeIn(d, 'apps/catcha/src/other.ts', 'export const o = 2;\n');
      writeIn(d, 'apps/catcha/src/screens/HomeScreen.tsx', 'export const h = 2;\n');
      writeIn(d, 'docs/new.md', 'x\n');
    });
    const r = guard([outside]);
    expect(r.code).toBe(0);
    expect(r.out).toContain('結果：通った');
  });

  test('守る場所のファイルを 1 つ変えた → 1。変えたファイルの名前が出る（ほかの名前は出ない）', () => {
    const sha = fromC1((d) => writeIn(d, 'apps/catcha/src/prey/a.ts', 'export const a = 2;\n'));
    const r = guard([sha]);
    expect(r.code).toBe(1);
    expect(r.out).toContain('変えた：apps/catcha/src/prey/a.ts');
    expect(r.out).not.toContain('prey/b.ts');
    expect(r.out).toContain('結果：失敗');
  });

  test('フォルダの下に新しいファイルを足した → 1', () => {
    const sha = fromC1((d) => writeIn(d, 'apps/catcha/src/prey/deep/new.ts', 'x\n'));
    const r = guard([sha]);
    expect(r.code).toBe(1);
    expect(r.out).toContain('変えた：apps/catcha/src/prey/deep/new.ts');
  });

  test('消した → 1（消した名前が出る）。ファイルの項目（PlayField.tsx）を消しても同じ', () => {
    const sha = fromC1((d) => {
      fs.rmSync(path.join(d, 'apps/catcha/src/prey/b.ts'));
      fs.rmSync(path.join(d, 'apps/catcha/src/ui/PlayField.tsx'));
    });
    const r = guard([sha]);
    expect(r.code).toBe(1);
    expect(r.out).toContain('変えた：apps/catcha/src/prey/b.ts');
    expect(r.out).toContain('変えた：apps/catcha/src/ui/PlayField.tsx');
  });

  test('名前を変えた → 1。守る場所の中で変えると、古い名前と新しい名前の両方が出る', () => {
    const sha = fromC1((d) => gitOk(d, ['mv', 'apps/catcha/src/prey/a.ts', 'apps/catcha/src/prey/renamed.ts']));
    const r = guard([sha]);
    expect(r.code).toBe(1);
    expect(r.out).toContain('変えた：apps/catcha/src/prey/a.ts');
    expect(r.out).toContain('変えた：apps/catcha/src/prey/renamed.ts');
  });

  test('名前を変えて、守る場所の外へ出した → 1（古い名前が出る）。外から中へ入れた → 1（新しい名前が出る）', () => {
    const out = fromC1((d) => gitOk(d, ['mv', 'apps/catcha/src/prey/a.ts', 'apps/catcha/src/elsewhere.ts']));
    const outResult = guard([out]);
    expect(outResult.code).toBe(1);
    expect(outResult.out).toContain('変えた：apps/catcha/src/prey/a.ts');
    const into = fromC1((d) => gitOk(d, ['mv', 'apps/catcha/src/other.ts', 'apps/catcha/src/prey/other.ts']));
    const inResult = guard([into]);
    expect(inResult.code).toBe(1);
    expect(inResult.out).toContain('変えた：apps/catcha/src/prey/other.ts');
  });

  test('`*` の形（Prey*Screen.tsx）に当たるファイルを足した・変えた → 1。当たらない名前・別の深さの名前 → 0（`*` は `/` をまたがない）', () => {
    const hit = fromC1((d) => writeIn(d, 'apps/catcha/src/screens/PreySecondScreen.tsx', 'x\n'));
    const hitResult = guard([hit]);
    expect(hitResult.code).toBe(1);
    expect(hitResult.out).toContain('変えた：apps/catcha/src/screens/PreySecondScreen.tsx');
    const edited = fromC1((d) => writeIn(d, 'apps/catcha/src/screens/PreyFirstScreen.tsx', 'export const s = 2;\n'));
    expect(guard([edited]).code).toBe(1);
    const miss = fromC1((d) => {
      writeIn(d, 'apps/catcha/src/screens/OtherScreen.tsx', 'x\n');
      writeIn(d, 'apps/catcha/src/screens/sub/PreyDeepScreen.tsx', 'x\n');
    });
    expect(guard([miss]).code).toBe(0);
  });

  test('音の試験のファイル（一覧に書いた実際のファイル名）を変えた → 1', () => {
    const sha = fromC1((d) => writeIn(d, 'apps/catcha/__tests__/ui/soundProbe.test.ts', 'test("y", () => {});\n'));
    const r = guard([sha]);
    expect(r.code).toBe(1);
    expect(r.out).toContain('変えた：apps/catcha/__tests__/ui/soundProbe.test.ts');
  });
});

describe('許しの一覧（送るコミットの中から読む）', () => {
  test('許しの一覧に道がある（同じ文字）→ 0。通した件数を知らせる', () => {
    const sha = fromC1((d) => {
      writeIn(d, 'apps/catcha/src/prey/a.ts', 'export const a = 3;\n');
      writeIn(d, ALLOW, `${ALLOW_HEADER}allow apps/catcha/src/prey/a.ts # 試験のため\n`);
    });
    const r = guard([sha]);
    expect(r.code).toBe(0);
    expect(r.out).toContain('許しの一覧で通した変更が 1 件');
  });

  test('許しは、変えた道ごと：許した 1 つだけが外れ、ほかの変更は、止まる（名前が出る）', () => {
    const sha = fromC1((d) => {
      writeIn(d, 'apps/catcha/src/prey/a.ts', 'export const a = 4;\n');
      writeIn(d, 'apps/catcha/src/prey/b.ts', 'export const b = 4;\n');
      writeIn(d, ALLOW, `${ALLOW_HEADER}allow apps/catcha/src/prey/a.ts # a だけ\n`);
    });
    const r = guard([sha]);
    expect(r.code).toBe(1);
    expect(r.out).toContain('変えた：apps/catcha/src/prey/b.ts');
    expect(r.out).not.toContain('変えた：apps/catcha/src/prey/a.ts');
  });

  test('フォルダを許すと、その下の変更が全部許される。`*` の形は、同じ文字で許す。名前の変更は、古い名前と新しい名前の両方を許す', () => {
    const folder = fromC1((d) => {
      writeIn(d, 'apps/catcha/src/prey/a.ts', 'export const a = 5;\n');
      writeIn(d, 'apps/catcha/src/prey/deep/new.ts', 'x\n');
      writeIn(d, ALLOW, `${ALLOW_HEADER}allow apps/catcha/src/prey/ # フォルダごと\n`);
    });
    expect(guard([folder]).code).toBe(0);
    const glob = fromC1((d) => {
      writeIn(d, 'apps/catcha/src/screens/PreyThirdScreen.tsx', 'x\n');
      writeIn(d, ALLOW, `${ALLOW_HEADER}allow apps/catcha/src/screens/Prey*Screen.tsx # 同じ文字\n`);
    });
    expect(guard([glob]).code).toBe(0);
    const rename = fromC1((d) => {
      gitOk(d, ['mv', 'apps/catcha/src/prey/a.ts', 'apps/catcha/src/prey/renamed.ts']);
      writeIn(d, ALLOW, `${ALLOW_HEADER}allow apps/catcha/src/prey/a.ts # 古い名前\n`);
    });
    const half = guard([rename]);
    expect(half.code).toBe(1); // 古い名前だけ許しても、新しい名前が残る
    expect(half.out).toContain('変えた：apps/catcha/src/prey/renamed.ts');
    expect(half.out).not.toContain('変えた：apps/catcha/src/prey/a.ts');
    const both = fromC1((d) => {
      gitOk(d, ['mv', 'apps/catcha/src/prey/a.ts', 'apps/catcha/src/prey/renamed.ts']);
      writeIn(d, ALLOW, `${ALLOW_HEADER}allow apps/catcha/src/prey/a.ts # 古い名前\nallow apps/catcha/src/prey/renamed.ts # 新しい名前\n`);
    });
    expect(guard([both]).code).toBe(0);
  });

  test('許しの一覧を、作業中のファイルだけに書いた（送るコミットの中にない）→ 許されず 1', () => {
    const sha = fromC1((d) => writeIn(d, 'apps/catcha/src/prey/a.ts', 'export const a = 6;\n'));
    writeIn(S, ALLOW, `${ALLOW_HEADER}allow apps/catcha/src/prey/a.ts # 作業中のファイルにだけ書いた\n`); // 記録していない
    expect(fs.readFileSync(path.join(S, ALLOW), 'utf8')).toContain('allow apps/catcha/src/prey/a.ts');
    const r = guard([sha]);
    expect(r.code).toBe(1);
    expect(r.out).toContain('変えた：apps/catcha/src/prey/a.ts');
    resetTo(c1);
  });

  test('守る場所の一覧も、送るコミットの中から読む：作業中の一覧に道を足しても、送るコミットの一覧が正', () => {
    const sha = fromC1((d) => writeIn(d, 'apps/catcha/src/other.ts', 'export const o = 9;\n')); // 守る場所の外
    writeIn(S, GUARDED, guardedList(c0, 'path apps/catcha/src/other.ts')); // 作業中だけで、守る場所を増やす
    expect(guard([sha]).code).toBe(0);
    resetTo(c1);
  });

  test('許しの一覧が、送るコミットの中にない・中身が全くない・理由のない行がある → 止まる（1）。コメントだけは、よい', () => {
    const none = fromC1((d) => fs.rmSync(path.join(d, ALLOW)));
    const noneResult = guard([none]);
    expect(noneResult.code).toBe(1);
    expect(noneResult.out).toContain('guarded-allow.txt が、送るコミット');
    const emptyFile = fromC1((d) => writeIn(d, ALLOW, ''));
    expect(guard([emptyFile]).code).toBe(1);
    const noReason = fromC1((d) => writeIn(d, ALLOW, `${ALLOW_HEADER}allow apps/catcha/src/prey/a.ts\n`));
    const noReasonResult = guard([noReason]);
    expect(noReasonResult.code).toBe(1);
    expect(noReasonResult.out).toContain('理由が要る');
    const commentOnly = fromC1((d) => writeIn(d, ALLOW, '# コメントだけ\n'));
    expect(guard([commentOnly]).code).toBe(0);
  });
});

describe('基準を含まない線・消す送り・基準がない複製・一覧が壊れている', () => {
  /** 基準を含まない、つながりのない線（orphan）の先頭のコミット。`withLists` が true なら、その線にも一覧を置く。 */
  function orphan(withLists: boolean): string {
    gitOk(S, ['checkout', '-q', '-f', '--orphan', `orphan${withLists ? 'L' : 'N'}${Date.now()}`]);
    gitOk(S, ['rm', '-rfq', '--ignore-unmatch', '.']);
    gitOk(S, ['clean', '-fdq']);
    writeIn(S, 'apps/catcha/src/prey/a.ts', 'export const a = "orphan changed";\n');
    if (withLists) {
      writeIn(S, GUARDED, guardedList(c0));
      writeIn(S, ALLOW, ALLOW_HEADER);
    }
    const sha = commitAll(S, 'orphan');
    resetTo(c1);
    return sha;
  }

  test('基準を含まない線（守る場所を変えていても）→ 見張りの外で 0。一覧が、その線にあってもなくても同じ（なければ、今の HEAD の一覧の基準で判る）', () => {
    for (const withLists of [true, false]) {
      const sha = orphan(withLists);
      expect(git(S, ['merge-base', '--is-ancestor', c0, sha]).code).toBe(1); // 本当に、基準を含まない
      const r = guard([sha]);
      expect({ withLists, code: r.code }).toEqual({ withLists, code: 0 });
      expect(r.out).toContain('見張りの外');
      expect(r.out).toContain('結果：見張りの外');
      expect(r.out).not.toContain('変えた：');
    }
  });

  test('消すための送り（全部 0 の sha）→ 見張りの外で 0（git を呼ばずに通す）', () => {
    const r = guard([ZEROS]);
    expect(r.code).toBe(0);
    expect(r.out).toContain('見張りの外');
    expect(r.out).toContain('結果：見張りの外');
  });

  test('行が 0 個（引数なし）→ 「送る物がない」で 0', () => {
    const r = guard([]);
    expect(r.code).toBe(0);
    expect(r.out).toContain('送る物がない');
    expect(r.out).toContain('結果：送る物がない');
  });

  test('基準がこの複製にない（一覧の base が、複製にないコミット）→ 1。「基準が見つからない」と、別の文で知らせる（守る場所を変えた、の文ではない）', () => {
    const sha = fromC1((d) => writeIn(d, GUARDED, guardedList('1'.repeat(40))));
    const r = guard([sha]);
    expect(r.code).toBe(1);
    expect(r.out).toContain('基準が見つからない');
    expect(r.out).not.toContain('守る場所を、基準');
    expect(r.out).not.toContain('見張りの外');
  });

  test('守る場所の一覧が空（path の行がない）・base の行がない・base が 2 行・形が違う・全くの空 → 止まる（1）', () => {
    const cases: [string, string, string][] = [
      ['pathなし', `base ${c0}\n`, '空（path の行が 1 つもない）'],
      ['baseなし', 'path apps/catcha/src/prey/\n', 'base の行がない'],
      ['base2行', `base ${c0}\nbase ${c0}\npath apps/catcha/src/prey/\n`, 'base の行が 2 つ以上ある'],
      ['短いsha', 'base 327cf11\npath apps/catcha/src/prey/\n', 'sha 全部の文字（16 進）でない'],
      ['読めない行', `base ${c0}\npath apps/catcha/src/prey/\nwhat is this\n`, '読めない行がある'],
      ['絶対の道', `base ${c0}\npath /etc/passwd\n`, '相対の形でない'],
      ['全くの空', '', 'base の行がない'],
    ];
    for (const [name, text, fragment] of cases) {
      const sha = fromC1((d) => writeIn(d, GUARDED, text));
      const r = guard([sha]);
      expect({ name, code: r.code }).toEqual({ name, code: 1 });
      expect({ name, has: r.out.includes(fragment) }).toEqual({ name, has: true });
      expect(r.out).toContain('結果：失敗');
    }
  });

  test('基準を含む古い線で、一覧が送るコミットの中にない → 「見張りの外」にせず、止める（1）。今の HEAD の一覧があっても', () => {
    const old = build(c0, (d) => writeIn(d, 'apps/catcha/src/prey/a.ts', 'export const a = "old line";\n'));
    expect(git(S, ['show', `${old}:${GUARDED}`]).code).not.toBe(0); // 送るコミットに一覧がない
    const r = guard([old]);
    expect(r.code).toBe(1);
    expect(r.out).toContain('送るコミット');
    expect(r.out).toContain('の中にない');
    expect(r.out).not.toContain('見張りの外');
  });

  test('一覧が、送るコミットにも今の HEAD にもない → 止める（1）', () => {
    const old = build(c0, (d) => writeIn(d, 'apps/catcha/src/other.ts', 'export const o = 5;\n'));
    resetTo(c0); // HEAD も、一覧のない c0
    const r = guard([old]);
    expect(r.code).toBe(1);
    expect(r.out).toContain('今の HEAD にもない');
    resetTo(c1);
  });

  test('読めない sha（この複製にない・形が違う）→ 1', () => {
    expect(guard(['f'.repeat(40)]).code).toBe(1);
    expect(guard(['not-a-sha']).code).toBe(1);
  });
});

describe('注釈つきのタグ・複数の sha・知らせ', () => {
  test('注釈つきのタグの sha → コミットに直して見る（変えていれば 1、変えていなければ 0）', () => {
    const changed = fromC1((d) => writeIn(d, 'apps/catcha/src/prey/a.ts', 'export const a = 7;\n'));
    const clean = fromC1((d) => writeIn(d, 'apps/catcha/src/other.ts', 'export const o = 7;\n'));
    gitOk(S, ['tag', '-a', 'tag-changed', '-m', 'annotated', changed]);
    gitOk(S, ['tag', '-a', 'tag-clean', '-m', 'annotated', clean]);
    const tagChanged = gitOk(S, ['rev-parse', 'tag-changed']).trim();
    const tagClean = gitOk(S, ['rev-parse', 'tag-clean']).trim();
    expect(tagChanged).not.toBe(changed); // タグの物の sha で、コミットの sha ではない
    expect(gitOk(S, ['cat-file', '-t', tagChanged]).trim()).toBe('tag');
    expect(guard([tagChanged]).code).toBe(1);
    expect(guard([tagChanged]).out).toContain('変えた：apps/catcha/src/prey/a.ts');
    expect(guard([tagClean]).code).toBe(0);
  });

  test('まとめて渡す：通る物と止まる物が混じれば 1（止まる物の名前が出る）。全部が外・通るなら 0。外と通るの混じりは「通った」', () => {
    const bad = fromC1((d) => writeIn(d, 'apps/catcha/src/prey/a.ts', 'export const a = 8;\n'));
    const mixed = guard([c1, bad]);
    expect(mixed.code).toBe(1);
    expect(mixed.out).toContain('変えた：apps/catcha/src/prey/a.ts');
    expect(mixed.out).toContain('通った：');
    const outPlusPass = guard([ZEROS, c1]);
    expect(outPlusPass.code).toBe(0);
    expect(outPlusPass.out).toContain('結果：通った');
    expect(guard([ZEROS, ZEROS]).out).toContain('結果：見張りの外');
  });

  test('毎回、「apps/catcha/rive/ は記録されていないので、見張れない」の 1 行を知らせる（通る・止まる・消す送り・行が 0 個）', () => {
    const bad = fromC1((d) => writeIn(d, 'apps/catcha/src/prey/a.ts', 'export const a = 9;\n'));
    for (const args of [[c1], [bad], [ZEROS], []]) {
      const r = guard(args);
      expect(r.out.match(/apps\/catcha\/rive\/ は記録されていないので、見張れない/g)).toHaveLength(1);
    }
  });

  test('出力に、守る場所のファイルの中身（値）が入らない', () => {
    const sha = fromC1((d) => writeIn(d, 'apps/catcha/src/prey/a.ts', 'export const SECRET_BODY_TEXT_77 = 1;\n'));
    const r = guard([sha]);
    expect(r.code).toBe(1);
    expect(r.out).not.toContain('SECRET_BODY_TEXT_77');
  });

  test('git は、読むだけの命令だけ：検査の前後で、仮のリポジトリの全部（refs・HEAD・オブジェクト・ファイル）が変わらない', () => {
    const sha = fromC1((d) => writeIn(d, 'apps/catcha/src/prey/a.ts', 'export const a = 10;\n'));
    const before = snapshot(S);
    expect(guard([sha, c1, ZEROS]).code).toBe(1);
    expect(snapshot(S)).toEqual(before);
  });
});

describe('局所の環境変数（GIT_DIR など）を外す（本人の追加の指示。計画 1.4）', () => {
  /** 別の仮のリポジトリ（囮）。別のコミット・別の一覧を持つ。 */
  function makeDecoy(): string {
    const decoy = makeSandbox('decoy');
    writeIn(decoy, 'apps/catcha/src/prey/a.ts', 'decoy\n');
    const decoyBase = commitAll(decoy, 'decoy base');
    writeIn(decoy, GUARDED, guardedList(decoyBase));
    writeIn(decoy, ALLOW, ALLOW_HEADER);
    commitAll(decoy, 'decoy lists');
    return decoy;
  }
  const pointAt = (decoy: string): NodeJS.ProcessEnv => ({
    ...cleanEnv(),
    GIT_DIR: path.join(decoy, '.git'),
    GIT_WORK_TREE: decoy,
    GIT_INDEX_FILE: path.join(decoy, '.git', 'index'),
  });

  test('局所の環境変数の一覧は、git が答える物（GIT_DIR・GIT_WORK_TREE・GIT_INDEX_FILE を含む）。外した環境には、1 つも残らない', () => {
    const names = gitLocalEnvNames();
    expect(names).toEqual(expect.arrayContaining(['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE']));
    expect(names).toEqual(spawnSync('git', ['rev-parse', '--local-env-vars'], { encoding: 'utf8' }).stdout.split('\n').filter((l) => l !== ''));
    const env = cleanEnv();
    for (const name of names) expect(env[name]).toBeUndefined();
    expect(() => cleanEnv({ GIT_DIR: 'x' })).toThrow();
  });

  test('GIT_DIR・GIT_WORK_TREE・GIT_INDEX_FILE を別の仮のリポジトリに向けて呼んでも、その別のリポジトリには何も書かれず、検査は cwd のリポジトリを見て判定する', () => {
    const decoy = makeDecoy();
    const before = snapshot(decoy);
    const bad = fromC1((d) => writeIn(d, 'apps/catcha/src/prey/a.ts', 'export const a = 11;\n'));
    // cwd のリポジトリ（S）の判定：変えたコミット → 1（名前が出る）、変えていないコミット → 0
    const failing = guard([bad], { env: pointAt(decoy) });
    expect(failing.code).toBe(1);
    expect(failing.out).toContain('変えた：apps/catcha/src/prey/a.ts');
    const passing = guard([c1], { env: pointAt(decoy) });
    expect(passing.code).toBe(0);
    expect(passing.out).toContain('結果：通った');
    // 囮は、refs・HEAD・オブジェクトの数・ファイルが、何も変わらない
    const after = snapshot(decoy);
    expect(after.refs).toBe(before.refs);
    expect(after.head).toBe(before.head);
    expect(after.objects).toBe(before.objects);
    expect(after).toEqual(before);
  });

  test('試験の共通の部品（gitSandbox）も、プロセスの環境に GIT_DIR などがあっても、別の仮のリポジトリに書かない。cwd の仮のリポジトリに書く', () => {
    const decoy = makeDecoy();
    const target = makeSandbox('helper-target');
    const before = snapshot(decoy);
    const saved = { dir: process.env.GIT_DIR, tree: process.env.GIT_WORK_TREE, index: process.env.GIT_INDEX_FILE };
    process.env.GIT_DIR = path.join(decoy, '.git');
    process.env.GIT_WORK_TREE = decoy;
    process.env.GIT_INDEX_FILE = path.join(decoy, '.git', 'index');
    let sha: string;
    try {
      writeIn(target, 'file.txt', 'target\n');
      sha = commitAll(target, 'into target');
    } finally {
      for (const [key, value] of [['GIT_DIR', saved.dir], ['GIT_WORK_TREE', saved.tree], ['GIT_INDEX_FILE', saved.index]] as const) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
    expect(snapshot(decoy)).toEqual(before); // 囮は、何も変わらない
    expect(gitOk(target, ['rev-parse', 'HEAD']).trim()).toBe(sha); // 書かれたのは、target
    expect(gitOk(target, ['cat-file', '-t', sha]).trim()).toBe('commit');
  });

  test('試験の共通の部品は、仮のリポジトリの外を cwd にした git を、止める（本物のリポジトリを書かない安全装置）', () => {
    expect(() => git(repoRoot, ['status'])).toThrow('仮のリポジトリの外');
    expect(() => git(appRoot, ['commit', '--allow-empty', '-m', 'x'])).toThrow('仮のリポジトリの外');
    const plain = makeTempTree('not-a-repo');
    expect(() => git(plain, ['commit', '--allow-empty', '-m', 'x'])).toThrow('仮のリポジトリではない');
  });

  test('スクリプトは、環境変数の一覧を文字で書き写さない（git rev-parse --local-env-vars から読む）', () => {
    const code = fs
      .readFileSync(SCRIPT, 'utf8')
      .split('\n')
      .filter((line) => !/^\s*(\*|\/\/|\/\*)/.test(line))
      .join('\n');
    expect(code).toContain('--local-env-vars');
    expect(code).not.toMatch(/GIT_[A-Z_]{3,}/);
  });
});

describe('本物の一覧（apps/catcha/scripts/guarded-paths.txt・guarded-allow.txt）', () => {
  const real = fs.readFileSync(path.join(appRoot, 'scripts/guarded-paths.txt'), 'utf8');
  const entries = real
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l !== '' && !l.startsWith('#'));
  const paths = entries.filter((l) => l.startsWith('path ')).map((l) => l.slice(5).trim());

  test('base は、基準のコミット全部の文字（327cf11…）が 1 行。それ以外の行は、path だけ', () => {
    expect(entries.filter((l) => l.startsWith('base '))).toEqual(['base 327cf1122b1bbd2f520f80246b983bf6683e38d4']);
    expect(entries.every((l) => l.startsWith('base ') || l.startsWith('path '))).toBe(true);
  });

  test('FR11.2 の道が全部ある（フォルダは末尾が /）。rive/ は書かない（記録されていないため）。音の試験は、実際にあるファイル名', () => {
    const wanted = [
      'apps/catcha/src/prey/',
      'apps/catcha/src/preySetup/',
      'apps/catcha/src/ui/useToySounds.ts',
      'apps/catcha/src/ui/useSoundPreview.ts',
      'apps/catcha/src/ui/soundProbe.ts',
      'apps/catcha/src/ui/PlayField.tsx',
      'apps/catcha/src/ui/PreyKindPicker.tsx',
      'apps/catcha/src/ui/PreyPreview.tsx',
      'apps/catcha/src/ui/PreyStill.tsx',
      'apps/catcha/src/ui/PreyStepCard.tsx',
      'apps/catcha/src/ui/PreviewFpsMeter.tsx',
      'apps/catcha/app/prey/',
      'apps/catcha/src/screens/Prey*Screen.tsx',
      'apps/catcha/assets/sounds/',
      'apps/catcha/scripts/make-sounds.mjs',
      'apps/catcha/scripts/audition/',
      'apps/catcha/__tests__/prey/',
    ];
    for (const want of wanted) expect(paths).toContain(want);
    expect(paths.some((p) => p.includes('rive'))).toBe(false);
    const soundTests = paths.filter((p) => p.endsWith('.test.ts'));
    expect(soundTests.sort()).toEqual(['apps/catcha/__tests__/settings/soundChoice.test.ts', 'apps/catcha/__tests__/ui/soundProbe.test.ts', 'apps/catcha/__tests__/ui/toySounds.test.ts']);
    expect(paths).toHaveLength(wanted.length + soundTests.length);
  });

  const allowText = fs.readFileSync(path.join(appRoot, 'scripts/guarded-allow.txt'), 'utf8');

  test('書いた道は、どれも実際にある（ファイル・フォルダ）。`*` の形は、1 つ以上の実際のファイルに当たる。ただし、許しの一覧にある道は、除いて見る（許して消した・名前を変えた物で、落ちない）', () => {
    expect(guardedPathProblems(paths, readAllowList(allowText).entries, repoRoot)).toEqual([]);
  });

  test('許しの一覧は、中身が全くの空ではなく、どの行も `allow <道> # 理由`（理由は必須）の形。allow の行が増えても、この試験は通る（行の数は見ない）', () => {
    expect(allowText.trim()).not.toBe('');
    expect(readAllowList(allowText).bad).toEqual([]);
  });
});

describe('一覧を見る部品は、本物の一覧でなく、見本の一覧でも試せる（許しの行がある見本で通る）', () => {
  const SAMPLE_ALLOW = [
    '# 使い方のコメント',
    '',
    'allow apps/catcha/src/prey/a.ts # 消す',
    'allow apps/catcha/src/gone/ # フォルダごと許す',
    'allow apps/catcha/src/screens/Prey*Screen.tsx # 同じ文字の形',
    '',
  ].join('\n');

  test('許しの行がある見本でも、形の確かめは通る（bad が空）。理由のない行・形が違う行は、bad に出る', () => {
    const ok = readAllowList(SAMPLE_ALLOW);
    expect(ok.bad).toEqual([]);
    expect(ok.entries).toEqual(['apps/catcha/src/prey/a.ts', 'apps/catcha/src/gone/', 'apps/catcha/src/screens/Prey*Screen.tsx']);
    const bad = readAllowList(`${SAMPLE_ALLOW}allow apps/catcha/src/x.ts\nwhat is this\nallow  # 道がない\n`);
    expect(bad.bad).toEqual(['allow apps/catcha/src/x.ts', 'what is this', 'allow  # 道がない']);
  });

  test('見本の木：許しの行がある一覧でも、実在の確かめは通る。許しの行がないと、消した・名前を変えた道が「ない」と出る', () => {
    const tree = makeTempTree('lists');
    writeIn(tree, 'apps/catcha/src/prey/b.ts', 'x\n'); // a.ts は、消した・名前を変えた
    writeIn(tree, 'apps/catcha/src/screens/Other.tsx', 'x\n'); // Prey*Screen.tsx に当たるファイルは、ない
    writeIn(tree, 'apps/catcha/src/keep/k.ts', 'x\n');
    const guarded = [
      'apps/catcha/src/prey/a.ts',
      'apps/catcha/src/prey/b.ts',
      'apps/catcha/src/gone/',
      'apps/catcha/src/screens/Prey*Screen.tsx',
      'apps/catcha/src/keep/',
    ];
    const withAllow = guardedPathProblems(guarded, readAllowList(SAMPLE_ALLOW).entries, tree);
    expect(withAllow).toEqual([]);
    const without = guardedPathProblems(guarded, [], tree);
    expect(without.map((p) => p.split('：')[0]).sort()).toEqual(
      ['apps/catcha/src/gone/', 'apps/catcha/src/prey/a.ts', 'apps/catcha/src/screens/Prey*Screen.tsx'].sort(),
    );
    // 許しは、書いた道だけに効く（ほかの道の「ない」は、隠さない）
    const partial = guardedPathProblems(guarded, ['apps/catcha/src/prey/a.ts'], tree);
    expect(partial).toHaveLength(2);
    // フォルダがファイルの形になっている（末尾の / と実物の形が違う）のも、見つける
    writeIn(tree, 'apps/catcha/src/file-not-folder', 'x\n');
    expect(guardedPathProblems(['apps/catcha/src/file-not-folder/'], [], tree)).toHaveLength(1);
  });
});
