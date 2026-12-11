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
 *
 * 0.4.0 の REDMI の実機（AudioTrack の上限）への直し：
 * - Android は、1 つのアプリが持てる AudioTrack が 40 本まで。7 種類全部の再生器（42 個）を同時に持つと超えて、遊びの画面が鳴らなくなった
 * - 順番を持つ遊びは、**今の種類と次の種類の分だけ**再生器を持つ（`staged`・`prepare`。5 つの声のまま。本人の決め）。獲物は 1 度に 1 種類で、
 *   前の種類が全部いなくなってから次の種類が出る。次の種類の分は、順番の位置が変わった（今の種類が始まった）ときに、先に用意する（切り替えの最初の音が落ちないように）。
 *   持っていない種類の合図が来たときは、その場で作る（最初の音は、読み込み分、遅れる）。同時に持つ数は、多くて 17 個（「捕まえた」1・ネズミ 10・小鳥 6）
 * - 作る・放すは、**少しずつ**（本人の指示。REDMI の実機：切り替えで、前の種類を放し次の種類を作るのを一度にして、FPS が 45 を割った。再生器 1 つを作るのは
 *   30〜40 ミリ秒、主スレッドを止める）。今の種類は、頼まれたその場で作る（最初の音を落とさない）。次の種類は、1 回に声 1 つ、かかった時間の 6 倍あけて作る。
 *   要らなくなった種類は、鳴らす道からはすぐ外し、再生器は 1 つずつ放す。持っている数が 30 を超えたら、作るより先に放す
 * - 使い終わった再生器は、Android も iOS も `release()` で放す（`remove()` は一覧から外すだけ。本人の指示）
 * - 音のファイルは、どれも後ろに無音を足して 1.2 秒にそろえてある（`scripts/make-sounds.mjs`。Android も iOS も同じファイル）。0.4.0 の REDMI の実機：
 *   AudioTrack のバッファ（ExoPlayer の PCM は 0.25〜0.75 秒）より短い音は、準備のときに全部書き終わり、`play()` の前に終わりの扱いになって、
 *   作ったばかりの再生器の最初の 1 回が音にならない（61 回中 45 回）。バッファの上限より長くすると、準備のときに書き終わらず、`play()` を待つ（build 34 の実機で確かめた。
 *   先に `seekTo(0)` をする案は効かなかった）。音が鳴り終わる前に同じ再生器へ次の呼び出しが来ると、頭に戻してから鳴らす道を通る（`replay`）
 * - Android は、鳴り終わりに触れない（鳴り終わりに頭へ戻すと、また鳴り出す）。次に鳴らすとき `replay` が頭に戻す
 */
import { createAudioPlayer, setAudioModeAsync, type AudioPlayer, type AudioSource } from 'expo-audio';
import { useCallback, useEffect, useMemo, useRef } from 'react';
import { Platform } from 'react-native';

import { PREY_KINDS } from '../prey/kinds';
import { soundEntryOf } from '../prey/sounds';
import type { PreyKind, PreySound } from '../prey/types';
import { NO_SOUND } from '../settings/soundIds';
import type { PlaySoundChoices } from '../settings/types';
import { PROBE_ON, probeCreated, probeCue, probeLine, probeNow, probePlay, probePrepared, probeReleased, probeStartHeartbeat } from './soundProbe';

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
      if (slot.seeking) {
        probeLine(`replay-skipped ${label} (seeking)`);
        return;
      }
      slot.seeking = true;
      const seekStartedAt = probeNow();
      player
        .seekTo(0)
        .catch(warnFailure(label))
        .then(() => {
          slot.seeking = false;
          probeLine(`seek-done ${label} took=${Date.now() - seekStartedAt}ms`);
          try {
            probePlay(player, label, 'seek', () => player.play());
          } catch (error) {
            console.warn(`[sound] play failed (${label})`, error);
          }
        });
      return;
    }
    probePlay(player, label, 'direct', () => player.play());
  } catch (error) {
    slot.seeking = false;
    console.warn(`[sound] play failed (${label})`, error);
  }
}

/**
 * iOS：鳴り終わったら頭に戻しておく。次に鳴らすとき、戻すのを待たずにすぐ鳴るように。（止める頼み `pause()` は出さない。鳴り終わった再生器は止まっている。B-18）
 *
 * Android：何もしない（聞き耳をつけない）。Android の再生器は、鳴り終わっても「鳴らす」状態を持ったままで、鳴り終わりに頭へ戻すと、また鳴り出して、
 * 鳴り終わるたびに繰り返す（0.4.0 の実機で、ボール 1 匹の「ぼよーん」が、はずみと関係なくたくさん鳴った）。これを止めるために、鳴り終わりに `pause()` を
 * 足した版（build 30 のあと）は、REDMI の遊びの画面で、どの音も鳴らなくなった（原因は、コードを読んだだけでは確かめていない）。
 * そこで Android は、鳴り終わりには触れず、次に鳴らすとき `replay` が、頭に戻して（`seekTo(0)`）から鳴らす。この「戻してから鳴らす」道は、
 * S8 の試し鳴らし（`useSoundPreview`）が通る道と同じで、REDMI で鳴ることを確かめてある。
 */
function rewindOnFinish(player: AudioPlayer, label: string): { remove: () => void } {
  if (Platform.OS === 'android') return { remove: () => undefined };
  return player.addListener('playbackStatusUpdate', (status) => {
    if (!status.didJustFinish) return;
    player.seekTo(0).catch((error) => console.warn(`[sound] rewind failed (${label})`, error));
  });
}

/** 再生器を作る。作れないときは知らせて、その音は鳴らさない（遊びは止めない）。 */
export function makePlayer(source: AudioSource, label: string): AudioPlayer | null {
  const startedAt = probeNow();
  try {
    // iOS：短い音を何度も鳴らすので、遊び画面の間は音の仕組みを開けたままにする（閉じる・開けるを、鳴らすたびにしない）
    const player = Platform.OS === 'ios' ? createAudioPlayer(source, { keepAudioSessionActive: true }) : createAudioPlayer(source);
    probeCreated(player, label, startedAt);
    return player;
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

/** これから作る声 1 つ分の仕事（どの Bank に足すか・どのファイルか・効く間隔の下限）。作る時間が長いので、少しずつ（1 回に 1 つ）こなせるように分けてある */
type VoiceJob = { bank: Bank; sources: AudioSource[]; minGapMs: number; label: string };
/** 作る前の 1 種類分：声が空の Bank の並びと、これから作る声の仕事（作る順に） */
type Planned = { banks: Map<string, Bank>; jobs: VoiceJob[] };

/**
 * 声が空の Bank と、声を `count` 個作る仕事の並びを用意する（まだ再生器は作らない）。frequent は、効く間隔の下限が 500 ミリ秒未満か（呼ぶ側が決めて渡す）。
 * 作れなかった声は、Bank に並べない（`runJob`）
 */
function planBank(sources: AudioSource[], minGapMs: number, count: number, frequent: boolean, key: string): { bank: Bank; jobs: VoiceJob[] } {
  const bank: Bank = { voices: [], cursor: 0, file: 0, fileCount: Math.max(1, sources.length), frequent };
  const jobs: VoiceJob[] = [];
  for (let v = 0; v < count; v += 1) jobs.push({ bank, sources, minGapMs, label: `${key}#${v}` });
  return { bank, jobs };
}

/** 音の名前ごとの仕事の並びを、声の番号の順に 1 つずつ交ぜる（どの音の名前も、先に 1 つ目の声ができる。残りは、そのあと） */
function interleave(perBank: VoiceJob[][]): VoiceJob[] {
  const jobs: VoiceJob[] = [];
  const most = perBank.reduce((n, list) => Math.max(n, list.length), 0);
  for (let i = 0; i < most; i += 1) perBank.forEach((list) => i < list.length && jobs.push(list[i]));
  return jobs;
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

/** 1 つの種類の、音の名前ごとの声の並びを作る（定義の音と、遊びを始める時の写しの選びから） */
function planKindBanks(kind: PreyKind<unknown>, soundChoices: PlaySoundChoices | undefined): Planned {
  const banks = new Map<string, Bank>();
  const perBank: VoiceJob[][] = [];
  const add = (key: string, planned: { bank: Bank; jobs: VoiceJob[] }) => {
    banks.set(key, planned.bank);
    perBank.push(planned.jobs);
  };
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
      add(key, planBank(main.sources, minGapMs, VOICES_PER_KIND, minGapMs < FREQUENT_GAP_LIMIT_MS, key));
    } else {
      add(key, planBank(sound.sources, sound.minGapMs, 1, sound.minGapMs < FREQUENT_GAP_LIMIT_MS, key)); // 選べない音は、1 つの声（今のまま）
    }
  }
  return { banks, jobs: interleave(perBank) };
}

/** 「捕まえた」の音の声の並び。上限で止めない。遊びの間、ずっと持つ */
function planStartleBanks(): Planned {
  const { bank, jobs } = planBank([STARTLE_SOUND], STARTLE_MIN_GAP_MS, 1, false, STARTLE_KEY);
  return { banks: new Map([[STARTLE_KEY, bank]]), jobs };
}

/**
 * 再生器を放す。`remove()` は、expo-audio の一覧から外すだけで、本物の再生器は、JS の物が回収されるまで残る。すぐ放すのは `release()`。
 * Android：1 つのアプリが持てる AudioTrack は 40 本までで、超えると「AudioTrack init failed」になって、遊びの画面が鳴らなくなった（0.4.0 の REDMI の実機）。
 * iOS も同じ作りにする（本人の指示：`remove()` だけではすぐに放されないため）。
 */
export function releasePlayer(player: AudioPlayer, label: string) {
  const startedAt = probeNow();
  try {
    player.remove();
  } catch (error) {
    console.warn(`[sound] could not remove player (${label})`, error);
  }
  try {
    player.release();
  } catch (error) {
    console.warn(`[sound] could not release player (${label})`, error);
  }
  probeReleased(label, startedAt);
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
 * 読み込んだ種類 1 つ分（声の並びと、鳴り終わりの聞き耳）。`pending` は、まだ作っていない声の仕事（少しずつ作る間だけ残る）。
 * 放すときは、まとめて放す
 */
type Loaded = { banks: Map<string, Bank>; subscriptions: { remove: () => void }[]; pending: VoiceJob[] };
/** 放す順番を待っている再生器 */
type Leaving = { player: AudioPlayer; label: string };

/** 遊びの画面が持つ、読み込んだ声の全部。`banks` は、鳴らすときに引く（読み込んだ種類の分を、全部まとめた物） */
type Store = {
  banks: Map<string, Bank>;
  loaded: Map<string, Loaded>;
  kinds: readonly PreyKind<unknown>[];
  soundChoices: PlaySoundChoices | undefined;
  /** 放す順番を待っている再生器 */
  leaving: Leaving[];
  /** 次の仕事を動かす約束（なければ null） */
  timer: ReturnType<typeof setTimeout> | null;
};

/**
 * 作る・放すを、少しずつに分ける（0.4.0 の REDMI の実機：切り替えで、前の種類を放し次の種類を作るのを一度にして、FPS が 45 を割った。
 * 再生器 1 つを作るのは 30〜40 ミリ秒、アプリの主スレッドを止める）。1 回に 1 つの仕事だけして、かかった時間の `BUILD_GAP_FACTOR` 倍（最低 `BUILD_GAP_MIN_MS`）
 * あけてから、次の仕事をする。止める時間は、全体の 1 割台に収まる。
 */
export const BUILD_GAP_MIN_MS = 100;
export const BUILD_GAP_FACTOR = 6;
/** 持っている再生器と放す順番待ちの合計がこれを超えたら、作るより先に放す（Android の AudioTrack の上限 40 本に近づけない） */
export const LIVE_PLAYERS_SOFT_MAX = 30;

function subscribeRewind(loaded: Loaded, voice: Voice, label: string) {
  voice.slots.forEach((s, i) => loaded.subscriptions.push(rewindOnFinish(s.player, `${label}:${i}`)));
}

/** 声の仕事を 1 つこなす（作れなければ、声は並べない） */
function runJob(loaded: Loaded, job: VoiceJob) {
  const voice = makeVoice(job.sources, job.minGapMs, job.label);
  if (voice === null) return;
  job.bank.voices.push(voice);
  subscribeRewind(loaded, voice, job.label);
}

/** この種類の、残っている声の仕事を、今、全部こなす */
function finishKind(loaded: Loaded) {
  while (loaded.pending.length > 0) runJob(loaded, loaded.pending.shift() as VoiceJob);
}

/** 読み込む。`paced` のとき、声は作らず、仕事として残す（`pump` が少しずつ作る）。そうでなければ今、全部作る */
function loadPlanned(store: Store, id: string, planned: Planned, paced: boolean) {
  planned.banks.forEach((bank, key) => store.banks.set(key, bank));
  const loaded: Loaded = { banks: planned.banks, subscriptions: [], pending: [...planned.jobs] };
  store.loaded.set(id, loaded);
  if (!paced) finishKind(loaded);
}

function loadKind(store: Store, kind: PreyKind<unknown>, paced = false) {
  const here = store.loaded.get(kind.id);
  if (here !== undefined) {
    if (!paced) finishKind(here);
    return;
  }
  loadPlanned(store, kind.id, planKindBanks(kind, store.soundChoices), paced);
}

/** 持っている再生器の数（作った声の分＋放す順番待ち） */
function livePlayers(store: Store): number {
  let count = store.leaving.length;
  store.loaded.forEach(({ banks }) => banks.forEach((bank) => bank.voices.forEach((voice) => (count += voice.slots.length))));
  return count;
}

/**
 * 種類を手放す。鳴らす道（`store.banks`）からは、すぐ外す。作りかけの仕事は捨てる。作った再生器は、`paced` なら放す順番待ちに回し（`pump` が少しずつ放す）、
 * そうでなければ今、全部放す
 */
function unloadKind(store: Store, id: string, paced = false) {
  const loaded = store.loaded.get(id);
  if (loaded === undefined) return;
  store.loaded.delete(id);
  loaded.pending.length = 0;
  loaded.banks.forEach((_, key) => store.banks.delete(key));
  loaded.subscriptions.forEach((s) => s.remove());
  loaded.banks.forEach((bank, key) =>
    bank.voices.forEach((voice) =>
      voice.slots.forEach(({ player }) => {
        if (paced) store.leaving.push({ player, label: key });
        else releasePlayer(player, key);
      }),
    ),
  );
}

/** 持っている声を、全部、今すぐ放す（遊びの画面を離れるとき）。放す順番待ちも、少しずつの約束も、ここで片づける */
function unloadAll(store: Store) {
  if (store.timer !== null) clearTimeout(store.timer);
  store.timer = null;
  Array.from(store.loaded.keys()).forEach((id) => unloadKind(store, id));
  store.banks.clear();
  store.leaving.splice(0).forEach(({ player, label }) => releasePlayer(player, label));
}

/** 次の仕事（作る・放す）を 1 つ動かす。動かしたら true */
function runOneStep(store: Store): boolean {
  const make = () => {
    for (const loaded of store.loaded.values()) {
      const job = loaded.pending.shift();
      if (job !== undefined) {
        runJob(loaded, job);
        return true;
      }
    }
    return false;
  };
  const leave = () => {
    const next = store.leaving.shift();
    if (next === undefined) return false;
    releasePlayer(next.player, next.label);
    return true;
  };
  return livePlayers(store) > LIVE_PLAYERS_SOFT_MAX ? leave() || make() : make() || leave();
}

/** 仕事が残っていれば、`delayMs` あとに 1 つ動かす約束をする（約束があるときは足さない）。動かしたあとは、かかった時間に合わせて、また約束する */
function schedule(store: Store, delayMs: number) {
  if (store.timer !== null) return;
  const hasWork = store.leaving.length > 0 || Array.from(store.loaded.values()).some(({ pending }) => pending.length > 0);
  if (!hasWork) return;
  store.timer = setTimeout(() => {
    store.timer = null;
    const startedAt = Date.now();
    if (!runOneStep(store)) return;
    const took = Date.now() - startedAt;
    if (PROBE_ON) probeLine(`paced step took=${took}ms left=${store.leaving.length}+${Array.from(store.loaded.values()).reduce((n, l) => n + l.pending.length, 0)}`);
    schedule(store, Math.max(BUILD_GAP_MIN_MS, took * BUILD_GAP_FACTOR));
  }, delayMs);
}

/**
 * 持っておく種類を、`ids` に合わせる（段階ごとの読み込み。本人の決め：今の種類の分だけ持ち、次の種類の分を先に用意する）。
 * `ids` の初めが今の種類、残りが次の種類。要らなくなった種類は、鳴らす道からすぐ外し、再生器は少しずつ放す。今の種類の足りない分は、今すぐ作る
 * （最初の音を落とさない。始めた直後の 1 回だけ。切り替えのときは、前の段の間に作り終えている）。次の種類は、少しずつ作る。`kinds` にない id は作らない。
 * 同じ頼みを何度出してもよい。答えは、新しく作り始めた種類の数と、手放した種類の数
 */
function applyPlan(store: Store, ids: readonly string[]): { made: number; dropped: number } {
  let dropped = 0;
  let made = 0;
  const wanted = new Set(ids);
  Array.from(store.loaded.keys()).forEach((id) => {
    if (id !== STARTLE_KEY && !wanted.has(id)) {
      unloadKind(store, id, true);
      dropped += 1;
    }
  });
  ids.forEach((id, i) => {
    const kind = store.kinds.find((k) => k.id === id);
    if (kind === undefined) return;
    if (!store.loaded.has(id)) made += 1;
    loadKind(store, kind, i > 0);
  });
  schedule(store, BUILD_GAP_MIN_MS);
  return { made, dropped };
}

/**
 * 順番の位置 `position` の種類と、その次の種類（最後のあとは初め）の id。この 2 つの分の再生器を持つ（今の種類の分と、次の種類の先の用意）。
 * 位置が範囲の外・段がないときは、初めの位置とみなす。段の種類が使えない（入れ物がない）ときは、世界が飛ばす（次に始まる種類が、ここと違うことがある。
 * そのときは、鳴らす時に足りない種類を作る＝最初の音が遅れる）
 */
export function kindsToPrepare(steps: readonly { kindId: string }[], position: number): string[] {
  if (steps.length === 0) return [];
  const here = Number.isInteger(position) && position >= 0 && position < steps.length ? position : 0;
  return Array.from(new Set([steps[here].kindId, steps[(here + 1) % steps.length].kindId]));
}

/**
 * @param kinds 声を作る種類（遊びの順番に入っている種類。省略すると、全種類）。遊びの間、同じ物を渡す
 * @param soundChoices 遊びを始める時の、種類ごとの音の選びの写し（省略すると、どの種類も初めの音）。遊びの間、同じ物を渡す
 * @param staged true のとき、`kinds` の全部を初めに作らず、`prepare` で頼まれた種類の分だけ持つ（遊びの順番を持つ遊び。0.4.0 の REDMI の実機：
 *   全部を同時に持つと、AudioTrack が 40 本の上限に達した）。false（省略）のときは、今までどおり、初めに全部作る
 */
export function useToySounds(soundOn: boolean, kinds: readonly PreyKind<unknown>[] = PREY_KINDS, soundChoices?: PlaySoundChoices, staged = false) {
  const banks = useRef<Map<string, Bank>>(new Map());
  const store = useRef<Store | null>(null);
  const wanted = useRef<readonly string[] | null>(null);
  const budget = useRef<Budget>(freshBudget());
  const warnedMissing = useRef(new Set<string>());
  const soundOnRef = useRef(soundOn);
  soundOnRef.current = soundOn;

  useEffect(() => {
    const created: Store = { banks: new Map(), loaded: new Map(), kinds, soundChoices, leaving: [], timer: null };
    if (!staged) kinds.forEach((kind) => loadKind(created, kind));
    else if (wanted.current !== null) applyPlan(created, wanted.current); // 先に `prepare` が呼ばれていたとき
    loadPlanned(created, STARTLE_KEY, planStartleBanks(), false);
    store.current = created;
    banks.current = created.banks;
    budget.current = freshBudget();
    const stopHeartbeat = probeStartHeartbeat();
    return () => {
      stopHeartbeat();
      store.current = null;
      banks.current = new Map();
      unloadAll(created);
    };
  }, [kinds, soundChoices, staged]);

  useEffect(() => {
    if (!soundOn) return;
    // 消音スイッチがオンでも鳴らし、ほかのアプリの音は止めない
    setAudioModeAsync({ playsInSilentMode: true, interruptionMode: 'mixWithOthers' }).catch((error) =>
      console.warn('[sound] could not set audio mode', error),
    );
  }, [soundOn]);

  /** 持っておく種類を決める（`staged` のとき）。順番の位置が変わるたびに呼ぶ。同じ頼みを何度出してもよい */
  const prepare = useCallback((kindIds: readonly string[]) => {
    wanted.current = kindIds;
    const current = store.current;
    if (current !== null && staged) {
      const startedAt = probeNow();
      const { made, dropped } = applyPlan(current, wanted.current);
      probePrepared(kindIds, startedAt, made, dropped);
    }
  }, [staged]);

  const playKey = useCallback((key: string) => {
    if (!soundOnRef.current) return;
    let bank = banks.current.get(key);
    // まだ持っていない種類の合図が来た（次の種類の知らせより先に出た・用意が違う種類だった）か、少しずつ作っている途中でまだ声がない音の名前の合図が来た。
    // ここで作る（最初の音は、読み込み分、遅れる）
    if ((!bank || bank.voices.length === 0) && staged && store.current !== null) {
      const kindId = key.slice(0, key.indexOf(':'));
      const kind = store.current.kinds.find((k) => k.id === kindId);
      if (kind !== undefined && (!bank || (store.current.loaded.get(kindId)?.pending.length ?? 0) > 0)) {
        const startedAt = probeNow();
        loadKind(store.current, kind);
        bank = banks.current.get(key);
        probeCue(key, `on-demand-load took=${Date.now() - startedAt}ms`);
      }
    }
    if (!bank) {
      if (PROBE_ON) probeCue(key, 'dropped=no-bank');
      // 定義にない音の名前、または声を作らなかった種類（作りの誤り）。毎フレーム出ないよう 1 回だけ知らせる
      if (!warnedMissing.current.has(key)) console.warn(`[sound] no sound is defined for ${key}`);
      warnedMissing.current.add(key);
      return;
    }
    if (bank.voices.length === 0) {
      if (PROBE_ON) probeCue(key, 'dropped=no-voices');
      return;
    } // 「音なし」を選んだ種類・作れなかった再生器は、作るときに知らせている
    const now = Date.now();
    prune(budget.current, now); // 古い記録は、どの音が呼ばれても捨てる（長い遊びでもたまらない）
    if (bank.frequent) {
      if (!withinBudget(budget.current, key, now)) {
        if (PROBE_ON) probeCue(key, `dropped=budget played=${budget.current.played.length}`);
        return; // 全体の上限（分け前を使い切った）
      }
    }
    const voice = pickVoice(bank, now);
    if (voice === null) {
      if (PROBE_ON) probeCue(key, `dropped=all-voices-in-gap gaps=${bank.voices.map((v) => Math.round(elapsedSince(now, v.lastPlayed))).join('/')} minGap=${bank.voices[0].minGapMs}`);
      return; // 全部の声が、間隔の中
    }
    if (PROBE_ON) probeCue(key, `voice=${bank.voices.indexOf(voice)}/${bank.voices.length} file=${bank.file} gapSinceVoiceLast=${Math.round(elapsedSince(now, voice.lastPlayed))}ms`);
    voice.lastPlayed = now;
    budget.current.played.push({ at: now, key });
    // ファイルが 2 つ以上の音は、呼び出しごとに交互に（声が違っても「テ」「ケ」の順）。作れなかった再生器で、声の再生器が少ないときは、あるものだけで回す
    const slot = voice.slots[bank.file % voice.slots.length];
    bank.file = (bank.file + 1) % bank.fileCount;
    replay(slot, key);
  }, [staged]);

  return useMemo(
    () => ({
      /** 種類の定義の sounds にある名前の音を鳴らす（ない名前は鳴らさない） */
      play: (kind: string, cue: string) => playKey(bankKey(kind, cue)),
      /** 「捕まえた」の音 */
      playStartle: () => playKey(STARTLE_KEY),
      /** 持っておく種類を決める（`staged` のときだけ働く）。今の種類と次の種類の id を渡す */
      prepare,
    }),
    [playKey, prepare],
  );
}
