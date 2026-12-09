/**
 * v0.4.0 U1「設定の土台」：決まり（`rules.md` の BR）ごとに、試験があるか（NFR8.2）。
 * 今の `coverageMap.test.ts`（U3-）と同じ作り：試験の名前の頭（`V4-BR<番号>:`）を数える。
 * どの決まりにも、ふつうの場面と、端・失敗の場面を 2 つ以上（フェーズの決まり）。そのため、各決まりに 3 つ以上を求める。
 * 技術の決まり（BR4.1・BR4.6・BR4.8・BR8.1・BR8.2）は、行を持たず、まとめた試験があれば足りる（1 つ以上）。
 * 決まりの一覧は、`construction/u1-settings-foundation/functional-design/rules.md` の写し（アプリの外のファイルは、ここでは読まない）。
 */
import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';
import { normalizeSettings } from '../../src/settings/reader';
import { longestSettings, shortestSettings, TEST_CATALOG } from '../helpers/settingsHarness';

const TESTS = __dirname;
const SELF = 'v4Coverage.test.ts';

function titles(): string[] {
  const out: string[] = [];
  for (const f of readdirSync(TESTS).filter((n) => n.endsWith('.test.ts') && n !== 'coverageMap.test.ts' && n !== SELF)) {
    const text = readFileSync(join(TESTS, f), 'utf8');
    for (const m of text.matchAll(/\bit\(\s*['"`](V4-[^'"`]*)['"`]/g)) out.push(m[1]);
  }
  // この試験の中の、まとめた試験（BR8.2）も数える
  const self = readFileSync(join(TESTS, SELF), 'utf8');
  for (const m of self.matchAll(/\bit\(\s*['"`](V4-BR[^'"`]*)['"`]/g)) out.push(m[1]);
  return out;
}

/** 行を持つ決まり（3 つ以上）。名前の頭が `V4-<id>:` の試験を数える */
const RULE_ROWS: Record<string, string> = {
  'BR1.1': '段の数は 0〜14',
  'BR1.2': '同じ種類を何度でも',
  'BR1.3': '段は位置で見分ける',
  'BR1.4': '段の中身（種類・匹数・時間）',
  'BR1.5': '順番にない種類は遊びに出ない',
  'BR1.6': '順番が空なら遊べない',
  'BR1.7': '段の操作 7 つと押せるかの答え',
  'BR1.8': '段を足すときの初めの値',
  'BR2.1': '種類ごとの 4 つの設定',
  'BR2.2': '間を短くしたらばらつきを下げる',
  'BR2.3': '同じ種類の段は設定を共有',
  'BR2.4': '種類ごとの初めの値に戻す',
  'BR2.5': '数・「✓」・合計の上限は順番に使わない',
  'BR3.1': '遊びを始める時の写し',
  'BR3.2': '写しは純粋',
  'BR3.3': '設定のない種類の段は写さない',
  'BR3.4': '写しは順番の全体',
  'BR4.2': '順番の項目の有無で読み方を分ける',
  'BR4.3': '段を 1 つずつ読む',
  'BR4.4': '空は空のまま',
  'BR4.5': '新しい項目がないのは直したに数えない',
  'BR4.7': '保存の上限に収まる',
  'BR4.9': '初めの値',
  'BR5.1': '遊んだ回数',
  'BR5.2': '印の 3 つの値',
  'BR5.3': '回数を 1 足す',
  'BR5.4': '印を付ける',
  'BR5.5': 'アカウントの操作は触れない',
  'BR5.6': '「この端末で消した」で初めに戻る',
  'BR6.1': 'カメラは ON か OFF',
  'BR6.2': 'この遊びでカメラを使うかは決めない',
  'BR6.3': 'カメラを変えても回数と印は変わらない',
  'BR7.1': '0.3.1 の保存から順番を作る',
  'BR7.2': 'v0.2 の読み替えでも順番を作る',
  'BR7.3': '同じ入力から同じ順番',
  'BR7.4': '引き継ぎだけでは知らせない',
  'BR7.5': '順番がある保存では「✓」と数を使わない',
};

/** 行を持たない技術の決まり（まとめた試験が 1 つ以上） */
const TECH_RULES = ['BR4.1', 'BR4.6', 'BR4.8', 'BR8.1', 'BR8.2'];

describe('V4 決まりと試験の対応（NFR8.2）', () => {
  it('V4-BR8.2: 決まりごとに、ふつうの場面と端・失敗の場面で、3 つ以上の試験がある（行を持つ決まり 37 件）', () => {
    const all = titles();
    expect(all.length).toBeGreaterThan(150);
    const short: string[] = [];
    for (const [id, what] of Object.entries(RULE_ROWS)) {
      const n = all.filter((t) => t.startsWith(`V4-${id}:`)).length;
      if (n < 3) short.push(`${id}（${what}）: ${n}`);
    }
    expect(short).toEqual([]);
    expect(Object.keys(RULE_ROWS)).toHaveLength(37);
  });

  it('V4-BR8.2: 技術の決まり（BR4.1・BR4.6・BR4.8・BR8.1・BR8.2）にも、まとめた試験がある', () => {
    const all = titles();
    const missing = TECH_RULES.filter((id) => !all.some((t) => t.startsWith(`V4-${id}:`)));
    expect(missing).toEqual([]);
  });

  it('V4-BR8.2: 試験の名前の頭が、決まりの一覧にない番号になっていない（打ち間違いで数えられない試験がない）', () => {
    const known = new Set([...Object.keys(RULE_ROWS), ...TECH_RULES]);
    const unknown = titles()
      .map((t) => /^V4-(BR\d+\.\d+):/.exec(t)?.[1])
      .filter((id): id is string => id !== undefined && !known.has(id));
    expect(unknown).toEqual([]);
    expect(titles().filter((t) => !/^V4-BR\d+\.\d+:/.test(t))).toEqual([]);
  });

  it('V4-BR8.2: 新しい項目を足すために手で組み立てた設定（試験の道具の最長・最短）は、決まりを満たす（整えても直す所がない）', () => {
    for (const make of [longestSettings, shortestSettings]) {
      const settings = make();
      const out = normalizeSettings(settings, TEST_CATALOG);
      expect(out.repairedParts).toEqual([]);
      expect(out.settings).toEqual(settings);
    }
    expect(longestSettings().preyOrder).toHaveLength(14);
    expect(shortestSettings().preyOrder).toHaveLength(0);
  });
});
