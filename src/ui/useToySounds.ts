/**
 * 遊び画面の短い音（FR2.6。v0.1 で FR4.4：獲物の種類の定義に書かれた音から再生器を作る形にした）。
 * 音がオフなら何も鳴らさない。音のファイルは scripts/make-sounds.mjs で作る。
 * - 種類ごと・音の名前ごとに別の再生器で鳴らすので、同時に動いても消し合わない
 * - 同じ音が続けて鳴る間隔の下限は、定義の minGapMs（「捕まえた」の音はここで決める）
 * - 音が 2 つ以上ある名前は順番に鳴らす（ネズミの「テ」「ケ」）
 * - 鳴り終わったら頭に戻しておく。頭に戻していないとき（まだ戻し終わっていない）は、戻し終えてから鳴らす
 *
 * 0.3.1 の B-18（獲物を多く出すと、音が抜け、ネズミの足音が止まる）への直し：
 * - 鳴らす量の全体の上限：間隔の短い音（minGapMs < 500。ネズミの足音・小鳥・ボール）は、全部の獲物を合わせて、
 *   1 秒に `SOUND_BUDGET_PER_SEC` 回までに抑える。上限に達しているときも、音の名前ごとの分け前（上限 ÷ 今鳴らしたい音の名前の数）までは
 *   鳴らす（どの音も、全く鳴らなくなることがない）。「捕まえた」と、間隔の長い音（minGapMs ≥ 500）は、上限では止めない（数えるだけ）。
 *   獲物が少なくて上限に届かないときは、今までと同じ回数が鳴る。
 * - 短い音が鳴り終わるたびに呼んでいた `pause()` をやめた（鳴り終わった再生器は、すでに止まっている）。iOS の音の仕組みを閉じる頼みが、
 *   鳴らすたびに出ていた。iOS では、再生器に `keepAudioSessionActive` を付けて、遊び画面の間は音の仕組みを開けたままにする
 * - 頭に戻すのを待たずに `play()` を呼んでいたのをやめ、戻し終えてから鳴らす
 * 本物の再生器・音の仕組みの動きは、自動テストでは見えない（実機で確かめる。code-summary.md の B-18）。
 */
import { createAudioPlayer, setAudioModeAsync, type AudioPlayer, type AudioSource } from 'expo-audio';
import { useCallback, useEffect, useMemo, useRef } from 'react';
import { Platform } from 'react-native';

import { PREY_KINDS } from '../prey/kinds';
import type { PreyKind } from '../prey/types';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const STARTLE_SOUND: AudioSource = require('../../assets/sounds/startle.wav');
/** 「捕まえた」の音が続けて鳴る間隔の下限 */
const STARTLE_MIN_GAP_MS = 120;
const STARTLE_KEY = '#startle';

/** 間隔の短い音の、全部の獲物を合わせた、1 秒あたりの上限（実機で 1 匹〜6 匹のネズミ（毎秒 9〜15 回）が止まらなかった範囲に置く） */
export const SOUND_BUDGET_PER_SEC = 16;
/** 上限を数える時間の幅（ミリ秒） */
export const SOUND_WINDOW_MS = 1000;
/** この間隔より短い音を「間隔の短い音」として、上限の対象にする（ミリ秒） */
export const FREQUENT_GAP_LIMIT_MS = 500;

type Slot = { player: AudioPlayer; seeking: boolean };
/** 1 つの音の再生器のまとまり。 */
type Bank = { slots: Slot[]; next: number; minGapMs: number; lastPlayed: number; frequent: boolean };
/** 鳴らした記録（上限を数える窓に使う） */
type Played = { at: number; key: string };

const bankKey = (kind: string, cue: string) => `${kind}:${cue}`;

/** 前に鳴らして（呼んで）から、何ミリ秒たったか。時計が戻っていたら、十分たったことにする（戻らなくなるのを避ける） */
function elapsedSince(now: number, then: number): number {
  return now >= then ? now - then : Number.POSITIVE_INFINITY;
}

function warnFailure(label: string) {
  return (error: unknown) => console.warn(`[sound] seek failed (${label})`, error);
}

/**
 * 鳴らす。前に鳴らし終えた位置にいるとき（頭に戻っていない）は、頭に戻し終えてから鳴らす（待たずに鳴らすと、終わりの位置から始まって、鳴らないことがある）。
 * 戻している最中に、同じ再生器へ次の呼び出しが来たら、その呼び出しは見送る（重ねない）。
 */
function replay(slot: Slot, label: string) {
  const { player } = slot;
  try {
    if (player.currentTime > 0) {
      if (slot.seeking) return;
      slot.seeking = true;
      player
        .seekTo(0)
        .catch(warnFailure(label))
        .then(() => {
          slot.seeking = false;
          try {
            player.play();
          } catch (error) {
            console.warn(`[sound] play failed (${label})`, error);
          }
        });
      return;
    }
    player.play();
  } catch (error) {
    slot.seeking = false;
    console.warn(`[sound] play failed (${label})`, error);
  }
}

/** 鳴り終わったら頭に戻しておく。次に鳴らすとき、戻すのを待たずにすぐ鳴るように。（止める頼み `pause()` は出さない。鳴り終わった再生器は止まっている） */
function rewindOnFinish(player: AudioPlayer, label: string): { remove: () => void } {
  return player.addListener('playbackStatusUpdate', (status) => {
    if (!status.didJustFinish) return;
    player.seekTo(0).catch((error) => console.warn(`[sound] rewind failed (${label})`, error));
  });
}

/** 再生器を作る。作れないときは知らせて、その音は鳴らさない（遊びは止めない）。 */
function makePlayer(source: AudioSource, label: string): AudioPlayer | null {
  try {
    // iOS：短い音を何度も鳴らすので、遊び画面の間は音の仕組みを開けたままにする（閉じる・開けるを、鳴らすたびにしない）
    return Platform.OS === 'ios' ? createAudioPlayer(source, { keepAudioSessionActive: true }) : createAudioPlayer(source);
  } catch (error) {
    console.warn(`[sound] could not create player (${label})`, error);
    return null;
  }
}

/** 定義の音から、音の名前ごとの再生器を作る。 */
function createBanks(kinds: readonly PreyKind<unknown>[]): Map<string, Bank> {
  const banks = new Map<string, Bank>();
  const add = (key: string, sources: AudioSource[], minGapMs: number, frequent: boolean) => {
    const slots = sources
      .map((source, i) => makePlayer(source, `${key}:${i}`))
      .filter((p): p is AudioPlayer => p !== null)
      .map((player) => ({ player, seeking: false }));
    banks.set(key, { slots, next: 0, minGapMs, lastPlayed: Number.NEGATIVE_INFINITY, frequent });
  };
  for (const kind of kinds) {
    for (const [cue, sound] of Object.entries(kind.sounds)) {
      add(bankKey(kind.id, cue), sound.sources, sound.minGapMs, sound.minGapMs < FREQUENT_GAP_LIMIT_MS);
    }
  }
  add(STARTLE_KEY, [STARTLE_SOUND], STARTLE_MIN_GAP_MS, false); // 「捕まえた」は、上限で止めない
  return banks;
}

function releaseBanks(banks: Map<string, Bank>, subscriptions: { remove: () => void }[]) {
  subscriptions.forEach((s) => s.remove());
  banks.forEach((bank, key) =>
    bank.slots.forEach(({ player }) => {
      try {
        player.remove();
      } catch (error) {
        console.warn(`[sound] could not release player (${key})`, error);
      }
    }),
  );
}

/**
 * 全部の獲物を合わせた、鳴らす量の上限（間隔の短い音だけが対象）。
 * - `played`：今から窓の幅の間に鳴らした記録（全部の音。数えるだけの音も入れる）。古いもの・時計が戻って「未来」になったものは、呼ぶたびに捨てる
 * - `wanted`：音の名前ごとに、最後に「鳴らしたい」と呼ばれた時刻（鳴らしたかどうかに関わらない）。窓の幅の間に呼ばれた名前の数が「今鳴らしたい音の数」
 */
type Budget = { played: Played[]; wanted: Map<string, number> };

function freshBudget(): Budget {
  return { played: [], wanted: new Map() };
}

function prune(budget: Budget, now: number) {
  const alive = (at: number) => now >= at && now - at < SOUND_WINDOW_MS;
  budget.played = budget.played.filter((p) => alive(p.at));
  budget.wanted.forEach((at, key) => {
    if (!alive(at)) budget.wanted.delete(key);
  });
}

/** 間隔の短い音を、今鳴らしてよいか。上限に届いていなければ鳴らす。届いているときは、その音の名前の分け前（上限 ÷ 今鳴らしたい音の数）までは鳴らす */
function withinBudget(budget: Budget, key: string, now: number): boolean {
  budget.wanted.set(key, now);
  prune(budget, now);
  if (budget.played.length < SOUND_BUDGET_PER_SEC) return true;
  const share = Math.max(1, Math.floor(SOUND_BUDGET_PER_SEC / Math.max(1, budget.wanted.size)));
  const mine = budget.played.reduce((n, p) => (p.key === key ? n + 1 : n), 0);
  return mine < share;
}

export function useToySounds(soundOn: boolean, kinds: readonly PreyKind<unknown>[] = PREY_KINDS) {
  const banks = useRef<Map<string, Bank>>(new Map());
  const budget = useRef<Budget>(freshBudget());
  const warnedMissing = useRef(new Set<string>());
  const soundOnRef = useRef(soundOn);
  soundOnRef.current = soundOn;

  useEffect(() => {
    const created = createBanks(kinds);
    const subscriptions: { remove: () => void }[] = [];
    created.forEach((bank, key) => bank.slots.forEach((s, i) => subscriptions.push(rewindOnFinish(s.player, `${key}:${i}`))));
    banks.current = created;
    budget.current = freshBudget();
    return () => {
      banks.current = new Map();
      releaseBanks(created, subscriptions);
    };
  }, [kinds]);

  useEffect(() => {
    if (!soundOn) return;
    // 消音スイッチがオンでも鳴らし、ほかのアプリの音は止めない
    setAudioModeAsync({ playsInSilentMode: true, interruptionMode: 'mixWithOthers' }).catch((error) =>
      console.warn('[sound] could not set audio mode', error),
    );
  }, [soundOn]);

  const playKey = useCallback((key: string) => {
    if (!soundOnRef.current) return;
    const bank = banks.current.get(key);
    if (!bank) {
      // 定義にない音の名前（作りの誤り）。毎フレーム出ないよう 1 回だけ知らせる
      if (!warnedMissing.current.has(key)) console.warn(`[sound] no sound is defined for ${key}`);
      warnedMissing.current.add(key);
      return;
    }
    if (bank.slots.length === 0) return; // 作れなかった再生器は、作るときに知らせている
    const now = Date.now();
    prune(budget.current, now); // 古い記録は、どの音が呼ばれても捨てる（長い遊びでもたまらない）
    if (bank.frequent) {
      if (!withinBudget(budget.current, key, now)) return; // 全体の上限（分け前を使い切った）
    }
    if (elapsedSince(now, bank.lastPlayed) < bank.minGapMs) return;
    bank.lastPlayed = now;
    budget.current.played.push({ at: now, key });
    const slot = bank.slots[bank.next % bank.slots.length];
    bank.next = (bank.next + 1) % bank.slots.length;
    replay(slot, key);
  }, []);

  return useMemo(
    () => ({
      /** 種類の定義の sounds にある名前の音を鳴らす（ない名前は鳴らさない） */
      play: (kind: string, cue: string) => playKey(bankKey(kind, cue)),
      /** 「捕まえた」の音 */
      playStartle: () => playKey(STARTLE_KEY),
    }),
    [playKey],
  );
}
