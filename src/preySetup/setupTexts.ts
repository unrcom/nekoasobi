/**
 * U9 の画面に出す文（`mockups.md` の §5。新しい M の番号は足さない）。M22・M32 は U7 の `shell/screenTexts.ts` から読む。
 */
import { soundEntryOf } from '../prey/sounds';
import { INTERVAL_MAX } from '../settings/constants';
import { NO_SOUND } from '../settings/soundIds';
import { secondsText } from './rowText';

export const SETUP_TEXT = {
  /** S7「獲物の順番」（U3。古い S7 の見出し・説明・M15・M16・合計の行・まとめて選ぶ・S8 の M17 と数の行の文は、使い手がなくなったので消した。S7 のほかの文は `orderTexts.ts`） */
  s7Back: 'ホーム',
  s7OrderHeading: '獲物の順番',
  /** S8 の戻る名前（S7 の見出しと同じ） */
  s8BackToOrder: '獲物の順番',
  M18: '色と形・動きは、獲物ごとに決まっています。',
  M19: '初めの値に戻しました',
  M33: '間がすぐのときは、ばらつきはありません',
  previewStop: '見本を止める',
  previewPlay: '見本を動かす',
  previewStill: '見本、止まっています',
  previewPlain: '見本',
  intervalLabel: '間',
  spreadLabel: 'ばらつき',
  sizeLabel: '大きさ',
  speedLabel: '速さ',
  resetButton: '初めの値に戻す',
  /** 「音」の行（0.4.0 U10。BR5.1〜BR5.5）。音の名前は、用意した音の一覧（`src/prey/sounds.ts`）の 1 か所から引く（ここには書かない）。「音なし」だけは一覧の行でない */
  soundLabel: '音',
  soundNone: '音なし',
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

/** 「音」の行の選べるもの 1 つの名前：一覧の音は一覧の `name`、「音なし」は `soundNone`、どちらでもない id は id のまま（画面を壊さない） */
export function soundOptionText(soundId: string): string {
  if (soundId === NO_SOUND) return SETUP_TEXT.soundNone;
  return soundEntryOf(soundId)?.name ?? soundId;
}

/** 音を選んだときの読み上げの文（BR5.3：選んだ音の名前を読む） */
export function soundChosenText(soundId: string): string {
  return `音は、${soundOptionText(soundId)}にしました`;
}

/** 「ばらつき」の両端の文字（0.3.1。FR4.1）：左は最小の 0 秒、右は最大＝今の「間」の秒数（ばらつきは間より長くならない） */
export function spreadEnds(intervalSec: number): readonly [string, string] {
  const sec = Number.isFinite(intervalSec) && intervalSec > 0 ? intervalSec : 0;
  return [SETUP_TEXT.ends.spreadMin, `${secondsText(sec)} 秒`];
}
