/**
 * 用意した音の id の並び（0.4.0 U10。BR1.1・BR7.1・TD3）。音のファイル（`require`）を持たない、定数と純粋な関数だけのファイル
 * （選びの検査 `isSoundChoice`・遊びを始める時の選びの写し `soundChoicesOf`）。
 * 設定の部品（読み手・決まり）は、音のファイルを読まずに、選びが一覧にあるかを、ここだけで確かめる。
 * 音のファイル・名前・長さを持つ表は、鳴らす側の `src/prey/sounds.ts`（`SOUND_CATALOG`）。2 つの id の並びが同じことは、試験が見張る。
 *
 * - 並びの順が、S8 の「音」の行に出る順
 * - 一度配った id は変えない（変えると、保存した選びが、初めの音に戻る）。音を足すときは、ここと `src/prey/sounds.ts` の 2 か所を直す
 * - 「捕まえた」の音（`startle.wav`）は、種類の音ではないので、ここに入れない（BR4.4）
 */
import type { DeviceSettings, PlaySoundChoices } from './types';

export const SOUND_IDS = ['mouse-step', 'bird-hop', 'bird-flap', 'string', 'tail', 'teaser', 'ball-bounce', 'kedama'] as const;

/** 用意した音の id（「音なし」を含まない） */
export type SoundId = (typeof SOUND_IDS)[number];

/** 「音なし」の予約（一覧の行ではない特別な選び。BR1.4）。保存する値も、この文字 */
export const NO_SOUND = 'none';

/** 一覧にある id か（`in`・`obj[key]` は使わない。`__proto__` などは偽） */
export function isListedSoundId(value: unknown): value is SoundId {
  return typeof value === 'string' && (SOUND_IDS as readonly string[]).includes(value);
}

/** 選びとして有効か：一覧の id か、「音なし」（`none`）。形が違う値（数・null・空の文字列など）は偽 */
export function isSoundChoice(value: unknown): value is SoundId | typeof NO_SOUND {
  return value === NO_SOUND || isListedSoundId(value);
}

/**
 * 遊びを始める時の、種類ごとの音の選びの写しを作る（BR4.1）。`toPlaySequence` と同じ時に、1 回だけ呼ぶ。設定を変えない・保存しない。
 * 全部の種類の選びを写す（順番に入っていない種類の分も入れる。使う種類だけが鳴らす部品に使われる）。
 * 選びが一覧の id でも `none` でもない設定（読み手が直したあとは、ふつう起きない）は、写しに入れない（鳴らす部品が、その種類の初めの音を使う）。
 */
export function soundChoicesOf(settings: Pick<DeviceSettings, 'preySetups'>): PlaySoundChoices {
  const choices = new Map<string, string>();
  for (const setup of settings.preySetups) {
    if (isSoundChoice(setup.soundId)) choices.set(setup.kindId, setup.soundId);
  }
  return choices;
}
