/**
 * 機能の仕様の 9 章の表の行ごとに、テストがあるか（T17）と、今の settingsStore.test.ts の扱い（T18。Q-E の A）。
 * 表の行（決まり）→ テストの名前の頭（`U3-<ID>:`）の対応は、このテストの ROWS が正しい元。`code-summary.md` にも写す。
 * ふつうの場合と、端の場合を 2 つ以上置く、という決まり（construction.md）のため、各行に 3 つ以上のテストを求める。
 */
import { existsSync, readdirSync, readFileSync } from 'fs';
import { join } from 'path';

const TESTS = join(__dirname);

function titles(): string[] {
  const out: string[] = [];
  for (const f of readdirSync(TESTS).filter((n) => n.endsWith('.test.ts') && n !== 'coverageMap.test.ts')) {
    const text = readFileSync(join(TESTS, f), 'utf8');
    for (const m of text.matchAll(/\bit\(\s*['"`](U3-[^'"`]*)['"`]/g)) out.push(m[1]);
  }
  return out;
}

/** 表の行 → その行を確かめるテストの ID の頭 */
const ROWS: Record<string, string[]> = {
  'BR1.1・BR9.1（初めの値）': ['BR1.1', 'BR9.1', 'BR1.2'],
  'BR1.3（S8 の初めの値に戻す）': ['BR1.3'],
  'BR2.1・BR2.2（合計・付けられるか）': ['BR2.1', 'BR2.2', 'BR2.4'],
  'BR2.3（最後の 1 つ）': ['BR2.3'],
  'BR3.1〜BR3.3（数）': ['BR3.1', 'BR3.2', 'BR3.3'],
  'BR4.1・BR4.2・BR5.3（間・ばらつき・合わせ方）': ['BR4.1', 'BR4.2', 'BR5.3'],
  'BR4.3・BR4.4（間を変えたときのばらつき）': ['BR4.3', 'BR4.4'],
  'BR5.1・BR5.2（大きさ・速さ）': ['BR5.1', 'BR5.2'],
  'BR6.1〜BR6.4（同じ割合で減らす）': ['BR6.1', 'BR6.2', 'BR6.3', 'BR6.4'],
  'BR7.1〜BR7.4（まとめて選ぶ）': ['BR7.1', 'BR7.2', 'BR7.3', 'BR7.4'],
  'BR8.1・BR8.2（保存・整える）': ['BR8.1', 'BR8.2', 'T03', 'R01-a'],
  'BR8.3（書き手の列）': ['T07', 'T11', 'R02-a'],
  'BR8.4（書けないとき）': ['T03', 'T07'],
  'BR9.2〜BR9.7（読む）': ['BR9.2', 'BR9.3', 'BR9.4', 'BR9.5', 'BR9.6', 'BR9.7', 'T04', 'T09'],
  'BR9.6・BR13.3（途切れの項目）': ['BR9.6', 'BR13.2', 'BR10.7'],
  'BR10.1〜BR10.9（v0.2 の読み替え）': ['BR10.1', 'BR10.2', 'BR10.3', 'BR10.4', 'BR10.5', 'BR10.7', 'BR10.8', 'BR10.9', 'T01', 'T05', 'T06'],
  'BR11.1（遊びに渡す）': ['BR11.1'],
  'BR12.1（アカウントの値を持たない）': ['BR12.1', 'T15'],
  'BR12.2・BR12.3（消したとき）': ['BR12.2', 'BR12.3'],
  'BR13.1・BR13.2（遊びの設定）': ['BR13.1', 'BR13.2'],
};

describe('U3 表の行とテストの対応（T17・T18）', () => {
  it('U3-T17: 機能の仕様の 9 章の表の行ごとに、ふつうの場合と端の場合 2 つ以上（3 つ以上）のテストがある', () => {
    const all = titles();
    expect(all.length).toBeGreaterThan(100);
    const short: string[] = [];
    for (const [row, ids] of Object.entries(ROWS)) {
      const n = all.filter((t) => ids.some((id) => t.startsWith(`U3-${id}:`))).length;
      if (n < 3) short.push(`${row}: ${n}`);
    }
    expect(short).toEqual([]);
  });

  // Q-E の A：U3 の間は、今の `settingsStore.test.ts` を書きかえずに残した（消えたテストはない）。U7 の Step 24 で、呼び手が 0 になったあと、
  // 今の `settingsStore.ts` と一緒に消した（U6 の Q-A の A・引き継ぎ 9）。置きかえ先は、この `__tests__/settings/` の全部
  it('U3-T18: Q-E の A：今の settingsStore.test.ts は、U7 の Step 24 で、今の settingsStore.ts と一緒に消えた。置きかえ先の __tests__/settings/ には、テストが残っている', () => {
    expect(existsSync(join(__dirname, '..', 'data', 'settingsStore.test.ts'))).toBe(false);
    expect(existsSync(join(__dirname, '..', '..', 'src', 'data', 'settingsStore.ts'))).toBe(false);
    expect(titles().length).toBeGreaterThan(100);
  });
});
