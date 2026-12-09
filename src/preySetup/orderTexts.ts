/**
 * 新しい S7「獲物の順番」の文（U3。`mockups.md` の M1・`functional-spec.md` の手順 2〜4・`rules.md` の BR1.1〜BR1.10・BR4.2）。
 * 画面のないコード（投げない・保存や時計に触れない）。文は、ここに置き、画面・部品の中に直接書かない（NFR8.3）。
 * 数の入る文は関数にする。端の数（匹数・時間・段の数）は、U1 の定数（`settings/constants.ts`）から作り、ここにも書かない。
 * 押せない理由の 7 つ（匹数の「−」「＋」・時間の「−」「＋」・上へ・下へ・段を足す）と、足した・動かした・消した、の読み上げの文は、
 * 承認ずみの案（`[assumption]`。本人は確かめていない）。
 */
import { PREY_ORDER_MAX, STEP_COUNT_MAX, STEP_COUNT_MIN, STEP_SECONDS_MAX, STEP_SECONDS_MIN } from '../settings/constants';

export const ORDER_TEXT = {
  /** 画面の説明（M1）。見出しは `SETUP_TEXT.s7OrderHeading` */
  intro: '上から順に、1 種類ずつ出ます。最後まで行くと、最初に戻ります。',
  /** 段が 0 のとき、一覧の上に出す */
  empty: '順番が空です。段を足してください',
  loading: '読み込み中',
  addStep: '段を足す',
  kindLabel: '種類',
  kindHint: '押すと、種類の一覧が開きます',
  countLabel: '匹数',
  secondsLabel: '見せる時間',
  settings: '設定',
  moveUp: '上へ',
  moveDown: '下へ',
  remove: '消す',
  /** 押せないボタンの読み上げの補い（押すと理由を読む）。`Button` と同じ文 */
  blockedHint: '押せません',
  /** 種類の一覧（PreyKindPicker） */
  pickerTitle: '種類を選んでください',
  pickerClose: '閉じる',
  pickerCurrent: 'いまの種類',
  /** 押せない理由 7 つ：匹数の「−」「＋」・時間の「−」「＋」・上へ・下へ・段を足す */
  countAtMin: `${STEP_COUNT_MIN} 匹より少なくできません。出さないときは、段を消してください`,
  countAtMax: `1 つの段は ${STEP_COUNT_MAX} 匹までです`,
  secondsAtMin: `${STEP_SECONDS_MIN} 秒より短くできません`,
  secondsAtMax: `${STEP_SECONDS_MAX} 秒より長くできません`,
  atTop: '1 番目なので、上へ動かせません',
  atBottom: '最後の段なので、下へ動かせません',
  orderFull: `順番は ${PREY_ORDER_MAX} 段までです`,
} as const;

/** 段の見出し：「1 番目」（位置 0 → 1 番目。見出しとして読む） */
export function stepHeading(number: number): string {
  return `${number} 番目`;
}

/** 一覧の下の行：「順番：3 段」 */
export function orderCountLine(stepCount: number): string {
  return `順番：${stepCount} 段`;
}

/** 種類の行の文字：「種類：ネズミ」 */
export function kindRowText(name: string): string {
  return `${ORDER_TEXT.kindLabel}：${name}`;
}

/** 種類の行の読み上げ：「3 番目の段、種類、ネズミ」。同じ名前の行が並ぶので、段の番号を頭に付ける */
export function kindRowLabel(number: number, name: string): string {
  return `${stepHeading(number)}の段、${ORDER_TEXT.kindLabel}、${name}`;
}

/** 匹数の値の文：「3 匹」 */
export function stepCountText(count: number): string {
  return `${count} 匹`;
}

/** 見せる時間の値の文：「30 秒」 */
export function stepSecondsText(seconds: number): string {
  return `${seconds} 秒`;
}

/** 段の中のボタンの読み上げ：「2 番目の段、上へ」（同じ名前のボタンが段の数だけ並ぶので、段の番号を頭に付ける） */
export function stepActionLabel(number: number, action: string): string {
  return `${stepHeading(number)}の段、${action}`;
}

/** 段の中の Stepper の名前：「2 番目の段、匹数」 */
export function stepStepperLabel(number: number, label: string): string {
  return `${stepHeading(number)}の段、${label}`;
}

/** 種類の一覧の 1 行の読み上げ：「ネズミ」「ネズミ、いまの種類」 */
export function pickerRowLabel(name: string, current: boolean): string {
  return current ? `${name}、${ORDER_TEXT.pickerCurrent}` : name;
}

/** 足したあとの読み上げ：「3 番目に、ネズミの段を足しました」 */
export function addedText(number: number, name: string): string {
  return `${stepHeading(number)}に、${name}の段を足しました`;
}

/** 動かしたあとの読み上げ：「2 番目の段を 1 番目に動かしました」 */
export function movedText(fromNumber: number, toNumber: number): string {
  return `${stepHeading(fromNumber)}の段を ${stepHeading(toNumber)}に動かしました`;
}

/** 消したあとの読み上げ：「2 番目の段を消しました」 */
export function removedText(number: number): string {
  return `${stepHeading(number)}の段を消しました`;
}
