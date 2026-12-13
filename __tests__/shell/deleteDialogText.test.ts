/**
 * 1.0.0（U1。FR5.1・BR4.1〜BR4.3）：「記録とアカウントを消す」の確認の文の並びと中身を、10 の組（送れていない記録の件数 N が 0 と 1 以上 × アカウントの状態 5 つ）で固定する。
 * 並び：基本の文 → M61 → 消える場所の 1 行（本人の決めた文）→ [N が 1 以上：未送信の文] → [つないでいる：ほかの端末の文] → 初めの値に戻る → 元に戻せない。
 * 文の言い回しは、ここに直に書く（定数を経由しない）：定数が書き換わっても、決めた文が変わったことに、試験が気づけるように。
 */
import type { AccountPhase } from '../../src/account/types';
import { DELETE_DIALOG_TEXT, deleteDialogParagraphs } from '../../src/shell/settingsTexts';

const BASE = 'このアカウントの遊びの記録と、アカウントが消えます。';
const M61 = 'アプリを消すだけでは、サーバーの記録とアカウントは消えません。';
const ON_SERVER_AND_DEVICE = 'このアカウントの記録は、サーバーからも、この端末からも消えます。';
const ON_DEVICE_ONLY = 'このアカウントの記録は、この端末から消えます。';
const UNSENT = (n: number) => `まだ送っていない記録 ${n} 件も消えます。`;
const OTHER_DEVICES = '同じアカウントにつないだほかの端末からも、記録が消えます。';
const RESET = '獲物の選び方と遊びの設定も、初めの値に戻ります。';
const IRREVERSIBLE = '元に戻せません。';

const PHASES: readonly AccountPhase[] = ['pending', 'not_started', 'anonymous', 'linked', 'gone'];

/** 10 の組の、期待する全文（並びごと） */
const EXPECTED: ReadonlyArray<readonly [number, AccountPhase, readonly string[]]> = [
  [0, 'pending', [BASE, M61, ON_DEVICE_ONLY, RESET, IRREVERSIBLE]],
  [0, 'not_started', [BASE, M61, ON_DEVICE_ONLY, RESET, IRREVERSIBLE]],
  [0, 'anonymous', [BASE, M61, ON_SERVER_AND_DEVICE, RESET, IRREVERSIBLE]],
  [0, 'linked', [BASE, M61, ON_SERVER_AND_DEVICE, OTHER_DEVICES, RESET, IRREVERSIBLE]],
  [0, 'gone', [BASE, M61, ON_DEVICE_ONLY, RESET, IRREVERSIBLE]],
  [2, 'pending', [BASE, M61, ON_DEVICE_ONLY, UNSENT(2), RESET, IRREVERSIBLE]],
  [2, 'not_started', [BASE, M61, ON_DEVICE_ONLY, UNSENT(2), RESET, IRREVERSIBLE]],
  [2, 'anonymous', [BASE, M61, ON_SERVER_AND_DEVICE, UNSENT(2), RESET, IRREVERSIBLE]],
  [2, 'linked', [BASE, M61, ON_SERVER_AND_DEVICE, UNSENT(2), OTHER_DEVICES, RESET, IRREVERSIBLE]],
  [2, 'gone', [BASE, M61, ON_DEVICE_ONLY, UNSENT(2), RESET, IRREVERSIBLE]],
];

describe('1.0.0 U1 BR4.3: 消す確認の文の 10 の組', () => {
  it('10 の組が、N（0 と 1 以上）× 5 つの状態を、抜けなく数えている', () => {
    expect(EXPECTED).toHaveLength(10);
    const keys = new Set(EXPECTED.map(([n, phase]) => `${n >= 1 ? 'some' : 'none'}:${phase}`));
    expect(keys.size).toBe(10);
    for (const phase of PHASES) {
      expect(keys.has(`none:${phase}`) && keys.has(`some:${phase}`)).toBe(true);
    }
  });

  it.each(EXPECTED)('N=%i・状態 %s：並びと中身が、決めたとおり', (count, phase, lines) => {
    expect(deleteDialogParagraphs(count, phase)).toEqual(lines);
  });
});

describe('1.0.0 U1 BR4.1・BR4.2: 文の決まり', () => {
  it('消える場所の 1 行は、M61 のすぐ次に、いつもちょうど 1 つ（サーバーにアカウントがある状態：サーバーからもこの端末からも／ない状態：この端末から）', () => {
    for (const phase of PHASES) {
      for (const count of [0, 5]) {
        const lines = deleteDialogParagraphs(count, phase);
        const server = phase === 'anonymous' || phase === 'linked';
        expect(lines[1]).toBe(M61);
        expect(lines[2]).toBe(server ? ON_SERVER_AND_DEVICE : ON_DEVICE_ONLY);
        expect(lines.filter((l) => l === ON_SERVER_AND_DEVICE || l === ON_DEVICE_ONLY)).toHaveLength(1);
      }
    }
  });

  it('未送信の文は、ほかの端末の文より前にある（未送信の記録が、ほかの端末から消えるようには読めない並びにしない）。ほかの端末の文は、つないでいるときだけ', () => {
    const linked = deleteDialogParagraphs(3, 'linked');
    expect(linked.indexOf(UNSENT(3))).toBeGreaterThan(-1);
    expect(linked.indexOf(UNSENT(3))).toBeLessThan(linked.indexOf(OTHER_DEVICES));
    for (const phase of PHASES.filter((p) => p !== 'linked')) {
      expect(deleteDialogParagraphs(3, phase)).not.toContain(OTHER_DEVICES);
    }
  });

  it('N が 0・負・小数・NaN・数でないときは、未送信の文を出さない。1 のときは出す', () => {
    for (const bad of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(deleteDialogParagraphs(bad, 'anonymous').some((l) => l.startsWith('まだ送っていない記録'))).toBe(false);
    }
    expect(deleteDialogParagraphs(1, 'anonymous')).toContain(UNSENT(1));
  });

  it('状態が unknown（読めない起動で、知らない値がそろえられた形）のときは、サーバーにアカウントがあるとは言わない（「この端末から」の側。ほかの端末の文も出さない）', () => {
    expect(deleteDialogParagraphs(0, 'unknown')).toEqual([BASE, M61, ON_DEVICE_ONLY, RESET, IRREVERSIBLE]);
    expect(deleteDialogParagraphs(2, 'unknown')).toEqual([BASE, M61, ON_DEVICE_ONLY, UNSENT(2), RESET, IRREVERSIBLE]);
  });

  it('文の定数が、決めた文のとおり。ログアウトで端末に残る別のアカウントの記録の話は、どの文にも入っていない', () => {
    expect(DELETE_DIALOG_TEXT.onServerAndDevice).toBe(ON_SERVER_AND_DEVICE);
    expect(DELETE_DIALOG_TEXT.onDeviceOnly).toBe(ON_DEVICE_ONLY);
    expect(DELETE_DIALOG_TEXT.linked).toBe(OTHER_DEVICES);
    for (const phase of PHASES) {
      for (const line of deleteDialogParagraphs(2, phase)) expect(line).not.toMatch(/ほかのアカウント|別のアカウント|ログアウト/);
    }
  });

  it('最後の文は「元に戻せません。」。最初の文は基本の文。数・アドレス・ID の文字が入らない（未送信の件数の数字だけ）', () => {
    for (const phase of PHASES) {
      const lines = deleteDialogParagraphs(2, phase);
      expect(lines[0]).toBe(BASE);
      expect(lines[lines.length - 1]).toBe(IRREVERSIBLE);
      expect(lines.filter((l) => /[0-9０-９]/.test(l))).toEqual([UNSENT(2)]);
      for (const line of lines) expect(line).not.toMatch(/@|https?:|user-/);
    }
  });
});
