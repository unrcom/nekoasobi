/**
 * 対応表の抜けを数える検査（`scripts/count-traceability-gaps.mjs`。FR10.7・BR4.1〜BR4.6・NFR3.4・NFR5.4・NFR5.6）。
 * 本物のスクリプトを `spawnSync` で動かし、終わりの番号と出力を見る。
 * 見本の表と見本の JSON は、試験の中で、一時の場所に作る。本物の `.env*`・本物の対応表は読まない。
 * 鍵の形・メールの形は、ばらして組み立てる（この試験のファイル自体に、そういう形の文字を書かない）。
 */
import { spawnSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

const root = path.resolve(__dirname, '../..');

const KEY_LIKE = ['sk', 'live', 'Zq8Xv2Lm9Pw4Rt7Yb3Nc6Hd'].join('_');
const MAIL_LIKE = ['someone.private', 'example.org'].join('@');
const LONG_RUN = 'A1b2C3d4'.repeat(8);

type Item = { id: string; kind: string; of?: string };
type Row = { id: string; kinds?: string; result?: string; evidence?: string; unit?: string };

/** 小さな集まり：親 2 つ（FR1・NFR1）と、その小項目、小項目のない FR2。 */
const SMALL: Item[] = [
  { id: 'FR1', kind: 'functional' },
  { id: 'FR1.1', kind: 'functional', of: 'FR1' },
  { id: 'FR1.2', kind: 'functional', of: 'FR1' },
  { id: 'FR2', kind: 'functional' },
  { id: 'NFR1', kind: 'non-functional' },
  { id: 'NFR1.1', kind: 'non-functional', of: 'NFR1' },
];

let dir: string;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'trace-gaps-'));
});
afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

const HEADER = '| ID | 確かめの種類 | 結果 | 根拠 | Unit |\n|---|---|---|---|---|\n';

function line(r: Row): string {
  const cell = (value: string | undefined, fallback: string) => (value === undefined ? fallback : value);
  return `| ${r.id} | ${cell(r.kinds, '試験')} | ${cell(r.result, '通った')} | ${cell(r.evidence, 'sample-evidence')} | ${cell(r.unit, 'U1')} |`;
}

function tableOf(rows: Row[]): string {
  return `前置きの文。\n\n${HEADER}${rows.map(line).join('\n')}\n\n後ろの文。\n`;
}

/** 小さな集まりの全部が、きちんと埋まった行。 */
function fullRows(): Row[] {
  return SMALL.map((item) => ({ id: item.id }));
}

function run(items: Item[] | string, table: string | null, extra: string[] = []) {
  const idsFile = path.join(dir, 'ids.json');
  const tableFile = path.join(dir, 'table.md');
  fs.writeFileSync(idsFile, typeof items === 'string' ? items : JSON.stringify({ stage: 'sample', ids: items }));
  if (table !== null) fs.writeFileSync(tableFile, table);
  const r = spawnSync('node', ['scripts/count-traceability-gaps.mjs', '--ids', idsFile, '--table', tableFile, ...extra], {
    cwd: root,
    env: { PATH: process.env.PATH ?? '', HOME: process.env.HOME ?? '' } as unknown as NodeJS.ProcessEnv,
    encoding: 'utf8',
  });
  return { code: r.status, stdout: r.stdout, stderr: r.stderr, out: `${r.stdout}${r.stderr}` };
}

/** 抜けの内訳の 6 つを、出力の 1 行目から読む。 */
function breakdown(stdout: string) {
  const m = /抜け (\d+)（足りない (\d+)・空 (\d+)・言葉の外 (\d+)・余り (\d+)・重なり (\d+)・親の食い違い (\d+)）/.exec(stdout);
  if (m === null) throw new Error('出力の形が読めない');
  const [gap, missing, blank, invalid, unknown, duplicate, parent] = m.slice(1).map(Number);
  return { gap, missing, blank, invalid, unknown, duplicate, parent };
}

describe('count-traceability-gaps.mjs：正しい動き', () => {
  test('全部の番号に行があり、種類・結果・根拠・Unit が埋まる：抜け 0・終わりの番号 0。内訳と注意が出る', () => {
    const r = run(SMALL, tableOf(fullRows()));
    expect(r.code).toBe(0);
    expect(breakdown(r.stdout)).toEqual({ gap: 0, missing: 0, blank: 0, invalid: 0, unknown: 0, duplicate: 0, parent: 0 });
    expect(r.stdout).toContain('番号 6／表の行 6');
    expect(r.stdout).toContain('結果の内訳：通った 6・通らなかった 0・未確認 0・受け入れた外れ 0');
    expect(r.stdout).toContain('結果の中身は、この検査では見ていない');
  });

  test('種類は、複数を「;」と「・」で並べてよい。表の外の文章と、別の見出しの表は読まない', () => {
    const rows = fullRows();
    rows[0].kinds = '試験;本物の確かめ';
    rows[1].kinds = '試験・人が見る・運用の手順';
    const other = '| 名前 | 値 |\n|---|---|\n| FR999 | x |\n\n';
    const r = run(SMALL, other + tableOf(rows));
    expect(r.code).toBe(0);
    expect(r.stdout).toContain('表の行 6');
  });

  test('『通らなかった』は、根拠が空でも抜けにならない（結果が悪いことは、抜けではない）。内訳に出る', () => {
    const rows = fullRows();
    rows[3] = { id: 'FR2', result: '通らなかった', evidence: '' };
    // 親は小項目のいちばん悪い結果と同じにする（FR2 は小項目のない親）
    const r = run(SMALL, tableOf(rows));
    expect(r.code).toBe(0);
    expect(r.stdout).toContain('通らなかった 1');
  });

  test('『未確認』が 3 件：内訳に 3 と出る。抜けには数えない（終わりの番号 0）', () => {
    const rows = fullRows();
    rows[1] = { id: 'FR1.1', result: '未確認', evidence: 'まだ行っていない' };
    rows[2] = { id: 'FR1.2', result: '未確認', evidence: 'まだ行っていない' };
    rows[0] = { id: 'FR1', result: '未確認', evidence: '小項目が未確認' };
    const r = run(SMALL, tableOf(rows));
    expect(r.code).toBe(0);
    // 内訳の行そのものに、未確認の件数が出る（最後の注意の行だけに出ているのではない）
    expect(r.stdout).toContain('結果の内訳：通った 3・通らなかった 0・未確認 3・受け入れた外れ 0');
    expect(r.stdout).toContain('未確認 3 件');
    expect(breakdown(r.stdout).gap).toBe(0);
  });

  test('68 行の全部が『未確認』（理由つき）：抜け 0・終わりの番号 0。内訳に未確認 68 が出る（隠さない）', () => {
    const items: Item[] = [];
    const rows: Row[] = [];
    for (let n = 1; n <= 17; n += 1) {
      items.push({ id: `FR${n}`, kind: 'functional' });
      for (let k = 1; k <= 3; k += 1) items.push({ id: `FR${n}.${k}`, kind: 'functional', of: `FR${n}` });
    }
    expect(items).toHaveLength(68);
    for (const item of items) rows.push({ id: item.id, result: '未確認', evidence: 'まだ行っていない' });
    const r = run(items, tableOf(rows));
    expect(r.code).toBe(0);
    expect(r.stdout).toContain('番号 68／表の行 68／抜け 0');
    expect(r.stdout).toContain('結果の内訳：通った 0・通らなかった 0・未確認 68・受け入れた外れ 0');
  });
});

describe('count-traceability-gaps.mjs：抜けの形（それぞれ 1 つずつ。終わりの番号 1）', () => {
  test('番号を 1 つ抜く：足りない 1。抜けた番号が出る', () => {
    const rows = fullRows().filter((row) => row.id !== 'FR2');
    const r = run(SMALL, tableOf(rows));
    expect(r.code).toBe(1);
    expect(breakdown(r.stdout)).toMatchObject({ gap: 1, missing: 1 });
    expect(r.stdout).toContain('足りない：FR2');
  });

  test('JSON にない番号を足す：余り 1。番号が出る', () => {
    const r = run(SMALL, tableOf([...fullRows(), { id: 'FR77' }]));
    expect(r.code).toBe(1);
    expect(breakdown(r.stdout)).toMatchObject({ gap: 1, unknown: 1 });
    expect(r.stdout).toContain('余り：FR77');
  });

  test('同じ番号を 2 回書く：重なり 1', () => {
    const r = run(SMALL, tableOf([...fullRows(), { id: 'FR2' }]));
    expect(r.code).toBe(1);
    expect(breakdown(r.stdout)).toMatchObject({ gap: 1, duplicate: 1 });
    expect(r.stdout).toContain('重なり：FR2');
  });

  test('種類が空：空 1', () => {
    const rows = fullRows();
    rows[3] = { id: 'FR2', kinds: '' };
    const r = run(SMALL, tableOf(rows));
    expect(r.code).toBe(1);
    expect(breakdown(r.stdout)).toMatchObject({ gap: 1, blank: 1 });
  });

  test('種類が決めた言葉の外／結果が決めた言葉の外：言葉の外（それぞれ 1）', () => {
    const kindRows = fullRows();
    kindRows[3] = { id: 'FR2', kinds: '試験;よく分からない' };
    const k = run(SMALL, tableOf(kindRows));
    expect(k.code).toBe(1);
    expect(breakdown(k.stdout)).toMatchObject({ gap: 1, invalid: 1 });

    const resultRows = fullRows();
    resultRows[3] = { id: 'FR2', result: '多分通った' };
    const s = run(SMALL, tableOf(resultRows));
    expect(s.code).toBe(1);
    expect(breakdown(s.stdout)).toMatchObject({ gap: 1, invalid: 1 });
  });

  test('結果が空：空 1', () => {
    const rows = fullRows();
    rows[3] = { id: 'FR2', result: '' };
    const r = run(SMALL, tableOf(rows));
    expect(r.code).toBe(1);
    expect(breakdown(r.stdout)).toMatchObject({ gap: 1, blank: 1 });
  });

  test.each([
    ['通った', '根拠が空'],
    ['未確認', '理由が空'],
    ['受け入れた外れ', '根拠が空'],
  ])('『%s』で %s：空 1（先に、根拠があれば 0 になることを見る）', (result, _label) => {
    const ok = fullRows();
    ok[3] = { id: 'FR2', result, evidence: 'ある' };
    expect(run(SMALL, tableOf(ok)).code).toBe(0);

    const rows = fullRows();
    rows[3] = { id: 'FR2', result, evidence: '' };
    const r = run(SMALL, tableOf(rows));
    expect(r.code).toBe(1);
    expect(breakdown(r.stdout)).toMatchObject({ gap: 1, blank: 1 });
  });

  test('Unit の列が空：空 1（先に、Unit があれば 0 になることを見る）', () => {
    expect(run(SMALL, tableOf(fullRows())).code).toBe(0);
    const rows = fullRows();
    rows[3] = { id: 'FR2', unit: '' };
    const r = run(SMALL, tableOf(rows));
    expect(r.code).toBe(1);
    expect(breakdown(r.stdout)).toMatchObject({ gap: 1, blank: 1 });
  });

  test('親が『通った』で小項目に『未確認』：親の食い違い 1。親が最悪と同じなら 0（対で見る）', () => {
    const rows = (parent: string): Row[] => [
      { id: 'FR1', result: parent, evidence: 'e' },
      { id: 'FR1.1', result: '通った' },
      { id: 'FR1.2', result: '未確認', evidence: 'まだ' },
      { id: 'FR2' },
      { id: 'NFR1' },
      { id: 'NFR1.1' },
    ];
    const ok = run(SMALL, tableOf(rows('未確認')));
    expect(ok.code).toBe(0);
    const bad = run(SMALL, tableOf(rows('通った')));
    expect(bad.code).toBe(1);
    expect(breakdown(bad.stdout)).toMatchObject({ gap: 1, parent: 1 });
    expect(bad.stdout).toContain('親の食い違い：FR1');
  });

  test('親の結果は「悪い順」：通らなかった ＞ 未確認 ＞ 受け入れた外れ ＞ 通った（順が逆でも落ちる）', () => {
    const run2 = (parent: string, a: string, b: string) =>
      run(
        SMALL,
        tableOf([
          { id: 'FR1', result: parent, evidence: 'e' },
          { id: 'FR1.1', result: a, evidence: 'e' },
          { id: 'FR1.2', result: b, evidence: 'e' },
          { id: 'FR2' },
          { id: 'NFR1' },
          { id: 'NFR1.1' },
        ]),
      );
    // 通らなかった と 未確認 → 親は 通らなかった
    expect(run2('通らなかった', '通らなかった', '未確認').code).toBe(0);
    expect(run2('未確認', '通らなかった', '未確認').code).toBe(1);
    // 未確認 と 受け入れた外れ → 親は 未確認
    expect(run2('未確認', '未確認', '受け入れた外れ').code).toBe(0);
    expect(run2('受け入れた外れ', '未確認', '受け入れた外れ').code).toBe(1);
    // 受け入れた外れ と 通った → 親は 受け入れた外れ
    expect(run2('受け入れた外れ', '受け入れた外れ', '通った').code).toBe(0);
    expect(run2('通った', '受け入れた外れ', '通った').code).toBe(1);
  });
});

describe('count-traceability-gaps.mjs：読めない入力は終わりの番号 2（『抜け 0』と出さない）', () => {
  test('表が 1 つもない（見出しの表がない・見出しだけで行がない）：2', () => {
    const none = run(SMALL, '表のない文章だけ。\n');
    expect(none.code).toBe(2);
    expect(none.stdout).not.toMatch(/抜け 0/);
    const headerOnly = run(SMALL, HEADER);
    expect(headerOnly.code).toBe(2);
    expect(headerOnly.stdout).not.toMatch(/抜け 0/);
    // 別の見出しの表だけでは、行に数えない
    const other = run(SMALL, '| 名前 | 値 |\n|---|---|\n| FR1 | x |\n');
    expect(other.code).toBe(2);
  });

  test('3 つのバッククォートで囲んだ所の表（見本）は読まない。本物の行が代わりに数えられる（重ならない）。囲みの中の表だけなら 2', () => {
    const fence = '`'.repeat(3);
    const sample = `${fence}\n${HEADER}${fullRows().map(line).join('\n')}\n${fence}\n\n`;
    // 見本の表（囲みの中）と、同じ行を写した本物の表：本物だけが数えられ、重ならない（見本が数えられると、重なり 6・表の行 12 になる）
    const both = run(SMALL, sample + tableOf(fullRows()));
    expect(both.code).toBe(0);
    expect(both.stdout).toContain('表の行 6');
    expect(breakdown(both.stdout).duplicate).toBe(0);
    // 本物の表で 1 行抜いても、囲みの中の見本の行が数えられて穴を埋めることがない
    const holed = run(SMALL, sample + tableOf(fullRows().filter((row) => row.id !== 'FR2')));
    expect(holed.code).toBe(1);
    expect(breakdown(holed.stdout)).toMatchObject({ gap: 1, missing: 1 });
    // 囲みの中の表だけ：本物の表がないので 2
    const onlySample = run(SMALL, sample);
    expect(onlySample.code).toBe(2);
    expect(onlySample.stdout).not.toMatch(/抜け 0/);
  });

  test('見出しの表が 2 つ以上ある：2（表は 1 つだけ。『抜け 0』と出さない）。1 つなら 0（対で見る）', () => {
    expect(run(SMALL, tableOf(fullRows())).code).toBe(0);
    const two = run(SMALL, `${tableOf(fullRows().slice(0, 3))}\n${tableOf(fullRows().slice(3))}`);
    expect(two.code).toBe(2);
    expect(two.stdout).not.toMatch(/抜け 0/);
    expect(two.stderr).toContain('2 つ以上');
  });

  test('JSON が壊れている／ids がない／空：2。JSON の中身の一部を出力に写さない', () => {
    const broken = run('{ "ids": [ BROKEN-' + LONG_RUN, tableOf(fullRows()));
    expect(broken.code).toBe(2);
    expect(broken.stdout).not.toMatch(/抜け 0/);
    expect(broken.out).not.toContain(LONG_RUN);
    expect(run('{"stage":"x"}', tableOf(fullRows())).code).toBe(2);
    expect(run('{"ids":[]}', tableOf(fullRows())).code).toBe(2);
  });

  test('ファイルがない・引数が足りない：2', () => {
    const missingTable = spawnSync(
      'node',
      ['scripts/count-traceability-gaps.mjs', '--ids', path.join(dir, 'no-ids.json'), '--table', path.join(dir, 'no-table.md')],
      { cwd: root, encoding: 'utf8' },
    );
    expect(missingTable.status).toBe(2);
    const noArgs = spawnSync('node', ['scripts/count-traceability-gaps.mjs'], { cwd: root, encoding: 'utf8' });
    expect(noArgs.status).toBe(2);
    expect(noArgs.stdout).not.toMatch(/抜け 0/);
  });
});

describe('count-traceability-gaps.mjs：出力は番号と件数だけ（NFR3.4）', () => {
  test('根拠・理由に、メールの形・鍵の形・長い 1 続きの文字があっても、出力に出ない', () => {
    const rows = fullRows();
    rows[0] = { id: 'FR1', evidence: `${MAIL_LIKE} ${KEY_LIKE} ${LONG_RUN}` };
    rows[1] = { id: 'FR1.1', result: '未確認', evidence: `理由 ${KEY_LIKE}` };
    rows[2] = { id: 'FR1.2', result: '受け入れた外れ', evidence: `本人の言葉 ${MAIL_LIKE}` };
    rows[3] = { id: 'FR2', result: '通らなかった', evidence: LONG_RUN };
    const r = run(SMALL, tableOf(rows));
    // 親（FR1）は『通った』で、小項目に『未確認』がある → 食い違いが 1 つ出る（出力が出ることを先に見る）
    expect(r.code).toBe(1);
    expect(r.stdout).toContain('親の食い違い：FR1');
    for (const secret of [MAIL_LIKE, KEY_LIKE, LONG_RUN, '本人の言葉', '理由']) expect(r.out).not.toContain(secret);
  });

  test('ID の欄に、メールの形・鍵の形がある行：余りは件数だけ（その文字は出ない）。番号の形の余りは出る', () => {
    const rows: Row[] = [...fullRows(), { id: MAIL_LIKE }, { id: KEY_LIKE }, { id: 'NFR88' }];
    const r = run(SMALL, tableOf(rows));
    expect(r.code).toBe(1);
    expect(breakdown(r.stdout)).toMatchObject({ gap: 3, unknown: 3 });
    expect(r.stdout).toContain('余り：NFR88');
    expect(r.stdout).toContain('番号の形でない');
    expect(r.out).not.toContain(MAIL_LIKE);
    expect(r.out).not.toContain(KEY_LIKE);
  });

  test('種類・結果の欄に値が入っていても、出力に出ない（言葉の外は、番号だけ）', () => {
    const rows = fullRows();
    rows[3] = { id: 'FR2', kinds: KEY_LIKE, result: MAIL_LIKE };
    const r = run(SMALL, tableOf(rows));
    expect(r.code).toBe(1);
    expect(r.out).not.toContain(KEY_LIKE);
    expect(r.out).not.toContain(MAIL_LIKE);
    expect(r.stdout).toContain('言葉の外：FR2');
  });
});
