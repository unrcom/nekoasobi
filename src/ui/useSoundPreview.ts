/**
 * S8 の「音」の行の試し鳴らし（0.4.0 U10。BR5.2・TD6）。`useToySounds`（遊びの画面の部品）とは別の、小さな部品。
 * - 再生器は、S8 が開いている間だけ作り（選べる音のファイルごと）、閉じたら外す
 * - 選んだ音を、1 回だけ鳴らす。遊びの間の決め（声・間隔の下限・全体の上限）は使わない
 * - 前の試し鳴らしが鳴っているときは、止めて頭に戻してから、最後に選んだ音を鳴らす（重ねない）
 * - 全体の音がオフのとき・「音なし」のときは鳴らさない（選びは、呼ぶ側が保存する）
 * - ファイルが 2 つの音（ネズミの「テ」「ケ」）は、順に鳴らして「テケテケ」にする（間は `PREVIEW_GAP_MS`。私の案）
 * - 再生器が作れないときは、知らせて（ログ）鳴らさない。選びの保存は止めない
 *
 * **決めていないこと（実機で確かめる。code-summary.md に「確かめていない」と書いた）**：
 * - 止め方：今の作りは、前の音の再生器へ `pause()` と `seekTo(0)` を頼む（B-18 で、遊びの間の鳴らし方から `pause()` を外した経緯があるので、
 *   これを使うかは決めていない。ここは、選ぶときにしか呼ばないので、仮にこの作りにした）
 * - 音の仕組み：`useToySounds` の今の作りに合わせた（消音スイッチがオンでも鳴らす `playsInSilentMode`・ほかのアプリの音を止めない `mixWithOthers`・
 *   iOS の再生器に付ける `keepAudioSessionActive`）。S8 でも同じでよいかは、実機で確かめる
 */
import { setAudioModeAsync } from 'expo-audio';
import { useCallback, useEffect, useRef } from 'react';

import { SOUND_CATALOG } from '../prey/sounds';
import { NO_SOUND } from '../settings/soundIds';
import { probeLine, probeNow } from './soundProbe';
import { makePlayer, releasePlayer, replay, type Slot } from './useToySounds';

/** ファイルが 2 つ以上の音を、順に鳴らすときの間（ミリ秒。私の案。聞こえ方は実機で確かめる） */
export const PREVIEW_GAP_MS = 110;

/** @returns 音の id（一覧の id か `none`）を渡すと、その音を 1 回鳴らす関数。同じ関数を返し続ける */
export function useSoundPreview(soundOn: boolean): (soundId: string) => void {
  const slots = useRef<Map<string, Slot[]>>(new Map());
  const playing = useRef<Slot[]>([]);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const warnedMissing = useRef(new Set<string>());
  const mountedAtRef = useRef(0);
  const soundOnRef = useRef(soundOn);
  soundOnRef.current = soundOn;

  // S8 が開いている間だけ、選べる音のファイルごとに再生器を作る
  useEffect(() => {
    const mountedAt = probeNow();
    mountedAtRef.current = mountedAt;
    const created = new Map<string, Slot[]>();
    for (const entry of SOUND_CATALOG) {
      const list: Slot[] = [];
      entry.sources.forEach((source, i) => {
        const player = makePlayer(source, `preview:${entry.id}:${i}`);
        if (player !== null) list.push({ player, seeking: false });
      });
      created.set(entry.id, list);
    }
    slots.current = created;
    probeLine(`preview-mounted players=${Array.from(created.values()).reduce((n, l) => n + l.length, 0)} took=${Date.now() - mountedAt}ms`);
    return () => {
      timers.current.forEach((timer) => clearTimeout(timer));
      timers.current = [];
      playing.current = [];
      slots.current = new Map();
      created.forEach((list, id) =>
        list.forEach(({ player }) => releasePlayer(player, `preview:${id}`)),
      );
    };
  }, []);

  useEffect(() => {
    if (!soundOn) return;
    // 消音スイッチがオンでも鳴らし、ほかのアプリの音は止めない（useToySounds と同じ。実機で確かめる）
    setAudioModeAsync({ playsInSilentMode: true, interruptionMode: 'mixWithOthers' }).catch((error) =>
      console.warn('[sound] could not set audio mode (preview)', error),
    );
  }, [soundOn]);

  return useCallback((soundId: string) => {
    probeLine(`preview-press ${soundId} sinceMount=${Date.now() - mountedAtRef.current}ms`);
    // 前の試し鳴らしを止めて、頭に戻す（重ねない）
    timers.current.forEach((timer) => clearTimeout(timer));
    timers.current = [];
    playing.current.forEach(({ player }) => {
      try {
        player.pause();
        player.seekTo(0).catch((error) => console.warn('[sound] preview rewind failed', error));
      } catch (error) {
        console.warn('[sound] could not stop the preview', error);
      }
    });
    playing.current = [];
    if (!soundOnRef.current || soundId === NO_SOUND) return;
    const list = slots.current.get(soundId);
    if (!list || list.length === 0) {
      // 一覧にない id、または再生器が作れなかった音（作れなかったことは、作るときに知らせている）。選びの保存は止めない
      if (!list && !warnedMissing.current.has(soundId)) console.warn(`[sound] no preview sound for ${String(soundId)}`);
      warnedMissing.current.add(soundId);
      return;
    }
    playing.current = list;
    list.forEach((slot, i) => {
      const label = `preview:${soundId}:${i}`;
      if (i === 0) replay(slot, label);
      else timers.current.push(setTimeout(() => replay(slot, label), i * PREVIEW_GAP_MS));
    });
  }, []);
}
