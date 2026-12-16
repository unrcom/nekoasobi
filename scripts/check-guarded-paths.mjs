#!/usr/bin/env node
/**
 * ⑦ 守る場所の差分の検査（U4。FR11.2・NFR8.1〜NFR8.4。pre-push の 7 つ目）。
 * 獲物の動きと音のコード（`guarded-paths.txt` の一覧）を、基準のコミット（`base` の行）から変えていないかを、**送るコミット**で見る。
 *
 * 使い方：node scripts/check-guarded-paths.mjs [<送るコミットの sha>…]
 *   引数は、pre-push の標準入力の行（`<局所の ref> <局所の sha> <送り先の ref> <送り先の sha>`）の「局所の sha」を、まとめて渡す。0 個でもよい。
 *   リポジトリは、今の作業フォルダ（cwd）から見つける。git は、読むだけの命令（`rev-parse`・`cat-file`・`merge-base`・`diff`・`show`）だけを使う。
 *   git を呼ぶときは、`git rev-parse --local-env-vars` に出る環境変数（GIT_DIR など）を外した環境で呼ぶ（pre-push の中で渡されても、
 *   別のリポジトリを見たり書いたりしないため。一覧は、実行のたびに git から読む）。
 *
 * 動き（`infrastructure-specification.md` の 4 章）：
 *   - 引数が 0 個 → 「送る物がない」と知らせて、通す（0）
 *   - すべて 0 の sha（消すための送り）→ 「見張りの外」と知らせて通す
 *   - 送るコミットを `<sha>^{commit}` で読む（注釈つきのタグの sha も、コミットに直す）。読めなければ、止める（1）
 *   - 2 つの一覧（`guarded-paths.txt`・`guarded-allow.txt`）は、**送るコミットの中**（`git show <sha>:道`）から読む。作業中のファイルからは読まない。
 *     中にない・空・読めない・形が違うときは、止める（1。開けたままにしない）
 *   - 基準のコミットが、この複製にない（浅い複製など）→ 「基準が見つからない」で止める（1。確かめの失敗とは別の文）
 *   - 送るコミットが基準を含まない → 「見張りの外」と知らせて通す
 *   - 含む → 基準と送るコミットの差を、守る場所の道だけで見る。足した・消した・名前を変えた（古い名前と新しい名前の両方）・中身を変えた、の全部を「変えた」とする。
 *     許しの一覧にある道は外す。残りがあれば、名前を出して止める（1）
 *   - 毎回、アプリの `rive/` は記録されていないので見張れない、と 1 行知らせる（本人の決め Q1＝A）
 * 出力は、すべて標準出力。最後の行は `結果：<通った|見張りの外|送る物がない|失敗>`（pre-push の本体が、画面の言葉に使う）。
 *
 * 一覧の形：
 *   guarded-paths.txt … `base <sha 全部の文字>`（ちょうど 1 行）と `path <道>`（1 行 1 道）。フォルダは末尾が `/`、`*` を含む形は git の glob の道の指定。`#` の行と空行は無視
 *   guarded-allow.txt … `allow <道> # 理由の 1 行`。突き合わせは同じ文字（フォルダ・`*` の形は、そのまま書く）。`#` の行と空行は無視
 */
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// 2 つの一覧の、リポジトリのいちばん上から見た道。このスクリプトは、いちばん上の 3 つ下（<アプリの置き場>/<アプリ>/scripts）にあるので、置き場所から決める
// （名前を直した版でも、書き直さない）。送るコミットの中の同じ道から読む。
const here = path.dirname(fileURLToPath(import.meta.url));
const scriptsRel = path.relative(path.join(here, '..', '..', '..'), here).split(path.sep).join('/');
const GUARDED_LIST = `${scriptsRel}/guarded-paths.txt`;
const ALLOW_LIST = `${scriptsRel}/guarded-allow.txt`;
const NOT_TRACKED_NOTE = `知らせ：${path.posix.dirname(scriptsRel)}/rive/ は記録されていないので、見張れない（変えても、この検査には出ない）`;
const FULL_SHA = /^[0-9a-f]{40}([0-9a-f]{24})?$/;

/** git の局所の環境変数（GIT_DIR など）を外した環境。一覧は、実行のたびに git から読む（書き写さない）。 */
function cleanGitEnv() {
  const listed = spawnSync('git', ['rev-parse', '--local-env-vars'], { encoding: 'utf8' });
  if (listed.error || listed.status !== 0) throw new Error('git rev-parse --local-env-vars を読めない（git が見つからない・動かない）');
  const env = { ...process.env };
  for (const name of listed.stdout.split('\n').map((s) => s.trim()).filter((s) => s !== '')) delete env[name];
  return env;
}

let gitEnv;
/** 読むだけの git。成功で `{ ok: true, out }`、失敗で `{ ok: false }`。 */
function git(...args) {
  const result = spawnSync('git', args, { encoding: 'utf8', env: gitEnv, maxBuffer: 256 * 1024 * 1024 });
  if (result.error) throw new Error(`git を動かせない：${result.error.message}`);
  return { ok: result.status === 0, status: result.status, out: result.stdout };
}

class Stop extends Error {}

/** 送るコミットの中から、ファイルを読む。なければ `undefined`。 */
function showFrom(commit, rel) {
  const r = git('show', `${commit}:${rel}`);
  return r.ok ? r.out : undefined;
}

/** `guarded-paths.txt` を読む。形が違えば止める。 */
function parseGuarded(text, from) {
  let base;
  const paths = [];
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (line === '' || line.startsWith('#')) continue;
    const m = /^(base|path)[ \t]+(\S.*)$/.exec(line);
    if (!m) throw new Stop(`${GUARDED_LIST}（${from}）に、読めない行がある：「base <sha>」か「path <道>」の形でない`);
    if (m[1] === 'base') {
      if (base !== undefined) throw new Stop(`${GUARDED_LIST}（${from}）に、base の行が 2 つ以上ある（ちょうど 1 行）`);
      if (!FULL_SHA.test(m[2].trim())) throw new Stop(`${GUARDED_LIST}（${from}）の base が、sha 全部の文字（16 進）でない`);
      base = m[2].trim();
    } else {
      const entry = m[2].trim();
      if (entry.startsWith('/') || entry.includes('\\') || entry.split('/').includes('..')) {
        throw new Stop(`${GUARDED_LIST}（${from}）の道が、リポジトリの中の相対の形でない：${entry}`);
      }
      paths.push(entry);
    }
  }
  if (base === undefined) throw new Stop(`${GUARDED_LIST}（${from}）に base の行がない`);
  if (paths.length === 0) throw new Stop(`${GUARDED_LIST}（${from}）が空（path の行が 1 つもない）`);
  return { base, paths };
}

/** `guarded-allow.txt` を読む。空（中身が全くない）・形が違えば止める。コメントだけは、よい。 */
function parseAllow(text, from) {
  if (text.trim() === '') throw new Stop(`${ALLOW_LIST}（${from}）が空（中身が全くない）。使い方のコメントだけでも、置くこと`);
  const entries = [];
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (line === '' || line.startsWith('#')) continue;
    const m = /^allow[ \t]+(\S.*?)[ \t]+#[ \t]*(\S.*)$/.exec(line);
    if (!m) throw new Stop(`${ALLOW_LIST}（${from}）に、読めない行がある：「allow <道> # 理由の 1 行」の形でない（理由が要る）`);
    entries.push(m[1]);
  }
  return entries;
}

/** 守る場所の 1 つの書き方を、git の道の指定にする。`*` を含む形は glob、そのほかは文字どおり。cwd に関わらず、リポジトリのいちばん上から。 */
function pathspecOf(entry) {
  return entry.includes('*') ? `:(top,glob)${entry}` : `:(top,literal)${entry}`;
}

/** 許しの 1 行が、変わったファイル 1 つを許すか。同じ文字・フォルダ（末尾が `/`）の下・`*` の形（`*` は `/` をまたがない）。 */
function allowCovers(entry, file) {
  if (entry === file) return true;
  if (entry.endsWith('/')) return file.startsWith(entry);
  if (entry.includes('*')) {
    const source = entry
      .split('*')
      .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
      .join('[^/]*');
    return new RegExp(`^${source}$`).test(file);
  }
  return false;
}

const results = []; // 'passed' | 'out' | 'failed'
function note(line) {
  console.log(line);
}

/** 1 つの送るコミットを見る。 */
function checkOne(arg) {
  if (/^0+$/.test(arg)) {
    note(`見張りの外：${arg.slice(0, 7)}…（消すための送り。送るコミットがない）`);
    results.push('out');
    return;
  }
  if (!/^[0-9a-fA-F]{4,64}$/.test(arg)) throw new Stop(`sha の形でない引数：${arg.slice(0, 20)}`);
  const resolved = git('rev-parse', '--verify', '--quiet', `${arg}^{commit}`);
  if (!resolved.ok) throw new Stop(`送るコミットを読めない（${arg.slice(0, 12)}）：この複製にない・コミットに直せない`);
  const commit = resolved.out.trim();
  const label = commit.slice(0, 7);

  // 1. 守る場所の一覧を、送るコミットの中から読む。
  let guardedText = showFrom(commit, GUARDED_LIST);
  let listFrom = '送るコミット';
  let listInCommit = guardedText !== undefined;
  if (!listInCommit) {
    // 古い線・基準より前の線（例：main）は、送るコミットに一覧がない。基準の判定だけ、今の HEAD の一覧から借りる（HEAD にもなければ止める）。
    guardedText = showFrom('HEAD', GUARDED_LIST);
    listFrom = '今の HEAD';
    if (guardedText === undefined) throw new Stop(`${GUARDED_LIST} が、送るコミット（${label}）にも、今の HEAD にもない。基準が分からないので止める`);
  }
  const guarded = parseGuarded(guardedText, listFrom);

  // 2. 基準が、この複製にあるか。
  const baseResolved = git('rev-parse', '--verify', '--quiet', `${guarded.base}^{commit}`);
  if (!baseResolved.ok) {
    throw new Stop(`基準が見つからない：${guarded.base.slice(0, 12)}…（この複製に、基準のコミットがない。浅い複製などで、全部を取ってから送る）`);
  }
  const base = baseResolved.out.trim();

  // 3. 送るコミットが基準を含むか。
  const ancestry = git('merge-base', '--is-ancestor', base, commit);
  if (ancestry.status !== 0 && ancestry.status !== 1) throw new Stop(`基準との前後を調べられない（${label}）`);
  if (ancestry.status === 1) {
    note(`見張りの外：${label}（基準 ${base.slice(0, 7)} を含まない線${listInCommit ? '' : '。守る場所の一覧も、この線にはない'}。この送りは、見張らない）`);
    results.push('out');
    return;
  }
  if (!listInCommit) {
    throw new Stop(`${GUARDED_LIST} が、送るコミット（${label}）の中にない（基準を含む古い線）。開けたままにしないので止める`);
  }

  // 4. 許しの一覧も、送るコミットの中から読む。
  const allowText = showFrom(commit, ALLOW_LIST);
  if (allowText === undefined) throw new Stop(`${ALLOW_LIST} が、送るコミット（${label}）の中にない。開けたままにしないので止める`);
  const allowed = parseAllow(allowText, '送るコミット');

  // 5. 基準と送るコミットの差を、守る場所の道だけで見る（足した・消した・中身を変えた。名前の変更は、古い名前と新しい名前の両方が出る）。
  const diff = git('diff', '--name-only', '-z', '--no-renames', base, commit, '--', ...guarded.paths.map(pathspecOf));
  if (!diff.ok) throw new Stop(`基準との差を読めない（${label}）`);
  const changed = diff.out.split('\0').filter((name) => name !== '');
  const blocked = changed.filter((file) => !allowed.some((entry) => allowCovers(entry, file)));
  const permitted = changed.length - blocked.length;
  if (blocked.length === 0) {
    note(`通った：${label}（基準 ${base.slice(0, 7)} から、守る場所の変更なし${permitted > 0 ? `。許しの一覧で通した変更が ${permitted} 件` : ''}）`);
    results.push('passed');
    return;
  }
  note(`失敗：${label} が、守る場所を、基準 ${base.slice(0, 7)} から変えている（${blocked.length} 件）：`);
  for (const file of blocked) note(`  変えた：${file}`);
  note(`変えるつもりなら、${ALLOW_LIST} に「allow <道> # 理由の 1 行」を足す（足すことが差分に残る）`);
  results.push('failed');
}

function main() {
  gitEnv = cleanGitEnv();
  note(NOT_TRACKED_NOTE);
  const args = process.argv.slice(2);
  if (args.length === 0) {
    note('送る物がない（標準入力の行が 0）。守る場所の差分は、見ない');
    note('結果：送る物がない');
    return 0;
  }
  let failed = false;
  for (const arg of args) {
    try {
      checkOne(arg);
    } catch (error) {
      if (!(error instanceof Stop)) throw error;
      note(`失敗：${error.message}`);
      results.push('failed');
    }
  }
  failed = results.includes('failed');
  const verdict = failed ? '失敗' : results.every((r) => r === 'out') ? '見張りの外' : '通った';
  note(`結果：${verdict}`);
  return failed ? 1 : 0;
}

try {
  process.exitCode = main();
} catch (error) {
  console.log(`失敗：${error instanceof Error ? error.message : String(error)}`);
  console.log('結果：失敗');
  process.exitCode = 1;
}
