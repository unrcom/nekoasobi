/**
 * 音の診断（確かめ用。一時の物）。0.4.0 の REDMI の実機：種類が替わるたびに最初の 1〜2 秒、音が出ない。ボールは、最初の 1 個目が無音のことが多く、
 * 無音で出たボールは、あとのバウンドでも鳴らない。S8 の試し鳴らしは、最初の 1 回が鳴らないことがある。原因をコードから決められないので、端末の記録（logcat）に出す。
 * - `src/play/probeFlag.ts` の `soundProbeOn()`（ビルドのときの環境変数 `EXPO_PUBLIC_SOUND_PROBE=1`）がオンのビルドでだけ働く。オフのときは、どの関数も何もしない
 * - 行の頭は `[soundprobe]`。`adb logcat -s ReactNativeJS` で読む。`t` は、この部品を読み込んでからのミリ秒
 * - 本物の再生器へ読みに行く呼び（`currentStatus`）は、音を鳴らす道と同じ「主スレッドの待ち」を挟む。診断のために、わずかに道が変わる（診断のビルドの記録だけに使う）
 */
import type { AudioPlayer } from 'expo-audio';

import { soundProbeOn } from '../play/probeFlag';

/** オフのとき、この部品の関数は、全部何もしない */
export const PROBE_ON = soundProbeOn();

const START = Date.now();
let seq = 0;
const born = new WeakMap<AudioPlayer, { label: string; at: number }>();
/** 最後に「再生器を用意し直した」（順番の位置が変わった）時刻。合図の行に「切り替えから何ミリ秒か」を付ける */
let lastSwitchAt = 0;

/** 診断の 1 行を出す */
export function probeLine(text: string) {
  if (!PROBE_ON) return;
  seq += 1;
  console.warn(`[soundprobe] #${seq} t=${Date.now() - START} ${text}`);
}

/** 今の時刻（診断がオフなら 0）。「何ミリ秒かかったか」を測る始まり */
export function probeNow(): number {
  return PROBE_ON ? Date.now() : 0;
}

/** 再生器を作った（作るのにかかった時間つき。作る間、JS は止まる） */
export function probeCreated(player: AudioPlayer, label: string, startedAt: number) {
  if (!PROBE_ON) return;
  const at = Date.now();
  born.set(player, { label, at });
  probeLine(`created ${label} took=${at - startedAt}ms`);
}

/** 再生器を放した（放すのにかかった時間つき） */
export function probeReleased(label: string, startedAt: number) {
  if (!PROBE_ON) return;
  probeLine(`released ${label} took=${Date.now() - startedAt}ms`);
}

/** 順番の位置が変わって、再生器を用意し直した（かかった時間と、作った数・放した数つき） */
export function probePrepared(ids: readonly string[], startedAt: number, made: number, dropped: number) {
  if (!PROBE_ON) return;
  lastSwitchAt = Date.now();
  probeLine(`prepare ids=${ids.join(',')} took=${lastSwitchAt - startedAt}ms made=${made} released=${dropped}`);
}

/** 再生器の今の様子を 1 行の文字にする。読めなければ理由を返す */
export function probeStatus(player: AudioPlayer): string {
  if (!PROBE_ON) return '';
  try {
    const s = player.currentStatus;
    return `state=${s.playbackState} loaded=${s.isLoaded} playing=${s.playing} buffering=${s.isBuffering} cur=${s.currentTime.toFixed(3)} dur=${s.duration.toFixed(3)}`;
  } catch (error) {
    return `status-unreadable(${String(error)})`;
  }
}

/** 合図が来て、どの声で鳴らすか決めた（または鳴らさなかった理由） */
export function probeCue(key: string, detail: string) {
  if (!PROBE_ON) return;
  const sinceSwitch = lastSwitchAt === 0 ? 'none' : `${Date.now() - lastSwitchAt}ms`;
  probeLine(`cue ${key} sinceSwitch=${sinceSwitch} ${detail}`);
}

/** `play()` を呼ぶ前の様子と、呼ぶのにかかった時間、少し後（120 ミリ秒）の様子 */
export function probePlay(player: AudioPlayer, label: string, path: 'direct' | 'seek', call: () => void) {
  if (!PROBE_ON) {
    call();
    return;
  }
  const info = born.get(player);
  const age = info === undefined ? 'unknown' : `${Date.now() - info.at}ms`;
  const before = probeStatus(player);
  const startedAt = Date.now();
  call();
  const took = Date.now() - startedAt;
  probeLine(`play ${label} path=${path} age=${age} took=${took}ms before[${before}]`);
  setTimeout(() => probeLine(`after120 ${label} [${probeStatus(player)}]`), 120);
}

/** JS の動きが止まった（予定より大きく遅れた）ことを知らせる見張り。止めるときは、返した関数を呼ぶ */
export function probeStartHeartbeat(): () => void {
  if (!PROBE_ON) return () => undefined;
  const STEP_MS = 50;
  let expected = Date.now() + STEP_MS;
  const timer = setInterval(() => {
    const now = Date.now();
    const late = now - expected;
    if (late > 100) probeLine(`js-stall late=${late}ms`);
    expected = now + STEP_MS;
  }, STEP_MS);
  return () => clearInterval(timer);
}
