/**
 * U3 新しい S7 の文（`src/preySetup/orderTexts.ts`。BR1.1・BR1.3・BR1.8〜BR1.10・BR4.2）：見出し・空・押せない理由の 7 つ・読み上げの文・数の入る文。
 * 端の数は U1 の定数から作る（文に数を直に書かない。NFR8.3）。
 */
import {
  addedText,
  kindRowLabel,
  kindRowText,
  movedText,
  ORDER_TEXT,
  orderCountLine,
  pickerRowLabel,
  removedText,
  stepActionLabel,
  stepCountText,
  stepHeading,
  stepSecondsText,
  stepStepperLabel,
} from '../../../src/preySetup/orderTexts';
import { SETUP_TEXT } from '../../../src/preySetup/setupTexts';
import { PREY_ORDER_MAX, STEP_COUNT_MAX, STEP_COUNT_MIN, STEP_SECONDS_MAX, STEP_SECONDS_MIN } from '../../../src/settings/constants';

describe('V4U3-BR1.1: S7 の見出し・説明・空の文・段の数の行', () => {
  it('V4U3-BR1.1: 見出しは「獲物の順番」。説明は M1 の文。空の文は「順番が空です。段を足してください」', () => {
    expect(SETUP_TEXT.s7OrderHeading).toBe('獲物の順番');
    expect(ORDER_TEXT.intro).toBe('上から順に、1 種類ずつ出ます。最後まで行くと、最初に戻ります。');
    expect(ORDER_TEXT.empty).toBe('順番が空です。段を足してください');
    expect(ORDER_TEXT.addStep).toBe('段を足す');
  });

  it('V4U3-BR1.1: 段の見出しは「N 番目」。段の数の行は「順番：N 段」（0 段・1 段・上限）', () => {
    expect(stepHeading(1)).toBe('1 番目');
    expect(stepHeading(PREY_ORDER_MAX)).toBe(`${PREY_ORDER_MAX} 番目`);
    expect(orderCountLine(0)).toBe('順番：0 段');
    expect(orderCountLine(1)).toBe('順番：1 段');
    expect(orderCountLine(PREY_ORDER_MAX)).toBe(`順番：${PREY_ORDER_MAX} 段`);
  });

  it('V4U3-BR1.1: 古い S7 の「✓」・合計・まとめて選ぶの文を、新しい文の表に持ち込んでいない', () => {
    const all = [...Object.values(ORDER_TEXT), SETUP_TEXT.s7OrderHeading].join('\n');
    expect(all).not.toMatch(/合計|✓|選んでいる|まとめて|各 \d+ 匹|v0\.0\.0/);
  });
});

describe('V4U3-BR1.3: 押せない理由の 7 つ（端の数は U1 の定数から）', () => {
  it('V4U3-BR1.3: 匹数・時間・上へ・下へ・段を足すの理由が、案の文のとおり', () => {
    expect(ORDER_TEXT.countAtMin).toBe('1 匹より少なくできません。出さないときは、段を消してください');
    expect(ORDER_TEXT.countAtMax).toBe('1 つの段は 5 匹までです');
    expect(ORDER_TEXT.secondsAtMin).toBe('5 秒より短くできません');
    expect(ORDER_TEXT.secondsAtMax).toBe('120 秒より長くできません');
    expect(ORDER_TEXT.atTop).toBe('1 番目なので、上へ動かせません');
    expect(ORDER_TEXT.atBottom).toBe('最後の段なので、下へ動かせません');
    expect(ORDER_TEXT.orderFull).toBe('順番は 14 段までです');
  });

  it('V4U3-BR1.3: 理由の文の数は、U1 の定数と同じ（定数から作っている。ずれない）', () => {
    expect(ORDER_TEXT.countAtMin).toContain(`${STEP_COUNT_MIN} 匹`);
    expect(ORDER_TEXT.countAtMax).toContain(`${STEP_COUNT_MAX} 匹`);
    expect(ORDER_TEXT.secondsAtMin).toContain(`${STEP_SECONDS_MIN} 秒`);
    expect(ORDER_TEXT.secondsAtMax).toContain(`${STEP_SECONDS_MAX} 秒`);
    expect(ORDER_TEXT.orderFull).toContain(`${PREY_ORDER_MAX} 段`);
  });

  it('V4U3-BR1.3: 7 つの理由は、どれも空でなく、互いに違う文', () => {
    const reasons = [
      ORDER_TEXT.countAtMin,
      ORDER_TEXT.countAtMax,
      ORDER_TEXT.secondsAtMin,
      ORDER_TEXT.secondsAtMax,
      ORDER_TEXT.atTop,
      ORDER_TEXT.atBottom,
      ORDER_TEXT.orderFull,
    ];
    for (const r of reasons) expect(r.trim().length).toBeGreaterThan(0);
    expect(new Set(reasons).size).toBe(7);
  });
});

describe('V4U3-BR1.8・BR1.9・BR1.10: 足した・動かした・消した、の読み上げの文', () => {
  it('V4U3-BR1.8: 足した「3 番目に、ネズミの段を足しました」', () => {
    expect(addedText(3, 'ネズミ')).toBe('3 番目に、ネズミの段を足しました');
    expect(addedText(1, '小鳥')).toBe('1 番目に、小鳥の段を足しました');
  });

  it('V4U3-BR1.10: 動かした「2 番目の段を 1 番目に動かしました」（下へも同じ書き方）', () => {
    expect(movedText(2, 1)).toBe('2 番目の段を 1 番目に動かしました');
    expect(movedText(1, 2)).toBe('1 番目の段を 2 番目に動かしました');
  });

  it('V4U3-BR1.9: 消した「2 番目の段を消しました」。最後の 1 段（1 番目）も同じ書き方', () => {
    expect(removedText(2)).toBe('2 番目の段を消しました');
    expect(removedText(1)).toBe('1 番目の段を消しました');
  });
});

describe('V4U3-BR4.2: 段の中の文（値・読み上げの名前）', () => {
  it('V4U3-BR4.2: 値の文は「3 匹」「30 秒」。種類の行は「種類：ネズミ」', () => {
    expect(stepCountText(3)).toBe('3 匹');
    expect(stepSecondsText(30)).toBe('30 秒');
    expect(kindRowText('ネズミ')).toBe('種類：ネズミ');
  });

  it('V4U3-BR4.2: 同じ名前の部品が段の数だけ並ぶので、読み上げの名前に段の番号が付く', () => {
    expect(kindRowLabel(3, 'ネズミ')).toBe('3 番目の段、種類、ネズミ');
    expect(stepActionLabel(2, ORDER_TEXT.moveUp)).toBe('2 番目の段、上へ');
    expect(stepActionLabel(14, ORDER_TEXT.remove)).toBe('14 番目の段、消す');
    expect(stepStepperLabel(1, ORDER_TEXT.countLabel)).toBe('1 番目の段、匹数');
  });

  it('V4U3-BR4.2: 種類の一覧の行の読み上げ：いまの種類だけ「いまの種類」が付く', () => {
    expect(pickerRowLabel('ネズミ', false)).toBe('ネズミ');
    expect(pickerRowLabel('ネズミ', true)).toBe('ネズミ、いまの種類');
    expect(ORDER_TEXT.pickerTitle).toBe('種類を選んでください');
  });

  it('V4U3-BR4.2: 押せないボタンの補いは、今のボタンと同じ「押せません」', () => {
    expect(ORDER_TEXT.blockedHint).toBe('押せません');
  });
});
