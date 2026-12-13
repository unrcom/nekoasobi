/**
 * 遊びの画面の色の組（PreyCatalog。ADR-001）。今の toyPalette を ui/theme から移した。値は変えていない。
 * 背景の設定（暗い・明るい）ごとに 1 つ。暗い背景は青・黄・白、明るい背景は青・黄・黒（縁取りつき）。
 * UI スレッドで使うので、色の値はこのファイルの定数として持つ（ui/theme.ts の colors も、ここから読む）。
 * contrast は体と反対の色（暗い背景は #111111、明るい背景は #F5F5F5。BR7.7）。U2 のけだまの白目に使う。
 */

/** 遊びの画面で使う色（ui/theme.ts の colors が同じ値を読む） */
export const PLAY_COLORS = {
  bgDark: '#14161A',
  bgLight: '#D9DCE0',
  blue: '#3D7BFF',
  yellow: '#F2C230',
  /** 小鳥の赤 */
  red: '#E5302A',
  white: '#F5F5F5',
  black: '#111111',
} as const;

/** 遊びの背景の設定（settingsStore の Background と同じ値）。 */
export type PlayBackground = 'dark' | 'light';

export type PlayPalette = { background: string; toys: string[]; mouse: string; bird: string; outline: string | null; contrast: string };

const DARK: PlayPalette = {
  background: PLAY_COLORS.bgDark,
  toys: [PLAY_COLORS.blue, PLAY_COLORS.yellow, PLAY_COLORS.white],
  mouse: PLAY_COLORS.white,
  bird: PLAY_COLORS.red,
  outline: null,
  contrast: PLAY_COLORS.black,
};

const LIGHT: PlayPalette = {
  background: PLAY_COLORS.bgLight,
  toys: [PLAY_COLORS.blue, PLAY_COLORS.yellow, PLAY_COLORS.black],
  mouse: PLAY_COLORS.black,
  bird: PLAY_COLORS.red,
  // 青・黄色にも縁を付けない（動作確認のときの依頼）
  outline: null,
  contrast: PLAY_COLORS.white,
};

/** 遊び画面の色。暗い背景は青・黄・白、明るい背景は青・黄・黒。毎コマ作り直さないよう、2 つの組を使い回す。 */
export function toyPalette(background: PlayBackground): PlayPalette {
  'worklet';
  return background === 'light' ? LIGHT : DARK;
}
