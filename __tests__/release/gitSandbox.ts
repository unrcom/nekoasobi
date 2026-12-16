/**
 * u4-checks の試験の共通の部品：使い捨ての仮のリポジトリ（`apps/catcha/.tmp-git/` の下だけ）で git を動かす。
 *
 * 約束（本人の決め。インフラの Q2＝A と、計画の承認のときの追加の指示）：
 *   - git の書き込み（init・add・commit・push など）は、この部品を通して、`.tmp-git/` の下の仮のリポジトリの中だけで行う。本物のリポジトリには、書かない。
 *   - git を呼ぶときは、`git rev-parse --local-env-vars` に出る環境変数（GIT_DIR・GIT_WORK_TREE・GIT_INDEX_FILE など）を、必ず外した環境で呼ぶ。
 *     その一覧は、実行のたびに git から読む（文字で書き写さない）。pre-push の中では、これらが渡されることがあり、
 *     外さないと、仮のリポジトリのつもりの git が、別のリポジトリ（本物かもしれない）に書くおそれがあるため。
 *   - 仮のリポジトリの外を cwd にした git の呼び出しは、止める（本物のリポジトリを書かないための安全装置）。
 * この部品は、試験の外では使わない（`*.test.ts` ではないので、Jest は試験として拾わない）。
 */
import { spawnSync } from 'child_process';
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';

export const appRoot = path.resolve(__dirname, '../..');
export const repoRoot = path.resolve(appRoot, '../..');
/** 仮のリポジトリの置き場（`.gitignore` に入っている）。この部品は、この置き場そのものは消さない（並んで走る試験が、同時に使うため）。 */
export const TMP_GIT = path.join(appRoot, '.tmp-git');

let cachedNames: string[] | undefined;

/** `git rev-parse --local-env-vars` に出る環境変数の名前。実行のたびに git から読む（1 度読んだら覚える）。 */
export function gitLocalEnvNames(): string[] {
  if (cachedNames === undefined) {
    const result = spawnSync('git', ['rev-parse', '--local-env-vars'], { cwd: appRoot, encoding: 'utf8' });
    if (result.status !== 0) throw new Error('git rev-parse --local-env-vars が失敗した');
    cachedNames = result.stdout.split('\n').map((s) => s.trim()).filter((s) => s !== '');
    if (cachedNames.length === 0) throw new Error('git rev-parse --local-env-vars の出力が空');
  }
  return cachedNames;
}

/** 今の環境から、git の局所の環境変数をすべて外した環境（`extra` を足す。`extra` に局所の環境変数は入れられない）。 */
export function cleanEnv(extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  const names = new Set(gitLocalEnvNames());
  for (const key of Object.keys(extra)) {
    if (names.has(key)) throw new Error(`外す対象の環境変数（${key}）は、足せない`);
  }
  const env: NodeJS.ProcessEnv = { ...process.env };
  for (const name of names) delete env[name];
  return { ...env, ...extra };
}

/** git を、局所の環境変数を外し、利用者の設定（global・system）を読まない環境で動かす。 */
function gitEnv(extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  return cleanEnv({ GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', ...extra });
}

const made: string[] = [];

function insideTmpGit(dir: string): boolean {
  const resolved = path.resolve(dir);
  return resolved.startsWith(`${TMP_GIT}${path.sep}`);
}

export type GitResult = { code: number | null; stdout: string; stderr: string };

/** 仮のリポジトリ（`cwd`）で git を動かす。`cwd` が `.tmp-git/` の下でなければ止める。`init` 以外は、`.git`（または bare の `HEAD`）があることも見る。 */
export function git(cwd: string, args: string[], options: { env?: Record<string, string>; input?: string } = {}): GitResult {
  if (!insideTmpGit(cwd)) throw new Error(`仮のリポジトリの外では git を動かさない：${cwd}`);
  const isRepo = fs.existsSync(path.join(cwd, '.git')) || fs.existsSync(path.join(cwd, 'HEAD'));
  if (args[0] !== 'init' && !isRepo) throw new Error(`仮のリポジトリではない場所では git を動かさない：${cwd}`);
  const result = spawnSync(
    'git',
    ['-c', 'user.name=sandbox', '-c', 'user.email=sandbox@example.invalid', '-c', 'commit.gpgsign=false', '-c', 'init.defaultBranch=main', ...args],
    { cwd, encoding: 'utf8', env: gitEnv(options.env), input: options.input },
  );
  return { code: result.status, stdout: result.stdout, stderr: result.stderr };
}

/** 成功を前提に git を動かす。失敗したら、理由をつけて落とす。 */
export function gitOk(cwd: string, args: string[], options: { env?: Record<string, string>; input?: string } = {}): string {
  const r = git(cwd, args, options);
  if (r.code !== 0) throw new Error(`git ${args.join(' ')} が失敗（${r.code}）：${r.stderr}`);
  return r.stdout;
}

/** `.tmp-git/` の下に、空の仮のリポジトリを作る（`bare` なら、送り先用の bare）。 */
export function makeSandbox(label: string, bare = false): string {
  fs.mkdirSync(TMP_GIT, { recursive: true });
  const dir = fs.mkdtempSync(path.join(TMP_GIT, `${label}-`));
  made.push(dir);
  gitOk(dir, bare ? ['init', '-q', '--bare'] : ['init', '-q']);
  return dir;
}

/** `.tmp-git/` の下に、git を使わない、使い捨ての見本の木（空のフォルダ）を作る。`removeSandboxes` で消える。 */
export function makeTempTree(label: string): string {
  fs.mkdirSync(TMP_GIT, { recursive: true });
  const dir = fs.mkdtempSync(path.join(TMP_GIT, `${label}-`));
  made.push(dir);
  return dir;
}

/** この試験のファイルが作った仮のリポジトリを、全部消す（`.tmp-git/` 自体は残す）。`afterAll` で呼ぶ。 */
export function removeSandboxes(): void {
  while (made.length > 0) {
    const dir = made.pop() as string;
    if (insideTmpGit(dir)) fs.rmSync(dir, { recursive: true, force: true });
  }
}

export function writeIn(dir: string, rel: string, content: string): void {
  const file = path.join(dir, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}

/** 全部を足して、コミットし、そのコミットの sha（全部の文字）を返す。 */
export function commitAll(dir: string, message: string): string {
  gitOk(dir, ['add', '-A']);
  gitOk(dir, ['commit', '-q', '--allow-empty', '-m', message]);
  return gitOk(dir, ['rev-parse', 'HEAD']).trim();
}

export type Snapshot = { refs: string; head: string; objects: number; files: string };

function walk(dir: string, base: string, into: string[]): void {
  for (const name of fs.readdirSync(dir).sort()) {
    const full = path.join(dir, name);
    const rel = path.relative(base, full);
    const stat = fs.lstatSync(full);
    if (stat.isDirectory()) walk(full, base, into);
    else if (stat.isSymbolicLink()) into.push(`${rel}\0link:${fs.readlinkSync(full)}`);
    else into.push(`${rel}\0${crypto.createHash('sha256').update(fs.readFileSync(full)).digest('hex')}`);
  }
}

/** 仮のリポジトリの今の姿：refs・HEAD・オブジェクトの数・（`.git` の中を含む）全ファイルの名前と中身の印。書かれたかどうかを見るため。 */
export function snapshot(dir: string): Snapshot {
  const refs = gitOk(dir, ['for-each-ref', '--format=%(refname) %(objectname)']);
  const gitDir = fs.existsSync(path.join(dir, '.git')) ? path.join(dir, '.git') : dir;
  const head = fs.readFileSync(path.join(gitDir, 'HEAD'), 'utf8');
  const objects = gitOk(dir, ['cat-file', '--batch-all-objects', '--batch-check']).split('\n').filter((l) => l !== '').length;
  const all: string[] = [];
  walk(dir, dir, all);
  const files = crypto.createHash('sha256').update(all.join('\n')).digest('hex');
  return { refs, head, objects, files };
}
