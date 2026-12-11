/**
 * 遊び画面の短い音（FR2.6。v0.1 で FR4.4：獲物の種類の定義に書かれた音から再生器を作る形にした）。
 * 音がオフなら何も鳴らさない。音のファイルは scripts/make-sounds.mjs で作る。
 * - 種類ごと・音の名前ごとに別の再生器で鳴らすので、同時に動いても消し合わない
 * - 音が 2 つ以上ある名前は順番に鳴らす（ネズミの「テ」「ケ」）
 * - 鳴り終わったら頭に戻しておく。頭に戻していないとき（まだ戻し終わっていない）は、戻し終えてから鳴らす
 *
 * 0.3.1 の B-18（獲物を多く出すと、音が抜け、ネズミの足音が止まる）への直し：
 * - 鳴らす量の全体の上限：間隔の短い音（効く間隔の下限 < 500。ネズミの足音・小鳥・ボール）は、全部の獲物を合わせて、
 *   1 秒に `SOUND_BUDGET_PER_SEC` 回までに抑える。上限に達しているときも、音の名前ごとの分け前（上限 ÷ 今鳴らしたい音の名前の数）までは
 *   鳴らす（どの音も、全く鳴らなくなることがない）。「捕まえた」と、間隔の長い音（効く間隔の下限 ≥ 500）は、上限では止めない（数えるだけ）。
 *   獲物が少なくて上限に届かないときは、今までと同じ回数が鳴る。
 * - 短い音が鳴り終わるたびに呼んでいた `pause()` をやめた（鳴り終わった再生器は、すでに止まっている）。iOS の音の仕組みを閉じる頼みが、
 *   鳴らすたびに出ていた。iOS では、再生器に `keepAudioSessionActive` を付けて、遊び画面の間は音の仕組みを開けたままにする
 * - 頭に戻すのを待たずに `play()` を呼んでいたのをやめ、戻し終えてから鳴らす
 * 本物の再生器・音の仕組みの動きは、自動テストでは見えない（実機で確かめる。code-summary.md の B-18）。
 *
 * 0.4.0 U10（獲物の音の入れ替え。N-05。BR2.3・BR4.1〜BR4.5・TD10）：
 * - 種類ごとの「主な音」（`PreyKind.mainCue`）は、設定で選んだ音（遊びを始める時の写し `soundChoices`）のファイルで鳴らす。
 *   選びがない種類は、その種類の初めの音（`defaultSoundId`）。選びが「音なし」（`none`）の種類は、主な音を鳴らさない。
 *   小鳥の `flap` と「捕まえた」は選べず、定義のまま（1 つの再生器のまとまり）
 * - 主な音の再生器は、**声** と呼ぶまとまりにして、1 種類につき 5 個（`VOICES_PER_KIND`。`[FD-Q11]`＝本人の指示：獲物は 1 種類ずつ登場し、
 *   同時に 5 匹を超えないため）。ファイルが 2 つの音（ネズミの「テ」「ケ」）は、声ごとにファイルの数だけ再生器を持つ（ネズミは 5 × 2 = 10 個。私の案）。
 *   「テ」「ケ」の交互は、呼び出しごとに数える（どの声で鳴らしても「テ」「ケ」「テ」「ケ」の順。声ごとに数えると「テ」ばかり続くため。私の案）。
 *   5 個にするのは主な音だけ（私の案。本人は決めていない）
 * - **間隔の下限は、声ごと**：max（種類の定義の `minGapMs`、選んだ音の長さ `durationMs`）。声を作る時に 1 回だけ計算する。
 *   鳴らす呼び出しには、どの獲物かの印がないので、間隔が過ぎている声を、順に 1 つ選んで鳴らす（見るのは最大 5 個）。全部の声が間隔の中なら、その呼び出しは鳴らさない。
 *   「音の名前ごとに 1 つの間隔」だった今までと違い、5 匹が近い時刻にはずんでも、それぞれ別の声で鳴る
 * - **全体の上限（1 秒に 16 回）と、音の名前ごとの分け前は、今のまま**。声を選ぶ前に当てる。間隔の短い音として数えるか（500 ミリ秒未満）は、声ごとの効く間隔で決める
 * - 声を作るのは、`kinds`（遊びの順番に入っている種類）の分だけ。遊びを始める時の写し（`kinds`・`soundChoices`）は、遊びの間、同じ物を渡す
 *   （渡す物が変わるたびに、全部の再生器を作り直すため）
 */
import { createAudioPlayer, setAudioModeAsync, type AudioPlayer, type AudioSource } from 'expo-audio';
import { useCallback, useEffect, useMemo, useRef } from 'react';
import { Platform } from 'react-native';

import { PREY_KINDS } from '../prey/kinds';
import { soundEntryOf } from '../prey/sounds';
import type { PreyKind, PreySound } from '../prey/types';
import { NO_SOUND } from '../settings/soundIds';
import type { PlaySoundChoices } from '../settings/types';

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
/** 主な音の声の数（1 種類につき。0.4.0 U10 の `[FD-Q11]`） */
export const VOICES_PER_KIND = 5;

/** 1 つの再生器と、頭に戻している最中かの印。S8 の試し鳴らし（`useSoundPreview`）も、同じ `replay`・`makePlayer` を使う */
export type Slot = { player: AudioPlayer; seeking: boolean };
/**
 * 1 つの声。音のファイルの数だけの再生器（slots）を持つ（どのファイルを鳴らすかは、声ではなく Bank の file が決める）。
 * minGapMs は、この声の効く間隔の下限（max（種類の値、選んだ音の長さ））。声を作る時に 1 回だけ決める。lastPlayed は、この声が最後に鳴らした時刻
 */
type Voice = { slots: Slot[]; minGapMs: number; lastPlayed: number };
/**
 * 1 つの音の名前の声の並び。cursor は次に見る声（順に回す）。主な音は 5 つの声、ほかの音（小鳥の flap・「捕まえた」）は 1 つの声。
 * 声のない（「音なし」を選んだ・再生器が 1 つも作れなかった）ときは、何も鳴らさない。
 * file・fileCount：音のファイルが 2 つ以上の音（ネズミの「テ」「ケ」）を、**呼び出しごと**に交互に鳴らすための番号（どの声で鳴らしても、
 * 「テ」「ケ」「テ」「ケ」の順になる。声ごとに数えると、「テテテテテ」「ケケケケケ」と続いてしまうため）。fileCount はファイルの数。
 * frequent は、間隔の短い音として上限に数えるか。同じ名前の声は、効く間隔の下限が同じなので、まとめて持つ（声を作る時に 1 回だけ決める）
 */
type Bank = { voices: Voice[]; cursor: number; file: number; fileCount: number; frequent: boolean };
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
export function replay(slot: Slot, label: string) {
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

/**
 * 鳴り終わったら頭に戻しておく。次に鳴らすとき、戻すのを待たずにすぐ鳴るように。
 * iOS：止める頼み `pause()` は出さない（鳴り終わった再生器は止まっている。B-18）。
 * Android：頭に戻す前に `pause()` を出す。Android の再生器は、鳴り終わっても「鳴らす」状態を持ったままで、そのまま頭に戻すと、また鳴り出して、
 * 鳴り終わるたびに繰り返す（0.4.0 の実機で、ボール 1 匹の「ぼよーん」が、はずみと関係なくたくさん鳴った）。止める頼みは、この「鳴らす」状態を外す
 */
function rewindOnFinish(player: AudioPlayer, label: string): { remove: () => void } {
  return player.addListener('playbackStatusUpdate', (status) => {
    if (!status.didJustFinish) return;
    if (Platform.OS === 'android') {
      try {
        player.pause();
      } catch (error) {
        console.warn(`[sound] pause after finish failed (${label})`, error);
      }
    }
    player.seekTo(0).catch((error) => console.warn(`[sound] rewind failed (${label})`, error));
  });
}

/** 再生器を作る。作れないときは知らせて、その音は鳴らさない（遊びは止めない）。 */
export function makePlayer(source: AudioSource, label: string): AudioPlayer | null {
  try {
    // iOS：短い音を何度も鳴らすので、遊び画面の間は音の仕組みを開けたままにする（閉じる・開けるを、鳴らすたびにしない）
    return Platform.OS === 'ios' ? createAudioPlayer(source, { keepAudioSessionActive: true }) : createAudioPlayer(source);
  } catch (error) {
    console.warn(`[sound] could not create player (${label})`, error);
    return null;
  }
}

/** 1 つの声を作る。再生器が 1 つも作れなかった声は、null（その声は使わない） */
function makeVoice(sources: AudioSource[], minGapMs: number, label: string): Voice | null {
  const slots = sources
    .map((source, i) => makePlayer(source, `${label}:${i}`))
    .filter((p): p is AudioPlayer => p !== null)
    .map((player) => ({ player, seeking: false }));
  return slots.length === 0 ? null : { slots, minGapMs, lastPlayed: Number.NEGATIVE_INFINITY };
}

/** 声を `count` 個作って、声の並び（Bank）にする。作れなかった声は並べない。frequent は、効く間隔の下限が 500 ミリ秒未満か（呼ぶ側が決めて渡す） */
function makeBank(sources: AudioSource[], minGapMs: number, count: number, frequent: boolean, key: string): Bank {
  const voices: Voice[] = [];
  for (let v = 0; v < count; v += 1) {
    const voice = makeVoice(sources, minGapMs, `${key}#${v}`);
    if (voice !== null) voices.push(voice);
  }
  return { voices, cursor: 0, file: 0, fileCount: Math.max(1, sources.length), frequent };
}

/**
 * 主な音の、鳴らす音のファイルと長さを決める（BR2.1・BR2.2・BR4.3）。選び（なければ初めの音）が一覧にあればその音、
 * 「音なし」（`none`）なら null（鳴らさない）。一覧にない id なら、その種類の初めの音（それも一覧になければ、定義の音のファイル・長さ 0）
 */
function mainSoundOf(kind: PreyKind<unknown>, defined: PreySound, choice: string | undefined): { sources: AudioSource[]; durationMs: number } | null {
  const wanted = choice ?? kind.defaultSoundId;
  if (wanted === NO_SOUND) return null;
  const entry = soundEntryOf(wanted) ?? soundEntryOf(kind.defaultSoundId);
  return entry ? { sources: entry.sources, durationMs: entry.durationMs } : { sources: defined.sources, durationMs: 0 };
}

/** 定義の音と、遊びを始める時の写しの選びから、音の名前ごとの声の並びを作る。`kinds` に入っている種類の分だけ作る。 */
function createBanks(kinds: readonly PreyKind<unknown>[], soundChoices: PlaySoundChoices | undefined): Map<string, Bank> {
  const banks = new Map<string, Bank>();
  for (const kind of kinds) {
    for (const [cue, sound] of Object.entries(kind.sounds)) {
      const key = bankKey(kind.id, cue);
      if (cue === kind.mainCue) {
        const main = mainSoundOf(kind, sound, soundChoices?.get(kind.id));
        if (main === null) {
          banks.set(key, { voices: [], cursor: 0, file: 0, fileCount: 1, frequent: false }); // 「音なし」。鳴らさない（作りの誤りの知らせは出さない）
          continue;
        }
        // 声ごとの効く間隔の下限は、種類の値と音の長さの大きい方。声を作る時に 1 回だけ決める（毎回の呼び出しで計算しない。TD10）
        const minGapMs = Math.max(sound.minGapMs, main.durationMs);
        banks.set(key, makeBank(main.sources, minGapMs, VOICES_PER_KIND, minGapMs < FREQUENT_GAP_LIMIT_MS, key));
      } else {
        banks.set(key, makeBank(sound.sources, sound.minGapMs, 1, sound.minGapMs < FREQUENT_GAP_LIMIT_MS, key)); // 選べない音は、1 つの声（今のまま）
      }
    }
  }
  banks.set(STARTLE_KEY, makeBank([STARTLE_SOUND], STARTLE_MIN_GAP_MS, 1, false, STARTLE_KEY)); // 「捕まえた」は、上限で止めない
  return banks;
}

function releaseBanks(banks: Map<string, Bank>, subscriptions: { remove: () => void }[]) {
  subscriptions.forEach((s) => s.remove());
  banks.forEach((bank, key) =>
    bank.voices.forEach((voice) =>
      voice.slots.forEach(({ player }) => {
        try {
          player.remove();
        } catch (error) {
          console.warn(`[sound] could not release player (${key})`, error);
        }
      }),
    ),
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

/**
 * 間隔が過ぎている声を、順に 1 つ選ぶ（次に見る声から数え、見つけたら、その次を次に見る声にする）。全部の声が間隔の中なら null。
 * 毎コマの呼び出しの道なので、新しい配列・オブジェクトを作らない（見るのは、声の数＝最大 5 個）
 */
function pickVoice(bank: Bank, now: number): Voice | null {
  const count = bank.voices.length;
  for (let i = 0; i < count; i += 1) {
    const index = (bank.cursor + i) % count;
    const voice = bank.voices[index];
    if (elapsedSince(now, voice.lastPlayed) >= voice.minGapMs) {
      bank.cursor = (index + 1) % count;
      return voice;
    }
  }
  return null;
}

/**
 * 種類の id の並びから、種類の定義の並び（`PREY_KINDS` の順）を作る。遊びの順番に入っている種類だけ、声を作るため（BR2.3 の 5）。
 * 一覧にない id は入れない。遊びを始める時に 1 回だけ作り、遊びの間、同じ物を `useToySounds` に渡す（渡す物が変わると、再生器を作り直す）
 */
export function kindsOfPlay(kindIds: Iterable<string>): readonly PreyKind<unknown>[] {
  const wanted = new Set(kindIds);
  return PREY_KINDS.filter((kind) => wanted.has(kind.id));
}

/**
 * @param kinds 声を作る種類（遊びの順番に入っている種類。省略すると、全種類）。遊びの間、同じ物を渡す
 * @param soundChoices 遊びを始める時の、種類ごとの音の選びの写し（省略すると、どの種類も初めの音）。遊びの間、同じ物を渡す
 */
export function useToySounds(soundOn: boolean, kinds: readonly PreyKind<unknown>[] = PREY_KINDS, soundChoices?: PlaySoundChoices) {
  const banks = useRef<Map<string, Bank>>(new Map());
  const budget = useRef<Budget>(freshBudget());
  const warnedMissing = useRef(new Set<string>());
  const soundOnRef = useRef(soundOn);
  soundOnRef.current = soundOn;

  useEffect(() => {
    const created = createBanks(kinds, soundChoices);
    const subscriptions: { remove: () => void }[] = [];
    created.forEach((bank, key) =>
      bank.voices.forEach((voice, v) => voice.slots.forEach((s, i) => subscriptions.push(rewindOnFinish(s.player, `${key}#${v}:${i}`)))),
    );
    banks.current = created;
    budget.current = freshBudget();
    return () => {
      banks.current = new Map();
      releaseBanks(created, subscriptions);
    };
  }, [kinds, soundChoices]);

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
      // 定義にない音の名前、または声を作らなかった種類（作りの誤り）。毎フレーム出ないよう 1 回だけ知らせる
      if (!warnedMissing.current.has(key)) console.warn(`[sound] no sound is defined for ${key}`);
      warnedMissing.current.add(key);
      return;
    }
    if (bank.voices.length === 0) return; // 「音なし」を選んだ種類・作れなかった再生器は、作るときに知らせている
    const now = Date.now();
    prune(budget.current, now); // 古い記録は、どの音が呼ばれても捨てる（長い遊びでもたまらない）
    if (bank.frequent) {
      if (!withinBudget(budget.current, key, now)) return; // 全体の上限（分け前を使い切った）
    }
    const voice = pickVoice(bank, now);
    if (voice === null) return; // 全部の声が、間隔の中
    voice.lastPlayed = now;
    budget.current.played.push({ at: now, key });
    // ファイルが 2 つ以上の音は、呼び出しごとに交互に（声が違っても「テ」「ケ」の順）。作れなかった再生器で、声の再生器が少ないときは、あるものだけで回す
    const slot = voice.slots[bank.file % voice.slots.length];
    bank.file = (bank.file + 1) % bank.fileCount;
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
