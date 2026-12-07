/**
 * U9 の画面に出す文（`mockups.md` の §5。新しい M の番号は足さない）。M22・M32 は U7 の `shell/screenTexts.ts` から読む。
 */
import { INTERVAL_MAX } from '../settings/constants';
import { secondsText } from './rowText';

export const SETUP_TEXT = {
  /** S7 */
  s7Heading: '獲物を選ぶ',
  s7Back: 'ホーム',
  s7Intro: '今回出す獲物を選んでください（1 種類以上）',
  M15: '1 種類以上選んでください',
  M16: '合計が 50 匹を超えるので選べません。ほかの獲物の数を減らしてください',
  settingsButton: '設定',
  totalLoading: '読み込み中',
  debugHeading: '確かめ用：まとめて選ぶ',
  presetV0: 'v0.0.0 と同じ',
  presetEach6: '各 6 匹',
  presetEach10: '各 10 匹',
  /** S8 */
  s8Back: '獲物を選ぶ',
  M17: 'この獲物は今回出しません（獲物を選ぶ画面で選べます）',
  M18: '色と形・動きは、獲物ごとに決まっています。',
  M19: '初めの値に戻しました',
  M33: '間がすぐのときは、ばらつきはありません',
  previewStop: '見本を止める',
  previewPlay: '見本を動かす',
  previewStill: '見本、止まっています',
  previewPlain: '見本',
  countLabel: '同時に出る数',
  intervalLabel: '間',
  spreadLabel: 'ばらつき',
  sizeLabel: '大きさ',
  speedLabel: '速さ',
  resetButton: '初めの値に戻す',
  /** 「−」「＋」が押せないわけ（WF5 の 3） */
  atMin: '1 匹より少なくできません。出さないときは、獲物を選ぶ画面で選ぶのをやめてください',
  atMax: '1 つの獲物は 20 匹までです',
  totalFull: '選んでいる獲物の合計が 50 匹なので、増やせません',
  spreadBlocked: 'ばらつき、プラスマイナス 0 秒、押せません。間がすぐのときは、ばらつきはありません',
  /** スライダーの両端の言葉 */
  ends: {
    interval: ['すぐ', `${INTERVAL_MAX} 秒`],
    /** ばらつきの左端（最小）。右端（最大）は、今の「間」の秒数（`spreadEnds`） */
    spreadMin: '0 秒',
    size: ['小さい', '大きい'],
    speed: ['ゆっくり', '速い'],
  },
} as const;

/** 「ばらつき」の両端の文字（0.3.1。FR4.1）：左は最小の 0 秒、右は最大＝今の「間」の秒数（ばらつきは間より長くならない） */
export function spreadEnds(intervalSec: number): readonly [string, string] {
  const sec = Number.isFinite(intervalSec) && intervalSec > 0 ? intervalSec : 0;
  return [SETUP_TEXT.ends.spreadMin, `${secondsText(sec)} 秒`];
}

export function totalLine(kinds: number, total: number): string {
  return `選んでいる獲物：${kinds} 種類・合計 ${total} 匹`;
}

export function countValueText(count: number): string {
  return `${count} 匹`;
}
