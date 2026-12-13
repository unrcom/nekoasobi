/**
 * 用意した音の一覧（0.4.0 U10。BR1.1〜BR1.5・BR5.4。`ToySounds` の表）。音の名前・音のファイル・長さは、ここ 1 か所だけに書く。
 * - 選べる音は、この表の 8 つと「音なし」（`none`。一覧の行ではない）。どの種類でも、全部選べる（BR1.3）
 * - 画面（S8）の名前・読み上げは `name`、鳴らす部品（`useToySounds`・S8 の試し鳴らし）はファイルと `durationMs` を、ここから引く
 * - 種類の定義の「初めの音」も、ここから引く（`defaultMainSound`）。定義の側には、音のファイルの `require` を書かない
 * - `durationMs`：音のファイルのうち、いちばん長いものの長さ（切り捨てたミリ秒）。`scripts/make-sounds.mjs` が書き出す長さと同じ値で、
 *   声ごとの効く間隔の下限（max（種類の値、この長さ））に使う。ファイルの実際の長さと合うことは、試験が見張る
 * - 一度配った id は変えない。id の並び（`SOUND_IDS`）は音のファイルを持たない定数で、`src/settings/soundIds.ts` にある（設定の部品が読む）。
 *   音を足すときは、その 2 か所を直す（食い違いは試験が見張る）
 * - 名前（聞こえ方）のうち、新しい 2 つ（ボール「ぼよーん」は私の案、けだま「ヒョコ」は本人の指定）で、2026-12-13 の調整のあとで、ここの 1 か所を直せる
 * - 自分の音（端末のファイル・通信で入れる音）は、この版では入れない（BR1.5）。ここにあるのは、アプリに入れて配る音だけ
 */
import type { AudioSource } from 'expo-audio';

import type { SoundId } from '../settings/soundIds';
import type { PreySound } from './types';

export type SoundEntry = {
  id: SoundId;
  /** 画面と読み上げに出す名前（聞こえ方）。一覧の中で一意 */
  name: string;
  /** 音のファイル。2 つ以上のときは、順番に交互に鳴らす（ネズミの「テ」「ケ」） */
  sources: AudioSource[];
  durationMs: number;
};

/* eslint-disable @typescript-eslint/no-require-imports -- アセットは require で読み込む */
export const SOUND_CATALOG: readonly SoundEntry[] = [
  // 足音「テ」「ケ」。交互に鳴らして「テケテケ」にする（長さは、長い方）
  { id: 'mouse-step', name: 'テケテケ', sources: [require('../../assets/sounds/mouse-te.wav'), require('../../assets/sounds/mouse-ke.wav')], durationMs: 49 },
  { id: 'bird-hop', name: 'チッ', sources: [require('../../assets/sounds/bird-hop.wav')], durationMs: 40 },
  { id: 'bird-flap', name: 'パタタッ', sources: [require('../../assets/sounds/bird-flap.wav')], durationMs: 259 },
  { id: 'string', name: 'シュッ', sources: [require('../../assets/sounds/string.wav')], durationMs: 160 },
  { id: 'tail', name: 'ポワン', sources: [require('../../assets/sounds/tail.wav')], durationMs: 220 },
  { id: 'teaser', name: 'ボヨーン', sources: [require('../../assets/sounds/teaser.wav')], durationMs: 549 },
  // 0.4.0 U10 の新しい 2 つ（`scripts/make-sounds.mjs` が作る。名前・聞こえ方は私の案。2026-12-13 の調整で直せる）
  { id: 'ball-bounce', name: 'ぼよーん', sources: [require('../../assets/sounds/ball-bounce.wav')], durationMs: 280 },
  { id: 'kedama', name: 'ヒョコ', sources: [require('../../assets/sounds/kedama.wav')], durationMs: 139 },
];
/* eslint-enable @typescript-eslint/no-require-imports */

/** id から音を引く。一覧にない id・「音なし」（`none`）・文字列でない値は undefined（自分の並びだけを見る。`__proto__` なども undefined） */
export function soundEntryOf(id: unknown): SoundEntry | undefined {
  return typeof id === 'string' ? SOUND_CATALOG.find((entry) => entry.id === id) : undefined;
}

/**
 * 種類の定義が持つ、主な音の初めの音（`PreySound`）を作る。音のファイルは、一覧の `defaultSoundId` の音から引く。
 * 一覧にない id のときは投げる（定義を作るとき＝アプリを起こしたときに分かる。遊びの途中には起きない）。
 */
export function defaultMainSound(soundId: string, minGapMs: number): PreySound {
  const entry = soundEntryOf(soundId);
  if (!entry) throw new Error(`[prey] defaultSoundId ${String(soundId)} is not in the sound catalog`);
  return { sources: entry.sources, minGapMs };
}
