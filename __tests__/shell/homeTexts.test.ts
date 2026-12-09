/**
 * U3 ホームの文（`src/shell/homeTexts.ts`。BR3.1・BR3.2）：順番の要約の文（1・2・3・4・5 段・同じ種類が続く・14 段・空）・押せない理由の行・段ごとの名前の取り出し。
 */
import { HOME_TEXT, orderStepNames, orderSummaryLine } from '../../src/shell/homeTexts';
import type { PreyStep } from '../../src/settings/types';

const KINDS = [
  { id: 'string', name: 'ひも' },
  { id: 'mouse', name: 'ネズミ' },
  { id: 'bird', name: '小鳥' },
  { id: 'ball', name: 'ボール' },
] as const;

const steps = (...kindIds: string[]): { preyOrder: PreyStep[] } => ({
  preyOrder: kindIds.map((kindId) => ({ kindId, count: 1, displaySeconds: 30 })),
});

describe('V4U3-BR3.2: 順番の要約の文', () => {
  it('V4U3-BR3.2: 1 段・2 段・3 段は、全部を「 → 」でつなぐ（「ほか」は付かない）', () => {
    expect(orderSummaryLine(['ネズミ'])).toBe('獲物の順番：ネズミ');
    expect(orderSummaryLine(['ネズミ', '小鳥'])).toBe('獲物の順番：ネズミ → 小鳥');
    expect(orderSummaryLine(['ネズミ', '小鳥', 'ボール'])).toBe('獲物の順番：ネズミ → 小鳥 → ボール');
  });

  it('V4U3-BR3.2: 4 段は、最初の 3 段のあとに「 ほか 1 段」。5 段は「 ほか 2 段」（段の数 − 3）', () => {
    expect(orderSummaryLine(['ネズミ', '小鳥', 'ボール', 'ひも'])).toBe('獲物の順番：ネズミ → 小鳥 → ボール ほか 1 段');
    expect(orderSummaryLine(['ネズミ', '小鳥', 'ボール', 'ひも', 'しっぽ'])).toBe('獲物の順番：ネズミ → 小鳥 → ボール ほか 2 段');
  });

  it('V4U3-BR3.2: 同じ種類が続いても、段ごとに名前を出す（「ネズミ → ネズミ → 小鳥 ほか 2 段」）', () => {
    expect(orderSummaryLine(['ネズミ', 'ネズミ', '小鳥', 'ネズミ', 'ネズミ'])).toBe('獲物の順番：ネズミ → ネズミ → 小鳥 ほか 2 段');
    expect(orderSummaryLine(['ネズミ', 'ネズミ'])).toBe('獲物の順番：ネズミ → ネズミ');
  });

  it('V4U3-BR3.2: 14 段でも、名前は最初の 3 段だけ。「ほか 11 段」（NFR1.6）', () => {
    const names = Array.from({ length: 14 }, (_, i) => `獲物${i + 1}`);
    expect(orderSummaryLine(names)).toBe('獲物の順番：獲物1 → 獲物2 → 獲物3 ほか 11 段');
    expect(orderSummaryLine(names)).not.toContain('獲物4');
  });

  it('V4U3-BR3.2: 空（0 段）は出さない（undefined）。ホームは代わりに理由の行を出す', () => {
    expect(orderSummaryLine([])).toBeUndefined();
  });

  it('V4U3-BR3.2: 古い「✓」の要約（「選んでいる獲物：」「種類」）の書き方を、新しい文に持ち込まない', () => {
    const line = orderSummaryLine(['ネズミ', '小鳥', 'ボール', 'ひも']) ?? '';
    expect(line).not.toMatch(/選んでいる|種類|・/);
  });
});

describe('V4U3-BR3.2: 段ごとの種類の名前を、段の順に取り出す', () => {
  it('V4U3-BR3.2: 設定の順番の並びのまま（種類の一覧の並びではない）。同じ種類は段の数だけ出る', () => {
    expect(orderStepNames(steps('bird', 'string', 'bird'), KINDS)).toEqual(['小鳥', 'ひも', '小鳥']);
  });

  it('V4U3-BR3.2: 一覧にない種類の段は飛ばす。空の順番は空の並び（投げない）', () => {
    expect(orderStepNames(steps('mouse', 'unknown', 'ball'), KINDS)).toEqual(['ネズミ', 'ボール']);
    expect(orderStepNames(steps(), KINDS)).toEqual([]);
    expect(orderStepNames(steps('mouse'), [])).toEqual([]);
  });

  it('V4U3-BR3.2: 取り出した名前から作った要約が、設定の順番どおりに出る（取り出し → 要約のつながり）', () => {
    expect(orderSummaryLine(orderStepNames(steps('ball', 'mouse', 'mouse', 'bird'), KINDS))).toBe('獲物の順番：ボール → ネズミ → ネズミ ほか 1 段');
  });
});

describe('V4U3-BR3.1: 押せない「ネコを遊ばせる」の理由の行', () => {
  it('V4U3-BR3.1: 「獲物の順番が空です。『獲物』で、段を足してください。」', () => {
    expect(HOME_TEXT.playBlocked).toBe('獲物の順番が空です。『獲物』で、段を足してください。');
  });

  it('V4U3-BR3.1: 理由の行が指す「獲物」は、ホームの「獲物」ボタンの名前と同じ（押す先が分かる）', () => {
    expect(HOME_TEXT.playBlocked).toContain(`『${HOME_TEXT.prey}』`);
  });

  it('V4U3-BR3.1: 今のホームの文（ネコを遊ばせる・設定を読めませんでした）は変わっていない', () => {
    expect(HOME_TEXT.play).toBe('ネコを遊ばせる');
    expect(HOME_TEXT.settingsUnreadable).toBe('設定を読めませんでした');
  });
});
