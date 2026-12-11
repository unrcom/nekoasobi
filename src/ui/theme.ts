/** 色・文字・間隔（design-system-mapping.md）。 */
import { PLAY_COLORS } from '../prey/kinds/palette';

export const colors = {
  /** いちばん大きいボタンの地・選んでいる選択肢の地（v0.3：黒。design-system-mapping.md の §1） */
  primary: '#1A1A1A',
  onPrimary: '#FFFFFF',
  text: '#1A1A1A',
  textMuted: '#4A4F57',
  surface: '#FFFFFF',
  surfaceAlt: '#F2F4F7',
  border: '#5F6670',
  error: '#B3261E',
  errorSurface: '#FCEEEE',
  success: '#1B6E3A',
  /** 押せないボタンの地・文字（v0.3 で足す。色だけでなく、読み上げでも「押せません」と伝える） */
  disabledSurface: '#E3E6EA',
  disabledText: '#5F6670',
  playBgDark: PLAY_COLORS.bgDark,
  playBgLight: PLAY_COLORS.bgLight,
  toyBlue: PLAY_COLORS.blue,
  toyYellow: PLAY_COLORS.yellow,
  toyWhite: PLAY_COLORS.white,
  toyBlack: PLAY_COLORS.black,
  toyOutline: '#2A2F38',
  resultDim: '#1E2024',
  resultText: '#B8BCC4',
  scrim: 'rgba(0, 0, 0, 0.45)',
} as const;

/** アプリ名（S0 の見出し・S2 の上。FR12.1。公開の名前は「ネコあそび」） */
export const APP_NAME = 'ネコあそび';

/** 中身の幅の上限（pt。タブレットで画面の真ん中に寄せる。NFR7.2） */
export const CONTENT_MAX_WIDTH = 560;

export const fontSize = {
  /** アプリ名（本文の2倍） */
  appName: 34,
  title: 24,
  body: 17,
  caption: 14,
  resultTime: 48,
} as const;

export const spacing = {
  xs: 4,
  sm: 8,
  md: 16,
  lg: 24,
  xl: 32,
  xxl: 48,
} as const;

/** 押せる部品の最小の大きさ（pt） */
export const MIN_TOUCH = 44;
/** Apple・Google のサインインのボタンの高さ・角の丸み（pt）。2 つを同じ大きさにそろえる（UT-21。NFR8.2） */
export const PROVIDER_BUTTON_HEIGHT = 48;
export const PROVIDER_BUTTON_RADIUS = 8;
/** 「ネコを遊ばせる」の高さ */
export const PLAY_BUTTON_HEIGHT = 96;
/** タブレットとみなす短い辺の長さ（pt） */
export const TABLET_MIN_SIDE = 600;
/**
 * `Modal` の `supportedOrientations`（iOS だけ。Android は無視する）。付けないと、iOS の `Modal` は縦だけを許すので、横向きで開くと、画面が縦に変わる
 * （0.4.0 の実機の iPad。種類の一覧・確認の窓・メモの入力）。全部の向きを許せば、開く前の向きのまま開く。アプリ全体の許しの外へは回らない
 */
export const MODAL_ORIENTATIONS = ['portrait', 'portrait-upside-down', 'landscape', 'landscape-left', 'landscape-right'] as const;
