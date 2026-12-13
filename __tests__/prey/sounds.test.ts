/**
 * 用意した音の一覧（0.4.0 U10。`src/prey/sounds.ts`・`src/settings/soundIds.ts`。BR1.1〜BR1.5・BR2.2・BR5.4・BR6.2・TD3）。
 * 音のファイルの実際の長さは、`assets/sounds/` の WAV のヘッダから読む（`make-sounds.mjs` が作り直した結果を、試験が見る）。
 * jest では、WAV の `require` はどれも同じ数（1）になるので、一覧の中のファイル名は、`sounds.ts` の中身（require の道）から読んで、実在するファイルと突き合わせる。
 */
import { readFileSync } from 'fs';
import { join } from 'path';

import { PREY_KINDS } from '../../src/prey/kinds';
import { definePreyKind } from '../../src/prey/kinds/define';
import { defaultMainSound, SOUND_CATALOG, soundEntryOf } from '../../src/prey/sounds';
import type { PreyKind } from '../../src/prey/types';
import { isListedSoundId, isSoundChoice, NO_SOUND, SOUND_IDS } from '../../src/settings/soundIds';

const ROOT = join(__dirname, '../..');
const SOUNDS_DIR = join(ROOT, 'assets/sounds');

/**
 * 音のファイルの、音が入っている長さ（ミリ秒）：最後に 0 でない値がある所まで。後ろの無音は数えない
 * （どの音も、後ろに無音を足して、全体を 1.2 秒にそろえてある。0.4.0 の REDMI の実機。`make-sounds.mjs`）。16bit・モノラルの 22050 Hz を前提にする
 */
function wavMs(file: string): number {
  const bytes = readFileSync(join(SOUNDS_DIR, file));
  const sampleRate = bytes.readUInt32LE(24);
  const samples = bytes.readUInt32LE(40) / 2;
  let last = 0;
  for (let i = samples - 1; i >= 0; i -= 1) {
    if (bytes.readInt16LE(44 + i * 2) !== 0) {
      last = i + 1;
      break;
    }
  }
  return Math.floor((last * 1000) / sampleRate);
}

/** `sounds.ts` の中身から、一覧の 1 行ごとの id と、その音のファイル名（require の道の最後）を読む */
function filesPerEntry(): Record<string, string[]> {
  const text = readFileSync(join(ROOT, 'src/prey/sounds.ts'), 'utf8');
  const result: Record<string, string[]> = {};
  for (const line of text.split('\n')) {
    const id = /\bid: '([^']+)'/.exec(line)?.[1];
    if (id === undefined) continue;
    result[id] = [...line.matchAll(/require\('\.\.\/\.\.\/assets\/sounds\/([^']+\.wav)'\)/g)].map((m) => m[1]);
  }
  return result;
}

describe('U10 用意した音の一覧（BR1.1・BR1.2）', () => {
  it('BR1.2: 音は 8 つ。id と名前は、それぞれ一意で、音のファイルが 1 つ以上ある', () => {
    expect(SOUND_CATALOG).toHaveLength(8);
    expect(new Set(SOUND_CATALOG.map((e) => e.id)).size).toBe(8);
    expect(new Set(SOUND_CATALOG.map((e) => e.name)).size).toBe(8);
    for (const entry of SOUND_CATALOG) {
      expect(entry.name.length).toBeGreaterThan(0);
      expect(entry.sources.length).toBeGreaterThanOrEqual(1);
    }
  });

  it('BR1.1: 一度配った id の固定の表と合う（外す・名前を変える・並びを変えると、ここで気づく。S8 に出る順もこの並び）', () => {
    expect(SOUND_CATALOG.map((e) => e.id)).toEqual(['mouse-step', 'bird-hop', 'bird-flap', 'string', 'tail', 'teaser', 'ball-bounce', 'kedama']);
    expect(Object.fromEntries(SOUND_CATALOG.map((e) => [e.id, e.name]))).toEqual({
      'mouse-step': 'テケテケ',
      'bird-hop': 'チッ',
      'bird-flap': 'パタタッ',
      string: 'シュッ',
      tail: 'ポワン',
      teaser: 'ボヨーン',
      'ball-bounce': 'ぼよーん',
      kedama: 'ヒョコ',
    });
  });

  it('TD3: 設定の部品が読む id の並び（SOUND_IDS。音のファイルを持たない）と、一覧（SOUND_CATALOG）の id の並びは、同じ（食い違うと、保存した id が検査を通らない）', () => {
    expect([...SOUND_IDS]).toEqual(SOUND_CATALOG.map((e) => e.id));
  });

  it('BR4.4: 「捕まえた」の音（startle）と、「音なし」（none）は、一覧の行に入っていない', () => {
    expect(SOUND_CATALOG.some((e) => (e.id as string) === 'startle' || (e.id as string) === NO_SOUND)).toBe(false);
    expect(filesPerEntry()).not.toHaveProperty('startle');
    for (const files of Object.values(filesPerEntry())) expect(files).not.toContain('startle.wav');
    expect(isListedSoundId(NO_SOUND)).toBe(false);
    expect(isSoundChoice(NO_SOUND)).toBe(true);
  });

  it('BR1.1: durationMs は、音のファイル（長い方）の、音が入っている長さ（後ろの無音は数えない）と合う（10 ミリ秒まで）。ファイルは実在し、ファイルの数は sources と同じ', () => {
    const files = filesPerEntry();
    expect(Object.keys(files).sort()).toEqual(SOUND_CATALOG.map((e) => e.id).sort());
    for (const entry of SOUND_CATALOG) {
      const names = files[entry.id];
      expect({ id: entry.id, files: names.length }).toEqual({ id: entry.id, files: entry.sources.length });
      // 音が入っている長さと合う。0 の値で終わる数コマ（音が消える所）の分、一覧の値が 10 ミリ秒までは長くてよい
      const audible = Math.max(...names.map(wavMs));
      expect({ id: entry.id, ok: entry.durationMs >= audible && entry.durationMs - audible <= 10 }).toEqual({ id: entry.id, ok: true });
    }
  });

  it('BR1.2: ネズミの「テケテケ」は 2 つのファイル（テ・ケ）。ほかの音は 1 つ', () => {
    expect(filesPerEntry()['mouse-step']).toEqual(['mouse-te.wav', 'mouse-ke.wav']);
    for (const entry of SOUND_CATALOG.filter((e) => e.id !== 'mouse-step')) expect(entry.sources).toHaveLength(1);
  });

  it('BR6.2: ボールの音は 0.3 秒以下（床にはずむたびに毎回聞こえる長さ）。けだまの音は 0.5 秒以下（種類の間隔の下限 1000 ミリ秒より短い）', () => {
    const ball = soundEntryOf('ball-bounce');
    const kedama = soundEntryOf('kedama');
    expect(ball?.durationMs).toBeGreaterThan(0);
    expect(ball?.durationMs).toBeLessThanOrEqual(300);
    expect(kedama?.durationMs).toBeGreaterThan(0);
    expect(kedama?.durationMs).toBeLessThanOrEqual(500);
    expect(wavMs('ball-bounce.wav')).toBeLessThanOrEqual(300);
    expect(wavMs('kedama.wav')).toBeLessThanOrEqual(500);
  });
});

describe('U10 soundEntryOf・defaultMainSound・種類の初めの音（BR2.2）', () => {
  it('soundEntryOf：一覧の id は、その行。「音なし」・一覧にない id・文字列でない値・__proto__ は undefined', () => {
    for (const entry of SOUND_CATALOG) expect(soundEntryOf(entry.id)).toBe(entry);
    for (const bad of [NO_SOUND, 'no-such', '', 7, null, undefined, {}, '__proto__', 'constructor']) expect(soundEntryOf(bad)).toBeUndefined();
  });

  it('defaultMainSound：一覧の音のファイルと、渡した間隔の下限を持つ。一覧にない id は投げる（定義を作るとき分かる）', () => {
    const sound = defaultMainSound('teaser', 1000);
    expect(sound.sources).toBe(soundEntryOf('teaser')?.sources);
    expect(sound.minGapMs).toBe(1000);
    expect(() => defaultMainSound('no-such', 100)).toThrow(/no-such/);
    expect(() => defaultMainSound(NO_SOUND, 100)).toThrow();
  });

  it('BR2.2: 種類ごとの初めの音。ボールとけだまは新しい音、ほかは今までの音。主な音の定義は、その音のファイルを持つ', () => {
    const initial = Object.fromEntries(PREY_KINDS.map((k) => [k.id, k.defaultSoundId]));
    expect(initial).toEqual({
      mouse: 'mouse-step',
      bird: 'bird-hop',
      ball: 'ball-bounce',
      kedama: 'kedama',
      string: 'string',
      tail: 'tail',
      teaser: 'teaser',
    });
    for (const kind of PREY_KINDS) {
      expect(isListedSoundId(kind.defaultSoundId)).toBe(true);
      expect(kind.sounds[kind.mainCue].sources).toBe(soundEntryOf(kind.defaultSoundId)?.sources);
    }
  });

  it('BR2.1: 主な音の名前は、ネズミ step・小鳥 hop・ボール bounce・けだま／紐／しっぽ／猫じゃらし move。小鳥の flap は枠の外で、間隔の下限もそのまま', () => {
    const main = Object.fromEntries(PREY_KINDS.map((k) => [k.id, k.mainCue]));
    expect(main).toEqual({ mouse: 'step', bird: 'hop', ball: 'bounce', kedama: 'move', string: 'move', tail: 'move', teaser: 'move' });
    const bird = PREY_KINDS.find((k) => k.id === 'bird');
    expect(bird?.sounds.flap.minGapMs).toBe(150);
    expect(Object.keys(bird?.sounds ?? {}).sort()).toEqual(['flap', 'hop']);
  });

  it('BR2.1・BR2.2：種類の定義を作るとき、主な音の名前（mainCue）が sounds にない・初めの音（defaultSoundId）が一覧にないと、投げる（アプリを起こしたときに分かる）', () => {
    const ball = PREY_KINDS.find((k) => k.id === 'ball') as PreyKind<unknown>;
    const { motion: _motion, behavior: _behavior, render: _render, ...input } = ball; // 定義の入力（motion・behavior・render は、作るときに組み立てる）
    expect(() => definePreyKind({ ...input })).not.toThrow();
    expect(() => definePreyKind({ ...input, mainCue: 'no-such-cue' })).toThrow(/mainCue "no-such-cue"/);
    expect(() => definePreyKind({ ...input, mainCue: '__proto__' })).toThrow(/mainCue/);
    expect(() => definePreyKind({ ...input, defaultSoundId: 'no-such-sound' })).toThrow(/defaultSoundId "no-such-sound"/);
    expect(() => definePreyKind({ ...input, defaultSoundId: NO_SOUND })).toThrow(/defaultSoundId/); // 初めの音は、一覧の音（「音なし」ではない）
  });

  it('BR2.3：主な音の間隔の下限（種類の値）は、いまのまま。ネズミ 60・小鳥 hop 90・ボール 120・けだま／紐／しっぽ／猫じゃらし 1000', () => {
    const gaps = Object.fromEntries(PREY_KINDS.map((k) => [k.id, k.sounds[k.mainCue].minGapMs]));
    expect(gaps).toEqual({ mouse: 60, bird: 90, ball: 120, kedama: 1000, string: 1000, tail: 1000, teaser: 1000 });
  });
});
