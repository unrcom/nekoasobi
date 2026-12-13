/**
 * 1.0.0（U1。BR2.3・NFR1.2）：ライセンスの一覧を作るスクリプト（`scripts/make-licenses.mjs`）を、本物のまま、小さな見本の木で動かして確かめる。
 * 見本の `package-lock.json`（小さな物）を一時の場所に置く：本物の `node_modules` には頼らない。本物の `package-lock.json` を読むのは、
 * 「置いてある一覧が、今の `package-lock.json` から作り直した物と合う（古くない）」を見る 1 本だけ（出す先は一時の場所。リポジトリの一覧は書き換えない）。
 */
import { spawnSync } from 'child_process';
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

const root = path.resolve(__dirname, '../..');
const SCRIPT = path.join(root, 'scripts', 'make-licenses.mjs');

type Row = { name: string; version: string; license: string | null; list: string };
type ListFile = { list: string; source: string; sourceSha256: string; count: number; entries: Row[] };

let tree: string;

type LockEntry = { version?: string; license?: unknown; dev?: boolean; devOptional?: boolean; optional?: boolean; peer?: boolean; link?: boolean; name?: string };

/** 見本の木：`package-lock.json` を書く（`packages` の中身を渡す） */
function writeLock(dir: string, packages: Record<string, LockEntry>) {
  fs.writeFileSync(path.join(dir, 'package-lock.json'), JSON.stringify({ name: 'sample', lockfileVersion: 3, packages: { '': { name: 'sample', version: '1.0.0' }, ...packages } }, null, 2));
}

function run(args: string[], cwd: string = tree) {
  const result = spawnSync(process.execPath, [SCRIPT, ...args], { cwd, env: { PATH: process.env.PATH ?? '' } as unknown as NodeJS.ProcessEnv, encoding: 'utf8' });
  return { code: result.status, stdout: result.stdout, stderr: result.stderr, out: `${result.stdout}${result.stderr}` };
}

const outPath = (file: string) => path.join(tree, 'src', 'data', file);
const readList = (file: string): ListFile => JSON.parse(fs.readFileSync(outPath(file), 'utf8')) as ListFile;

beforeEach(() => {
  tree = fs.mkdtempSync(path.join(os.tmpdir(), 'make-licenses-'));
});
afterEach(() => {
  fs.rmSync(tree, { recursive: true, force: true });
});

describe('make-licenses.mjs：npm の部分', () => {
  test('同じ入力から、同じ出力（2 回作って、1 バイトも変わらない。作った時刻を書かない）', () => {
    writeLock(tree, {
      'node_modules/b': { version: '1.0.0', license: 'MIT' },
      'node_modules/a': { version: '2.0.0', license: 'ISC' },
    });
    expect(run(['--root', tree]).code).toBe(0);
    const first = fs.readFileSync(outPath('licenses.npm.json'), 'utf8');
    expect(run(['--root', tree]).code).toBe(0);
    expect(fs.readFileSync(outPath('licenses.npm.json'), 'utf8')).toBe(first);
    expect(first).not.toMatch(/generated|createdAt|timestamp|\d{4}-\d{2}-\d{2}T/i);
  });

  test('開発用（dev: true）は入らない。devOptional・optional・peer は入る（載せすぎの側）。link と根は入らない', () => {
    writeLock(tree, {
      'node_modules/prod': { version: '1.0.0', license: 'MIT' },
      'node_modules/devonly': { version: '1.0.0', license: 'MIT', dev: true },
      'node_modules/devopt': { version: '1.0.0', license: 'MIT', devOptional: true },
      'node_modules/opt': { version: '1.0.0', license: 'MIT', optional: true },
      'node_modules/peerdep': { version: '1.0.0', license: 'MIT', peer: true },
      'node_modules/linked': { link: true, license: 'MIT' },
    });
    run(['--root', tree]);
    expect(readList('licenses.npm.json').entries.map((e) => e.name)).toEqual(['devopt', 'opt', 'peerdep', 'prod']);
  });

  test('1 行の単位は、名前と版の組：同じ名前で版が違えば別の行。同じ組が別の道に 2 つあっても 1 行', () => {
    writeLock(tree, {
      'node_modules/dup': { version: '1.0.0', license: 'MIT' },
      'node_modules/other/node_modules/dup': { version: '1.0.0', license: 'MIT' },
      'node_modules/other/node_modules/dup2': { version: '3.0.0', license: 'MIT', name: 'dup' },
      'node_modules/other': { version: '1.0.0', license: 'ISC' },
    });
    run(['--root', tree]);
    const rows = readList('licenses.npm.json').entries.map((e) => `${e.name}@${e.version}`);
    expect(rows).toEqual(['dup@1.0.0', 'dup@3.0.0', 'other@1.0.0']);
  });

  test('並び：名前の昇順。同じ名前では版の昇順（1.2.0 < 1.10.0 < 2.0.0-beta.1 < 2.0.0。10 は 2 より後）', () => {
    writeLock(tree, {
      'node_modules/z': { version: '1.0.0', license: 'MIT' },
      'node_modules/@s/pkg': { version: '1.0.0', license: 'MIT' },
      'node_modules/m': { version: '2.0.0', license: 'MIT' },
      'node_modules/a/node_modules/m': { version: '1.10.0', license: 'MIT' },
      'node_modules/b/node_modules/m': { version: '1.2.0', license: 'MIT' },
      'node_modules/c/node_modules/m': { version: '2.0.0-beta.1', license: 'MIT' },
      'node_modules/a': { version: '1.0.0', license: 'MIT' },
      'node_modules/b': { version: '1.0.0', license: 'MIT' },
      'node_modules/c': { version: '1.0.0', license: 'MIT' },
    });
    run(['--root', tree]);
    expect(readList('licenses.npm.json').entries.map((e) => `${e.name}@${e.version}`)).toEqual([
      '@s/pkg@1.0.0',
      'a@1.0.0',
      'b@1.0.0',
      'c@1.0.0',
      'm@1.2.0',
      'm@1.10.0',
      'm@2.0.0-beta.1',
      'm@2.0.0',
      'z@1.0.0',
    ]);
  });

  test('先頭の要約：package-lock.json の sha256 と件数。入力が変われば、変わる', () => {
    writeLock(tree, { 'node_modules/a': { version: '1.0.0', license: 'MIT' } });
    run(['--root', tree]);
    const first = readList('licenses.npm.json');
    const lockBytes = fs.readFileSync(path.join(tree, 'package-lock.json'));
    expect(first.sourceSha256).toBe(crypto.createHash('sha256').update(lockBytes).digest('hex'));
    expect(first.count).toBe(1);
    expect(first.entries).toHaveLength(first.count);
    writeLock(tree, { 'node_modules/a': { version: '1.0.0', license: 'MIT' }, 'node_modules/b': { version: '1.0.0', license: 'MIT' } });
    run(['--root', tree]);
    const second = readList('licenses.npm.json');
    expect(second.sourceSha256).not.toBe(first.sourceSha256);
    expect(second.count).toBe(2);
  });

  test('出力の項目は、名前・版・ライセンス名・どの一覧かの 4 つだけ。絶対パス・環境の値・人の名前の形が入らない', () => {
    writeLock(tree, { 'node_modules/a': { version: '1.0.0', license: 'MIT' }, 'node_modules/b': { version: '1.0.0', license: { type: 'ISC' } } });
    const r = run(['--root', tree]);
    const text = fs.readFileSync(outPath('licenses.npm.json'), 'utf8');
    for (const row of readList('licenses.npm.json').entries) expect(Object.keys(row)).toEqual(['name', 'version', 'license', 'list']);
    expect(Object.keys(readList('licenses.npm.json'))).toEqual(['list', 'source', 'sourceSha256', 'count', 'entries']);
    expect(text).not.toContain(tree);
    expect(text).not.toContain(os.homedir());
    expect(text).not.toMatch(/\/Users\/|\/home\/|[A-Za-z]:\\|@[a-z0-9-]+\.(com|jp|net)\b/);
    expect(r.out).not.toContain(tree.replace(/\/$/, '') + '/package');
  });

  test('ライセンス名が lock にない物は、node_modules の package.json から読む。どちらにもない物は、「不明」と書かず null にして、出力で一覧にして知らせる', () => {
    writeLock(tree, {
      'node_modules/fromdisk': { version: '1.0.0' },
      'node_modules/nowhere': { version: '1.0.0' },
      'node_modules/ok': { version: '1.0.0', license: 'MIT' },
    });
    fs.mkdirSync(path.join(tree, 'node_modules', 'fromdisk'), { recursive: true });
    fs.writeFileSync(path.join(tree, 'node_modules', 'fromdisk', 'package.json'), JSON.stringify({ name: 'fromdisk', version: '1.0.0', license: 'BSD-3-Clause' }));
    const r = run(['--root', tree]);
    expect(r.code).toBe(0);
    const rows = Object.fromEntries(readList('licenses.npm.json').entries.map((e) => [e.name, e.license]));
    expect(rows).toEqual({ fromdisk: 'BSD-3-Clause', nowhere: null, ok: 'MIT' });
    expect(r.stdout).toContain('nowhere@1.0.0');
    expect(r.stdout).not.toContain('ok@1.0.0');
    expect(fs.readFileSync(outPath('licenses.npm.json'), 'utf8')).not.toContain('不明');
  });

  test('package-lock.json がなければ、止まる（終わりの番号 1）。何も書かない', () => {
    const r = run(['--root', tree]);
    expect(r.code).toBe(1);
    expect(fs.existsSync(outPath('licenses.npm.json'))).toBe(false);
  });

  test('知らない引数は、使い方の誤り（終わりの番号 2）。何も書かない', () => {
    writeLock(tree, { 'node_modules/a': { version: '1.0.0', license: 'MIT' } });
    expect(run(['--root', tree, '--nope']).code).toBe(2);
    expect(fs.existsSync(outPath('licenses.npm.json'))).toBe(false);
  });
});

describe('make-licenses.mjs：--native（ネイティブの部品）', () => {
  test('ios/ がなければ、止まる（終わりの番号 1）。黙って空の一覧を作らない', () => {
    writeLock(tree, { 'node_modules/a': { version: '1.0.0', license: 'MIT' } });
    const r = run(['--root', tree, '--native']);
    expect(r.code).toBe(1);
    expect(r.stderr).toContain('ios/');
    expect(fs.existsSync(outPath('licenses.native.json'))).toBe(false);
  });

  test('Podfile.lock だけあって ios/Pods がない形も、止まる', () => {
    fs.mkdirSync(path.join(tree, 'ios'), { recursive: true });
    fs.writeFileSync(path.join(tree, 'ios', 'Podfile.lock'), 'PODS:\n  - A (1.0.0)\n\nDEPENDENCIES:\n');
    expect(run(['--root', tree, '--native']).code).toBe(1);
    expect(fs.existsSync(outPath('licenses.native.json'))).toBe(false);
  });

  test('ios/ がある形：サブスペックは親にまとめ、ライセンス名は podspec → LICENSE の本文の順で取る。取れない物は null にして、出力で一覧にする', () => {
    const pods = path.join(tree, 'ios', 'Pods');
    fs.mkdirSync(path.join(pods, 'Local Podspecs'), { recursive: true });
    fs.mkdirSync(path.join(pods, 'FromText'), { recursive: true });
    fs.mkdirSync(path.join(pods, 'Mystery'), { recursive: true });
    fs.writeFileSync(
      path.join(tree, 'ios', 'Podfile.lock'),
      [
        'PODS:',
        '  - Alpha (1.0.0):',
        '    - Alpha/Core (= 1.0.0)',
        '  - Alpha/Core (1.0.0)',
        '  - FromText (2.1.0)',
        '  - Mystery (0.1.0)',
        '',
        'DEPENDENCIES:',
        '  - Alpha (from `x`)',
        '',
      ].join('\n'),
    );
    fs.writeFileSync(path.join(pods, 'Local Podspecs', 'Alpha.podspec.json'), JSON.stringify({ name: 'Alpha', license: { type: 'MIT', file: 'LICENSE' } }));
    fs.writeFileSync(path.join(pods, 'FromText', 'LICENSE'), 'Apache License\nVersion 2.0, January 2004\n');
    fs.writeFileSync(path.join(pods, 'Mystery', 'LICENSE'), 'All rights reserved.\n');
    const r = run(['--root', tree, '--native']);
    expect(r.code).toBe(0);
    const list = readList('licenses.native.json');
    expect(list.list).toBe('native');
    expect(list.source).toBe('ios/Podfile.lock');
    expect(list.sourceSha256).toBe(crypto.createHash('sha256').update(fs.readFileSync(path.join(tree, 'ios', 'Podfile.lock'))).digest('hex'));
    expect(list.entries).toEqual([
      { name: 'Alpha', version: '1.0.0', license: 'MIT', list: 'native' },
      { name: 'FromText', version: '2.1.0', license: 'Apache-2.0', list: 'native' },
      { name: 'Mystery', version: '0.1.0', license: null, list: 'native' },
    ]);
    expect(list.count).toBe(3);
    expect(r.stdout).toContain('Mystery@0.1.0');
    expect(fs.readFileSync(outPath('licenses.native.json'), 'utf8')).not.toContain(tree);
  });

  test('自作の部品（LookDetector）は、Podfile.lock にあっても、一覧に出ない。作り直しても出ない。ほかの部品は残る（本人の決め）', () => {
    const pods = path.join(tree, 'ios', 'Pods');
    fs.mkdirSync(path.join(pods, 'Local Podspecs'), { recursive: true });
    fs.writeFileSync(path.join(tree, 'ios', 'Podfile.lock'), ['PODS:', '  - Alpha (1.0.0)', '  - LookDetector (1.0.0)', '', 'DEPENDENCIES:', ''].join('\n'));
    fs.writeFileSync(path.join(pods, 'Local Podspecs', 'Alpha.podspec.json'), JSON.stringify({ name: 'Alpha', license: 'MIT' }));
    for (let i = 0; i < 2; i += 1) {
      expect(run(['--root', tree, '--native']).code).toBe(0);
      const list = readList('licenses.native.json');
      expect(list.entries.map((e) => e.name)).toEqual(['Alpha']);
      expect(list.count).toBe(1);
    }
  });

  test('置いてあるネイティブの一覧（src/data/licenses.native.json）に、LookDetector が入っていない', () => {
    const text = fs.readFileSync(path.join(root, 'src', 'data', 'licenses.native.json'), 'utf8');
    expect(text).not.toContain('LookDetector');
  });
});

describe('置いてある一覧（src/data/）が、今の入力と合う', () => {
  const dataFile = (name: string): ListFile => JSON.parse(fs.readFileSync(path.join(root, 'src', 'data', name), 'utf8')) as ListFile;

  test('licenses.npm.json の先頭の sha256・件数が、今の package-lock.json から計算し直した値と合う（依存を変えたのに、一覧が古いと落ちる）', () => {
    const lockBytes = fs.readFileSync(path.join(root, 'package-lock.json'));
    const lock = JSON.parse(lockBytes.toString('utf8')) as { packages: Record<string, LockEntry> };
    const pairs = new Set<string>();
    for (const [key, info] of Object.entries(lock.packages)) {
      if (key === '' || info.link === true || info.dev === true) continue;
      pairs.add(`${info.name ?? key.slice(key.lastIndexOf('node_modules/') + 'node_modules/'.length)}@${info.version ?? ''}`);
    }
    const list = dataFile('licenses.npm.json');
    expect(list.sourceSha256).toBe(crypto.createHash('sha256').update(lockBytes).digest('hex'));
    expect(list.count).toBe(pairs.size);
    expect(list.entries).toHaveLength(list.count);
    expect(new Set(list.entries.map((e) => `${e.name}@${e.version}`))).toEqual(pairs);
  });

  test('置いてある npm の一覧は、今の package-lock.json から作り直した物と、1 バイトも違わない（一時の場所に作って比べる）', () => {
    const out = fs.mkdtempSync(path.join(os.tmpdir(), 'make-licenses-regen-'));
    try {
      const r = run(['--root', root, '--out', out], root);
      expect(r.code).toBe(0);
      expect(fs.readFileSync(path.join(out, 'licenses.npm.json'), 'utf8')).toBe(fs.readFileSync(path.join(root, 'src', 'data', 'licenses.npm.json'), 'utf8'));
    } finally {
      fs.rmSync(out, { recursive: true, force: true });
    }
  });

  test.each(['licenses.npm.json', 'licenses.native.json'])('%s：形（項目・並び・1 行の単位）が決めたとおり。絶対パス・環境の値がない', (name) => {
    const list = dataFile(name);
    expect(Object.keys(list)).toEqual(['list', 'source', 'sourceSha256', 'count', 'entries']);
    expect(list.list).toBe(name.includes('native') ? 'native' : 'npm');
    expect(list.sourceSha256).toMatch(/^[0-9a-f]{64}$/);
    expect(list.count).toBe(list.entries.length);
    expect(list.count).toBeGreaterThan(0);
    const keys = new Set<string>();
    let previous: Row | undefined;
    for (const row of list.entries) {
      expect(Object.keys(row)).toEqual(['name', 'version', 'license', 'list']);
      expect(row.list).toBe(list.list);
      expect(typeof row.name).toBe('string');
      expect(row.license === null || typeof row.license === 'string').toBe(true);
      const id = `${row.name}@${row.version}`;
      expect(keys.has(id)).toBe(false); // 名前と版の組ごとに 1 行
      keys.add(id);
      if (previous) expect(previous.name <= row.name).toBe(true); // 名前の昇順
      previous = row;
    }
    const text = JSON.stringify(list);
    expect(text).not.toMatch(/\/Users\/|\/home\/|[A-Za-z]:\\|EXPO_PUBLIC|SUPABASE|\.env/);
    expect(text).not.toContain('不明');
  });
});
