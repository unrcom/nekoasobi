/**
 * 遊び画面の短い音（`src/ui/useToySounds.ts`。FR2.6・FR4.4。0.4.0 U10：獲物の音の入れ替え。BR2.3・BR4.1〜BR4.5・NFR1.1・TD10・FD-Q8・FD-Q11）。
 * 偽の再生器と偽の時計で、「作られた再生器の数・どのファイルか・呼び出しの数」を見る。本物の再生器・実機の聞こえ方は、自動テストでは見えない。
 *
 * jest では、WAV の `require` はどれも同じ数（1）になり、どのファイルで再生器が作られたか区別できない。そこで、用意した音の一覧（`src/prey/sounds.ts`）の
 * 音のファイルだけを、`<音の id>#<番号>` の文字に置きかえる（種類の定義も、同じ置きかえた一覧から引く。小鳥の flap と「捕まえた」は、置きかえない）。
 * 0.3.1 の B-18 の試験（`stories/us1-tanaka.test.tsx`）は、ここを置きかえない本物のままで見る。
 */
import { act, renderHook } from '@testing-library/react-native';
import { createAudioPlayer } from 'expo-audio';

import { PREY_KINDS } from '../../src/prey/kinds';
import type { PreyKind } from '../../src/prey/types';
import { NO_SOUND } from '../../src/settings/soundIds';
import type { PlaySoundChoices } from '../../src/settings/types';
import {
  BUILD_GAP_FACTOR,
  BUILD_GAP_MIN_MS,
  FREQUENT_GAP_LIMIT_MS,
  kindsOfPlay,
  kindsToPrepare,
  LIVE_PLAYERS_SOFT_MAX,
  SOUND_BUDGET_PER_SEC,
  SOUND_WINDOW_MS,
  useToySounds,
  VOICES_PER_KIND,
} from '../../src/ui/useToySounds';

jest.mock('../../src/prey/sounds', () => {
  const actual = jest.requireActual('../../src/prey/sounds');
  const catalog = (actual.SOUND_CATALOG as { id: string; sources: unknown[] }[]).map((entry) => ({
    ...entry,
    sources: entry.sources.map((_, i) => `${entry.id}#${i}`),
  }));
  const soundEntryOf = (id: unknown) => (typeof id === 'string' ? catalog.find((entry) => entry.id === id) : undefined);
  return {
    ...actual,
    SOUND_CATALOG: catalog,
    soundEntryOf,
    defaultMainSound: (soundId: string, minGapMs: number) => {
      const entry = soundEntryOf(soundId);
      if (!entry) throw new Error(`no sound ${soundId}`);
      return { sources: entry.sources, minGapMs };
    },
  };
});

type FakePlayer = { play: jest.Mock; pause: jest.Mock; seekTo: jest.Mock; remove: jest.Mock; release: jest.Mock; addListener: jest.Mock; currentTime: number };
type Made = { source: unknown; player: FakePlayer };

const T0 = 1_700_000_000_000;
const mock = createAudioPlayer as jest.Mock;
/** 偽の再生器（`__tests__/setup.ts` の expo-audio の置きかえと同じ形）。作る関数を一時的に替えた試験のあと、これに戻す */
const makeFake = () => ({
  play: jest.fn(),
  pause: jest.fn(),
  seekTo: jest.fn(() => Promise.resolve()),
  remove: jest.fn(),
  release: jest.fn(),
  addListener: jest.fn(() => ({ remove: jest.fn() })),
  currentTime: 0,
  volume: 1,
});
/** 作られた再生器を、作った順に（どのファイルで作られたかと一緒に）返す */
const made = (): Made[] =>
  mock.mock.results.flatMap((r, i) => (r.type === 'return' ? [{ source: mock.mock.calls[i][0], player: r.value as FakePlayer }] : [])); // 作れなかった（投げた）ものは入れない
const madeFrom = (prefix: string): Made[] => made().filter((m) => typeof m.source === 'string' && m.source.startsWith(prefix));
const playsOf = (items: Made[]): number => items.reduce((n, m) => n + m.player.play.mock.calls.length, 0);
const totalPlays = (): number => playsOf(made());
const kind = (id: string): PreyKind<unknown> => PREY_KINDS.find((k) => k.id === id) as PreyKind<unknown>;
const choices = (entries: Record<string, string>): PlaySoundChoices => new Map(Object.entries(entries));

let nowSpy: jest.SpyInstance;
const at = (t: number) => nowSpy.mockReturnValue(t);

beforeEach(() => {
  mock.mockClear();
  mock.mockImplementation(makeFake);
  nowSpy = jest.spyOn(Date, 'now').mockReturnValue(T0);
});
afterEach(() => jest.restoreAllMocks());

/** 全種類の声を作る（引数なしの形） */
const all = () => renderHook(() => useToySounds(true));
/** 決めた種類・選びで声を作る。渡す物は、遊びの間と同じく、作り直さない */
async function withKinds(ids: string[], picked?: PlaySoundChoices, soundOn = true) {
  const kinds = ids.map(kind);
  return renderHook(() => useToySounds(soundOn, kinds, picked));
}

describe('useToySounds：今までの振る舞い（FR2.6・FR4.4）', () => {
  it('plays each object rustle on its own player, so two objects do not cut each other off', async () => {
    const { result } = await all();
    result.current.play('string', 'move');
    result.current.play('tail', 'move');
    expect(madeFrom('string#').filter((m) => m.player.play.mock.calls.length > 0)).toHaveLength(1);
    expect(madeFrom('tail#').filter((m) => m.player.play.mock.calls.length > 0)).toHaveLength(1);
    expect(totalPlays()).toBe(2);
  });

  it('stays silent when sound is off', async () => {
    const { result } = await renderHook(() => useToySounds(false));
    result.current.play('tail', 'move');
    result.current.playStartle();
    expect(totalPlays()).toBe(0);
  });

  it('plays the catch sound', async () => {
    const { result } = await all();
    result.current.playStartle();
    expect(totalPlays()).toBe(1);
  });

  it('warns once and plays nothing for a sound that no kind defines', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { result } = await all();
    result.current.play('mouse', 'no-such-sound');
    result.current.play('mouse', 'no-such-sound');
    expect(warn).toHaveBeenCalledTimes(1);
    expect(totalPlays()).toBe(0);
  });

  it('keeps playing the other sounds when one player cannot be created', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    mock.mockImplementationOnce(() => {
      throw new Error('no audio device');
    });
    const { result } = await all();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('could not create player'), expect.any(Error));
    result.current.play('tail', 'move');
    expect(totalPlays()).toBe(1);
  });

  it('releases the players when the play screen goes away', async () => {
    const { unmount } = await all();
    const created = made();
    expect(created.length).toBeGreaterThan(0);
    await unmount();
    created.forEach((m) => expect(m.player.remove).toHaveBeenCalled());
  });
});

describe('再生器を放す（0.4.0 の REDMI の実機：AudioTrack が 40 本の上限に達して、遊びの画面が鳴らなくなった）', () => {
  const withPlatform = async (os: 'ios' | 'android', run: () => Promise<void>) => {
    const { Platform } = jest.requireActual('react-native');
    const before = Platform.OS;
    Platform.OS = os;
    try {
      await run();
    } finally {
      Platform.OS = before;
    }
  };

  it('Android：遊びの画面を離れたら、全部の再生器を `remove()` と `release()` で放す（`remove()` だけでは ExoPlayer が残る）', async () => {
    await withPlatform('android', async () => {
      const { unmount } = await withKinds(['ball', 'mouse']);
      const created = made();
      expect(created.length).toBeGreaterThan(0);
      created.forEach((m) => expect(m.player.release).not.toHaveBeenCalled());
      await unmount();
      created.forEach((m) => {
        expect(m.player.remove).toHaveBeenCalledTimes(1);
        expect(m.player.release).toHaveBeenCalledTimes(1);
      });
    });
  });

  it('Android：`release()` が投げても、残りの再生器は放し続ける', async () => {
    await withPlatform('android', async () => {
      const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
      const { unmount } = await withKinds(['ball']);
      const created = made();
      created[0].player.release.mockImplementation(() => {
        throw new Error('gone');
      });
      await unmount();
      created.forEach((m) => expect(m.player.release).toHaveBeenCalledTimes(1));
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('could not release player'), expect.any(Error));
    });
  });

  it('iOS も同じ：`remove()` と `release()` で放す（本人の指示。`remove()` だけではすぐに放されない）', async () => {
    await withPlatform('ios', async () => {
      const { unmount } = await withKinds(['ball', 'mouse']);
      const created = made();
      await unmount();
      created.forEach((m) => {
        expect(m.player.remove).toHaveBeenCalledTimes(1);
        expect(m.player.release).toHaveBeenCalledTimes(1);
      });
    });
  });
});

describe('U10 声（再生器）の数と、作る種類（BR2.3 の 1・5。FD-Q11）', () => {
  it('BR2.3: 主な音の声は 1 種類につき 5 個。ファイルが 2 つの音（ネズミの「テケテケ」）は、声ごとに 2 つで 5 × 2 = 10 個', async () => {
    expect(VOICES_PER_KIND).toBe(5);
    await withKinds(['mouse']);
    expect(madeFrom('mouse-step#0')).toHaveLength(5);
    expect(madeFrom('mouse-step#1')).toHaveLength(5);
  });

  it('BR2.3：ファイルが 1 つの音（ボールの「ぼよーん」）は、声ごとに 1 つで 5 個', async () => {
    await withKinds(['ball']);
    expect(madeFrom('ball-bounce#')).toHaveLength(5);
  });

  it('BR2.3・BR2.4: 小鳥は、主な音（hop）が 5 個、選べない羽ばたき（flap）が 1 個（今のまま）。それと「捕まえた」の 1 個', async () => {
    await withKinds(['bird']);
    expect(madeFrom('bird-hop#')).toHaveLength(5);
    expect(made()).toHaveLength(5 + 1 + 1);
  });

  it('BR2.3 の 5：遊びの順番に入っている種類（kinds）の分だけ作る。入っていない種類の再生器は作らない', async () => {
    await withKinds(['ball']);
    expect(made()).toHaveLength(5 + 1); // ボールの 5 つの声と、「捕まえた」
    for (const other of ['mouse-step', 'bird-hop', 'string', 'tail', 'teaser', 'kedama']) expect(madeFrom(`${other}#`)).toHaveLength(0);
  });

  it('BR2.3：kinds を省くと、全 7 種類の声を作る（ネズミ 10・小鳥 5＋1・ボール 5・けだま 5・紐 5・しっぽ 5・猫じゃらし 5・「捕まえた」 1）', async () => {
    await all();
    expect(made()).toHaveLength(10 + 6 + 5 + 5 + 5 + 5 + 5 + 1);
  });

  it('BR2.3 の 5：声を作らなかった種類の合図は鳴らさない。作りの誤りとして、1 回だけ知らせる', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { result } = await withKinds(['ball']);
    result.current.play('mouse', 'step');
    result.current.play('mouse', 'step');
    expect(totalPlays()).toBe(0);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('mouse:step'));
  });

  it('kindsOfPlay：種類の id の並びから、定義の一覧の順（PREY_KINDS の順）に、重なりなく作る。一覧にない id は入れない', () => {
    expect(kindsOfPlay(['kedama', 'mouse', 'mouse', 'no-such']).map((k) => k.id)).toEqual(PREY_KINDS.map((k) => k.id).filter((id) => id === 'mouse' || id === 'kedama'));
    expect(kindsOfPlay([])).toEqual([]);
    expect(kindsOfPlay(PREY_KINDS.map((k) => k.id))).toHaveLength(PREY_KINDS.length);
  });
});

describe('U10 選んだ音のファイル（BR2.1・BR2.2・BR4.3）', () => {
  it('BR2.1: 選びがない種類は、その種類の初めの音のファイルで作る（ボール＝新しい「ぼよーん」・けだま＝新しい音。借りない）', async () => {
    await withKinds(['ball', 'kedama']);
    expect(madeFrom('ball-bounce#')).toHaveLength(5);
    expect(madeFrom('kedama#')).toHaveLength(5);
    expect(madeFrom('bird-hop#')).toHaveLength(0);
    expect(madeFrom('teaser#')).toHaveLength(0);
  });

  it('BR2.1: 選んだ音のファイルで作る。初めの音のファイルは作らない。ファイルが 1 つの音を選ぶと、ネズミも 5 個になる', async () => {
    await withKinds(['ball', 'mouse'], choices({ ball: 'teaser', mouse: 'tail' }));
    expect(madeFrom('teaser#')).toHaveLength(5);
    expect(madeFrom('ball-bounce#')).toHaveLength(0);
    expect(madeFrom('tail#')).toHaveLength(5);
    expect(madeFrom('mouse-step#')).toHaveLength(0);
  });

  it('BR1.3：どの種類でも、どの音も選べる。「テケテケ」（ファイル 2 つ）をボールに選ぶと、声ごとに 2 つになる', async () => {
    await withKinds(['ball'], choices({ ball: 'mouse-step' }));
    expect(madeFrom('mouse-step#0')).toHaveLength(5);
    expect(madeFrom('mouse-step#1')).toHaveLength(5);
  });

  it('BR4.3: 一覧にない id が来たら、その種類の初めの音を使う（鳴らす側は止まらない）。選びが写しにない種類も、初めの音', async () => {
    const { result } = await withKinds(['ball', 'tail'], choices({ ball: 'no-such-sound' }));
    expect(madeFrom('ball-bounce#')).toHaveLength(5);
    expect(madeFrom('tail#')).toHaveLength(5);
    result.current.play('ball', 'bounce');
    expect(totalPlays()).toBe(1);
  });

  it('BR4.3：一覧にない id のとき、間隔の下限も、その種類の初めの音の長さで決まる（ボールなら 280：279 ミリ秒では鳴らず、280 で鳴る）', async () => {
    const { result } = await withKinds(['ball'], choices({ ball: 'no-such-sound' }));
    for (let i = 0; i < 5; i += 1) result.current.play('ball', 'bounce');
    at(T0 + 279);
    result.current.play('ball', 'bounce');
    expect(totalPlays()).toBe(5);
    at(T0 + 280);
    result.current.play('ball', 'bounce');
    expect(totalPlays()).toBe(6);
  });

  it('BR2.4：選べるのは主な音だけ。小鳥の hop を別の音にしても、flap と「捕まえた」は今のまま鳴る', async () => {
    const { result } = await withKinds(['bird'], choices({ bird: 'teaser' }));
    expect(madeFrom('teaser#')).toHaveLength(5);
    expect(madeFrom('bird-hop#')).toHaveLength(0);
    result.current.play('bird', 'flap');
    result.current.playStartle();
    expect(totalPlays()).toBe(2);
  });

  it('BR2.1：選んだ音で、ネズミの「テ」「ケ」は呼び出しごとに交互に鳴る（声が違っても「テ」「ケ」「テ」「ケ」の順。声ごとに数えると「テ」ばかり続く）', async () => {
    const { result } = await withKinds(['mouse']);
    for (let i = 0; i < 4; i += 1) {
      at(T0 + i * 200);
      result.current.play('mouse', 'step');
    }
    const order = madeFrom('mouse-step#')
      .flatMap((m) => m.player.play.mock.invocationCallOrder.map((n) => ({ n, source: m.source })))
      .sort((a, b) => a.n - b.n)
      .map((x) => x.source);
    expect(order).toEqual(['mouse-step#0', 'mouse-step#1', 'mouse-step#0', 'mouse-step#1']);
  });
});

describe('U10 「音なし」と全体の音のオン・オフ（BR1.4・BR4.2）', () => {
  it('BR1.4：「音なし」を選んだ種類は、主な音の再生器を作らず、鳴らさず、知らせも出さない。ほかの種類は鳴る', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { result } = await withKinds(['ball', 'tail'], choices({ ball: NO_SOUND }));
    expect(madeFrom('ball-bounce#')).toHaveLength(0);
    result.current.play('ball', 'bounce');
    expect(totalPlays()).toBe(0);
    result.current.play('tail', 'move');
    expect(totalPlays()).toBe(1);
    expect(warn).not.toHaveBeenCalled();
  });

  it('BR1.4：小鳥の hop を「音なし」にしても、flap は鳴る（主な音だけが消える）', async () => {
    const { result } = await withKinds(['bird'], choices({ bird: NO_SOUND }));
    result.current.play('bird', 'hop');
    expect(totalPlays()).toBe(0);
    result.current.play('bird', 'flap');
    expect(totalPlays()).toBe(1);
  });

  it('BR4.2：全体の音がオフなら、選びがあっても何も鳴らさない（「捕まえた」も）。全体がオンのときだけ、選びが意味を持つ', async () => {
    const { result } = await withKinds(['ball', 'mouse'], choices({ ball: 'teaser' }), false);
    result.current.play('ball', 'bounce');
    result.current.play('mouse', 'step');
    result.current.playStartle();
    expect(totalPlays()).toBe(0);
  });
});

describe('U10 声ごとの間隔の下限（BR2.3 の 2・3。FD-Q8・FD-Q11）', () => {
  it('BR2.3：5 つの呼び出しが近い時刻に来ると、5 つの別の声で鳴り、6 つ目は鳴らない（全部の声が間隔の中）', async () => {
    const { result } = await withKinds(['ball']);
    for (let i = 0; i < 5; i += 1) {
      at(T0 + i);
      result.current.play('ball', 'bounce');
    }
    expect(madeFrom('ball-bounce#').filter((m) => m.player.play.mock.calls.length === 1)).toHaveLength(5);
    at(T0 + 20);
    result.current.play('ball', 'bounce');
    expect(totalPlays()).toBe(5);
  });

  it('BR2.3：同じ時刻の呼び出しでも、声が違えば鳴る（猫じゃらし 2 つ）。ただし、5 つを超えない', async () => {
    const { result } = await withKinds(['teaser']);
    for (let i = 0; i < 7; i += 1) result.current.play('teaser', 'move');
    expect(totalPlays()).toBe(5);
  });

  it('BR2.3：声ごとの間隔の下限は max（種類の値、音の長さ）。ボールの初めの音（長さ 280）は、種類の値 120 より長いので 280：279 ミリ秒では鳴らず、280 で鳴る', async () => {
    const { result } = await withKinds(['ball']);
    for (let i = 0; i < 5; i += 1) result.current.play('ball', 'bounce'); // T0 に 5 つの声がそろって鳴る
    at(T0 + 279);
    result.current.play('ball', 'bounce');
    expect(totalPlays()).toBe(5);
    at(T0 + 280);
    result.current.play('ball', 'bounce');
    expect(totalPlays()).toBe(6);
  });

  it('BR2.3：長い音を選ぶと、間隔の下限が上がる。ボールに「ボヨーン」（549）を選ぶと、300 ミリ秒では鳴らず、549 で鳴る', async () => {
    const { result } = await withKinds(['ball'], choices({ ball: 'teaser' }));
    for (let i = 0; i < 5; i += 1) result.current.play('ball', 'bounce');
    at(T0 + 300);
    result.current.play('ball', 'bounce');
    expect(totalPlays()).toBe(5);
    at(T0 + 548);
    result.current.play('ball', 'bounce');
    expect(totalPlays()).toBe(5);
    at(T0 + 549);
    result.current.play('ball', 'bounce');
    expect(totalPlays()).toBe(6);
  });

  it('BR2.3：短い音を選んでも、種類の値より短くならない。ネズミに「チッ」（40）を選んでも 60、猫じゃらしに「チッ」を選んでも 1000', async () => {
    const mouse = await withKinds(['mouse'], choices({ mouse: 'bird-hop' }));
    for (let i = 0; i < 5; i += 1) mouse.result.current.play('mouse', 'step');
    at(T0 + 59);
    mouse.result.current.play('mouse', 'step');
    expect(totalPlays()).toBe(5);
    at(T0 + 60);
    mouse.result.current.play('mouse', 'step');
    expect(totalPlays()).toBe(6);

    mock.mockClear();
    at(T0);
    const teaser = await withKinds(['teaser'], choices({ teaser: 'bird-hop' }));
    for (let i = 0; i < 5; i += 1) teaser.result.current.play('teaser', 'move');
    at(T0 + 999);
    teaser.result.current.play('teaser', 'move');
    expect(totalPlays()).toBe(5);
    at(T0 + 1000);
    teaser.result.current.play('teaser', 'move');
    expect(totalPlays()).toBe(6);
  });

  it('BR2.3：間隔が過ぎた声が、順に選ばれる（5 回ずつ、全部の声が同じ回数使われる）', async () => {
    const { result } = await withKinds(['string']);
    for (let i = 0; i < 15; i += 1) {
      at(T0 + i * 1000); // 1 回ごとに、全部の声の間隔（1000）が過ぎている
      result.current.play('string', 'move');
    }
    const counts = madeFrom('string#').map((m) => m.player.play.mock.calls.length);
    expect(counts).toEqual([3, 3, 3, 3, 3]);
  });

  it('BR2.4：小鳥の flap と「捕まえた」は、今まで通り 1 つの声。同じ時刻の 2 回目は鳴らない（間隔 150・120 ミリ秒）', async () => {
    const { result } = await withKinds(['bird']);
    result.current.play('bird', 'flap');
    result.current.play('bird', 'flap');
    result.current.playStartle();
    result.current.playStartle();
    expect(totalPlays()).toBe(2);
    at(T0 + 150);
    result.current.play('bird', 'flap');
    result.current.playStartle();
    expect(totalPlays()).toBe(4);
  });

  it('BR2.3：時計が戻っても（端末の時刻の変更）、全部の声が詰まらない。戻った時刻から、また鳴る', async () => {
    const { result } = await withKinds(['ball']);
    for (let i = 0; i < 5; i += 1) result.current.play('ball', 'bounce');
    at(T0 - 3_600_000);
    result.current.play('ball', 'bounce');
    expect(totalPlays()).toBe(6);
  });
});

describe('U10 間隔の短い音の境目と、全体の上限（BR2.3 の 4。FD-Q8）', () => {
  /** 種類 `base`（ボール）の定義の、主な音の間隔の下限だけを替えた試しの種類（初めの音は「チッ」＝ 40 ミリ秒なので、効く間隔は gap のまま） */
  const edgeKind = (id: string, gap: number): PreyKind<unknown> => ({
    ...kind('ball'),
    id,
    sounds: { bounce: { ...kind('ball').sounds.bounce, minGapMs: gap } },
    defaultSoundId: 'bird-hop',
  });

  /** 全体の上限に届かせる：ネズミが 16 回（5 つの声が、60 ミリ秒ごとに 5・5・5・1 回）。続けて、小鳥の跳ね・ボールのはずみの「鳴らしたい」を 1 回ずつ数に入れる */
  function saturate(result: { current: { play: (kind: string, cue: string) => void } }) {
    for (let i = 0; i < 4; i += 1) {
      at(T0 + i * 60);
      for (let n = 0; n < 5; n += 1) result.current.play('mouse', 'step');
    }
    at(T0 + 200);
    result.current.play('bird', 'hop');
    result.current.play('ball', 'bounce');
  }

  it('定数は今のまま：1 秒に 16 回・数える窓 1000 ミリ秒・間隔の短い音は 500 ミリ秒未満', () => {
    expect([SOUND_BUDGET_PER_SEC, SOUND_WINDOW_MS, FREQUENT_GAP_LIMIT_MS]).toEqual([16, 1000, 500]);
  });

  it('BR2.3 の 4：声ごとの効く間隔が 499 ミリ秒なら「間隔の短い音」（全体の上限に数える）、500 ミリ秒なら数えない。上限に届いたとき、499 は分け前（4 回）で止まり、500 は 5 つの声が全部鳴る', async () => {
    const kinds = [kind('mouse'), kind('bird'), kind('ball'), edgeKind('edge499', 499), edgeKind('edge500', 500)];
    const { result } = await renderHook(() => useToySounds(true, kinds));
    saturate(result);
    const before = totalPlays();
    at(T0 + 210);
    // 「鳴らしたい」音の数は、ネズミ・小鳥の跳ね・ボール・edge499 の 4 つ → 分け前は 16 ÷ 4 = 4 回
    for (let i = 0; i < 5; i += 1) result.current.play('edge499', 'bounce');
    expect(totalPlays() - before).toBe(4);
    const mid = totalPlays();
    for (let i = 0; i < 5; i += 1) result.current.play('edge500', 'bounce'); // 数えない音：上限では止めない
    expect(totalPlays() - mid).toBe(5);
  });

  it('BR2.3 の 4：全体の上限は、声が空いていても超えない。ネズミ 1 種類を毎コマ呼んでも、どの 1 秒も 16 回まで', async () => {
    const { result } = await withKinds(['mouse']);
    const times: number[] = [];
    for (let t = 0; t < 5_000; t += 8) {
      at(T0 + t);
      const before = totalPlays();
      result.current.play('mouse', 'step');
      if (totalPlays() > before) times.push(t);
    }
    expect(times.length).toBeGreaterThan(0);
    let max = 0;
    let lo = 0;
    for (let hi = 0; hi < times.length; hi += 1) {
      while (times[hi] - times[lo] >= SOUND_WINDOW_MS) lo += 1;
      max = Math.max(max, hi - lo + 1);
    }
    expect(max).toBeLessThanOrEqual(SOUND_BUDGET_PER_SEC);
    expect(max).toBeGreaterThan(5); // 声は 5 つだが、間隔（60 ミリ秒）が過ぎれば、同じ声がまた鳴る（上限の 16 に近づく）
  });
});

describe('U10 再生器の作り直し・作れないとき（BR4.1・BR4.3）', () => {
  it('BR4.1：同じ kinds・同じ選びを渡す間は、描き直しても再生器を作り直さない。渡す物が変わったら、前の再生器を外して作り直す', async () => {
    const kinds = ['ball'].map(kind);
    const first = choices({ ball: 'teaser' });
    const { rerender } = await renderHook((props: { picked: PlaySoundChoices }) => useToySounds(true, kinds, props.picked), { initialProps: { picked: first } });
    const created = made().length;
    expect(created).toBe(5 + 1);
    await rerender({ picked: first });
    expect(made()).toHaveLength(created);
    const old = made();
    await rerender({ picked: choices({ ball: 'tail' }) });
    expect(made().length).toBeGreaterThan(created);
    old.forEach((m) => expect(m.player.remove).toHaveBeenCalled());
    expect(madeFrom('tail#')).toHaveLength(5);
  });

  it('BR4.3：すべての再生器が作れなくても、遊びは止まらない（投げない）。作れなかったことは、作るときに知らせている', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    mock.mockImplementation(() => {
      throw new Error('no audio device');
    });
    const { result } = await withKinds(['ball', 'mouse']);
    expect(() => {
      result.current.play('ball', 'bounce');
      result.current.play('mouse', 'step');
      result.current.playStartle();
    }).not.toThrow();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('could not create player'), expect.any(Error));
  });

  it('BR4.3：声の再生器が一部だけ作れなくても、作れた声で鳴る（作れなかった声は並べない）', async () => {
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    mock.mockImplementationOnce(() => {
      throw new Error('boom');
    });
    mock.mockImplementationOnce(() => {
      throw new Error('boom');
    });
    const { result } = await withKinds(['tail']);
    // 最初の 2 つの声（再生器 1 つずつ）が作れなかった → 声は 3 つ
    for (let i = 0; i < 5; i += 1) result.current.play('tail', 'move');
    expect(totalPlays()).toBe(3);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// 0.4.0 の REDMI の実機：全部の種類の再生器を同時に持つと、AudioTrack が 40 本の上限に達して、遊びの画面が鳴らなくなった。
// 本人の決め：今の種類の分だけ持ち（5 つの声のまま）、次の種類の分を先に用意する。Android も iOS も同じ作り。
// 偽の再生器で、「いつ作られ、いつ放されたか」を見る。本物の読み込みの時間・AudioTrack の本数は、自動テストでは見えない（実機で確かめる）。
// ---------------------------------------------------------------------------------------------------------------
describe('段階ごとの読み込み（`staged`。今の種類と次の種類の分だけ持つ）', () => {
  const staged = (ids: string[], picked?: PlaySoundChoices) => {
    const kinds = ids.map(kind);
    return renderHook(() => useToySounds(true, kinds, picked, true));
  };
  const alive = () => made().filter((m) => m.player.release.mock.calls.length === 0);
  const mainCount = (id: string) => (id === 'mouse' ? 2 : 1) * VOICES_PER_KIND; // 主な音の再生器の数（ネズミは「テ」「ケ」の 2 ファイル）
  const extra = (id: string) => (id === 'bird' ? 1 : 0); // 小鳥の flap
  const total = (id: string) => mainCount(id) + extra(id);
  // 作る・放すは少しずつ（タイマーで 1 つずつ）。時計（Date）は本物のまま（外の `beforeEach` が固定している）にして、タイマーだけ偽にする
  beforeEach(() => jest.useFakeTimers({ doNotFake: ['Date'] }));
  afterEach(() => jest.useRealTimers());
  const settle = () => jest.advanceTimersByTime(60_000);
  const step = () => jest.advanceTimersByTime(BUILD_GAP_MIN_MS);

  it('初めは「捕まえた」の分（1 個）だけ作る。種類の分は、`prepare` で頼まれてから', async () => {
    await staged(['ball', 'mouse', 'bird']);
    expect(made()).toHaveLength(1);
  });

  it('`prepare` した 2 種類の分（5 つの声のまま）だけ作る。ほかの種類は作らない', async () => {
    const { result } = await staged(['ball', 'mouse', 'bird']);
    result.current.prepare(['ball', 'mouse']);
    settle();
    expect(made()).toHaveLength(1 + mainCount('ball') + mainCount('mouse'));
    expect(alive()).toHaveLength(made().length);
  });

  it('今の種類（初めの id）は、頼まれたその場で作る（始めの最初の音を落とさない）。次の種類は、まだ作らない', async () => {
    const { result } = await staged(['ball', 'mouse', 'bird']);
    result.current.prepare(['ball', 'mouse']);
    expect(made()).toHaveLength(1 + mainCount('ball'));
    expect(madeFrom('mouse-step#')).toHaveLength(0);
  });

  it('次の種類は、1 回に声 1 つずつ作る。間は、最低 `BUILD_GAP_MIN_MS`（作る・放すを、一度にしない）', async () => {
    const { result } = await staged(['ball', 'mouse']);
    result.current.prepare(['ball', 'mouse']);
    const base = made().length;
    jest.advanceTimersByTime(BUILD_GAP_MIN_MS - 1);
    expect(made()).toHaveLength(base); // まだ最初の 1 つも作らない
    jest.advanceTimersByTime(1);
    expect(made()).toHaveLength(base + 2); // ネズミの声 1 つ（「テ」「ケ」の 2 個）
    jest.advanceTimersByTime(BUILD_GAP_MIN_MS);
    expect(made()).toHaveLength(base + 4);
    settle();
    expect(made()).toHaveLength(base + mainCount('mouse'));
  });

  it('次の仕事までの間は、かかった時間の `BUILD_GAP_FACTOR` 倍（遅い端末ほど、あける）', async () => {
    const { result } = await staged(['ball', 'bird']);
    result.current.prepare(['ball', 'bird']);
    mock.mockImplementation(() => {
      nowSpy.mockReturnValue(Date.now() + 40); // 再生器 1 つを作るのに 40 ミリ秒かかる
      return makeFake();
    });
    const base = made().length;
    jest.advanceTimersByTime(BUILD_GAP_MIN_MS);
    expect(made()).toHaveLength(base + 1); // 小鳥の声 1 つ（40 ミリ秒）
    jest.advanceTimersByTime(40 * BUILD_GAP_FACTOR - 1);
    expect(made()).toHaveLength(base + 1);
    jest.advanceTimersByTime(1);
    expect(made()).toHaveLength(base + 2);
  });

  it('次の種類は、どの音の名前も、先に 1 つ目の声を作る（小鳥の hop と flap。残りの hop の声は、そのあと）', async () => {
    const { result } = await staged(['ball', 'bird']);
    result.current.prepare(['ball', 'bird']);
    const base = made().length;
    step();
    step(); // hop の 1 つ目・flap の 1 つ目
    expect(made()).toHaveLength(base + 2);
    result.current.play('bird', 'flap');
    expect(made()).toHaveLength(base + 2); // 合図で作っていない
    expect(totalPlays()).toBe(1);
  });

  it('同じ頼みを何度出しても、作り直さない', async () => {
    const { result } = await staged(['ball', 'mouse']);
    result.current.prepare(['ball', 'mouse']);
    settle();
    const before = made().length;
    result.current.prepare(['ball', 'mouse']);
    result.current.prepare(['mouse', 'ball']);
    settle();
    expect(made()).toHaveLength(before);
  });

  it('次の位置へ進むと、要らなくなった種類を放し（remove と release）、新しい次の種類を作る。続けて使う種類は、そのまま', async () => {
    const { result } = await staged(['ball', 'mouse', 'bird']);
    result.current.prepare(['ball', 'mouse']);
    settle();
    const ball = madeFrom('ball-bounce#');
    const mouse = madeFrom('mouse-step#');
    expect(ball.length).toBe(mainCount('ball'));
    const before = made().length;
    result.current.prepare(['mouse', 'bird']);
    settle();
    ball.forEach((m) => {
      expect(m.player.remove).toHaveBeenCalledTimes(1);
      expect(m.player.release).toHaveBeenCalledTimes(1);
    });
    mouse.forEach((m) => expect(m.player.release).not.toHaveBeenCalled());
    expect(made().length - before).toBe(mainCount('bird') + extra('bird')); // 小鳥の分だけ、新しく作った
  });

  it('切り替えの最初の音：次の種類の再生器は、その種類の合図が来る前に、作り終えている（合図で作らない）', async () => {
    const { result } = await staged(['ball', 'mouse', 'bird']);
    result.current.prepare(['ball', 'mouse']);
    result.current.play('ball', 'bounce');
    settle(); // ボールの段の間に、次（ネズミ）の分を作り終える
    result.current.prepare(['mouse', 'bird']); // ボールの段が終わって、ネズミの段が始まった（次は小鳥）
    const created = made().length;
    const playedBefore = totalPlays();
    result.current.play('mouse', 'step'); // ネズミの最初の合図
    expect(made()).toHaveLength(created); // 合図で作っていない（先に用意してあった）
    expect(totalPlays()).toBe(playedBefore + 1);
    settle();
    result.current.prepare(['bird', 'ball']); // ネズミの段が終わって、小鳥の段が始まった
    const created2 = made().length;
    result.current.play('bird', 'hop');
    expect(made()).toHaveLength(created2);
  });

  it('全部の種類を 1 周しても、同時に持つ再生器は 40 より十分少ない（ネズミ → 小鳥 → … の、どの隣り合わせでも）', async () => {
    const ids = PREY_KINDS.map((k) => k.id);
    const { result } = await staged(ids);
    let most = 0;
    for (let lap = 0; lap < 2; lap += 1) {
      for (let i = 0; i < ids.length; i += 1) {
        result.current.prepare(kindsToPrepare(ids.map((kindId) => ({ kindId })), i));
        most = Math.max(most, alive().length);
        jest.advanceTimersByTime(6_000); // 段の間（いちばん短くて 5 秒）に、作る・放すを終える
        most = Math.max(most, alive().length);
      }
    }
    expect(most).toBeLessThanOrEqual(1 + 11 + 7 + 11); // 「捕まえた」＋ いちばん多い 2 種類（ネズミ・小鳥）＋ 放す順番待ちの 1 種類
    expect(most).toBeLessThan(40);
    settle();
    expect(alive().length).toBeLessThanOrEqual(1 + 11 + 7); // 落ち着いたあとは、今と次の種類の分だけ
  });

  it('用意の知らせより先に、持っていない種類の合図が来たときは、その場で作って鳴らす（鳴らさないままにしない）', async () => {
    const { result } = await staged(['ball', 'mouse', 'bird']);
    result.current.prepare(['ball', 'mouse']);
    const before = made().length;
    result.current.play('bird', 'hop');
    expect(made().length - before).toBe(mainCount('bird') + extra('bird'));
    expect(totalPlays()).toBe(1);
  });

  it('少しずつ作っている途中で、まだ声がない種類の合図が来たときは、その場で残りを作って鳴らす（最初の音を落とさない）', async () => {
    const { result } = await staged(['ball', 'mouse']);
    result.current.prepare(['ball', 'mouse']);
    const base = made().length;
    result.current.play('mouse', 'step'); // ネズミの声は、まだ 1 つもない
    expect(made().length - base).toBe(mainCount('mouse'));
    expect(totalPlays()).toBe(1);
  });

  it('要らなくなった種類は、鳴らす道からはすぐ外し、再生器は少しずつ放す（1 回に 1 つ）', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { result } = await staged(['ball', 'mouse', 'bird']);
    result.current.prepare(['ball', 'mouse']);
    settle();
    const ball = madeFrom('ball-bounce#');
    result.current.prepare(['mouse', 'bird']);
    const releasedNow = () => ball.filter((m) => m.player.release.mock.calls.length > 0).length;
    expect(releasedNow()).toBe(0); // 頼んだその場では、放さない
    jest.advanceTimersByTime(BUILD_GAP_MIN_MS * 20); // 小鳥を作るのが先（作る → 放す）
    settle();
    expect(releasedNow()).toBe(ball.length);
    warn.mockRestore();
  });

  it('作りかけの種類を手放すときは、残りの仕事を捨て、作った分だけ放す', async () => {
    const { result } = await staged(['ball', 'mouse', 'bird']);
    result.current.prepare(['ball', 'mouse']);
    step(); // ネズミの声を 1 つ（2 個）だけ作った
    const mouse = madeFrom('mouse-step#');
    expect(mouse).toHaveLength(2);
    result.current.prepare(['ball', 'bird']); // ネズミの前に小鳥が来る頼みに変わった
    settle();
    expect(madeFrom('mouse-step#')).toHaveLength(2); // 残りは作らない
    mouse.forEach((m) => expect(m.player.release).toHaveBeenCalledTimes(1));
    expect(alive()).toHaveLength(1 + mainCount('ball') + total('bird'));
  });

  it('持っている再生器が `LIVE_PLAYERS_SOFT_MAX` を超えたら、作るより先に放す（AudioTrack の上限 40 本に近づけない）', async () => {
    const ids = PREY_KINDS.map((k) => k.id);
    const { result } = await staged(ids);
    // 時間をあけずに、種類を次々に進める（今の種類だけ、その場で作る。放す分がたまる）
    const steps = ids.map((kindId) => ({ kindId }));
    for (let i = 0; i < ids.length; i += 1) result.current.prepare(kindsToPrepare(steps, i)); // 次の種類の「作る仕事」も残っている
    const live = () => alive().length;
    expect(live()).toBeGreaterThan(LIVE_PLAYERS_SOFT_MAX);
    const before = live();
    const createdBefore = made().length;
    step();
    expect(made()).toHaveLength(createdBefore); // 作らない
    expect(live()).toBe(before - 1); // 放した
  });

  it('画面を離れたら、少しずつの約束も止める（離れたあとに、再生器を作らない・放し残さない）', async () => {
    const { result, unmount } = await staged(['ball', 'mouse', 'bird']);
    result.current.prepare(['ball', 'mouse']);
    step();
    result.current.prepare(['mouse', 'bird']);
    const all = made();
    await unmount();
    const created = made().length;
    settle();
    expect(made()).toHaveLength(created);
    all.forEach((m) => expect(m.player.release).toHaveBeenCalledTimes(1));
  });

  it('`kinds` にない種類の合図は、作らず、「定義がない」と 1 回だけ知らせる。`prepare` に `kinds` にない id が入っていても作らない', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { result } = await staged(['ball']);
    result.current.prepare(['ball', 'mouse']);
    expect(made()).toHaveLength(1 + mainCount('ball'));
    result.current.play('mouse', 'step');
    result.current.play('mouse', 'step');
    expect(warn).toHaveBeenCalledTimes(1);
    expect(totalPlays()).toBe(0);
  });

  it('画面を離れたら、持っている再生器を全部放す（「捕まえた」の分も）。Android も iOS も', async () => {
    for (const os of ['android', 'ios'] as const) {
      const { Platform } = jest.requireActual('react-native');
      const before = Platform.OS;
      Platform.OS = os;
      try {
        mock.mockClear();
        const { result, unmount } = await staged(['ball', 'mouse']);
        result.current.prepare(['ball', 'mouse']);
        result.current.prepare(['mouse', 'ball']);
        const all = made();
        await unmount();
        all.forEach((m) => expect(m.player.release).toHaveBeenCalledTimes(1));
      } finally {
        Platform.OS = before;
      }
    }
  });

  it('`staged` でないとき（順番を持たない遊び・測り）は、今までどおり初めに全部作る。`prepare` は何もしない', async () => {
    const kinds = ['ball', 'mouse'].map(kind);
    const { result } = await renderHook(() => useToySounds(true, kinds));
    const created = made().length;
    expect(created).toBe(1 + mainCount('ball') + mainCount('mouse'));
    result.current.prepare(['ball']);
    expect(made()).toHaveLength(created);
    expect(alive()).toHaveLength(created);
  });

  it('`kindsToPrepare`：今の位置の種類と次の種類（最後のあとは初め）。同じ種類は 1 つ。範囲の外の位置は初めの位置', () => {
    const steps = [{ kindId: 'ball' }, { kindId: 'mouse' }, { kindId: 'bird' }];
    expect(kindsToPrepare(steps, 0)).toEqual(['ball', 'mouse']);
    expect(kindsToPrepare(steps, 1)).toEqual(['mouse', 'bird']);
    expect(kindsToPrepare(steps, 2)).toEqual(['bird', 'ball']);
    expect(kindsToPrepare([{ kindId: 'ball' }], 0)).toEqual(['ball']);
    expect(kindsToPrepare(steps, -1)).toEqual(['ball', 'mouse']);
    expect(kindsToPrepare(steps, 9)).toEqual(['ball', 'mouse']);
    expect(kindsToPrepare([], 0)).toEqual([]);
  });
});

describe('鳴り終わりの頭戻し（0.4.0 の実機の直し：Android は、鳴り終わりに触れない）', () => {
  const withPlatform = async (os: 'ios' | 'android', run: () => Promise<void>) => {
    const { Platform } = jest.requireActual('react-native');
    const before = Platform.OS;
    Platform.OS = os;
    try {
      await run();
    } finally {
      Platform.OS = before;
    }
  };

  it('Android：鳴り終わりの聞き耳をつけない（鳴り終わりに頭へ戻すと、また鳴り出して、鳴り続ける。`pause()` を足すと、REDMI で鳴らなくなった）', async () => {
    await withPlatform('android', async () => {
      await withKinds(['ball', 'mouse']);
      expect(made().length).toBeGreaterThan(0);
      for (const { player } of made()) {
        expect(player.addListener).not.toHaveBeenCalled();
        expect(player.pause).not.toHaveBeenCalled();
        expect(player.seekTo).not.toHaveBeenCalled();
      }
    });
  });

  it('Android：鳴り終わった再生器へ次の呼び出しが来たら、頭に戻して（`seekTo(0)`）から鳴らす。戻す前には鳴らさない（試し鳴らしと同じ道）', async () => {
    await withPlatform('android', async () => {
      const { result } = await withKinds(['ball']);
      result.current.play('ball', 'bounce');
      const first = made().find((m) => m.player.play.mock.calls.length === 1) as Made;
      first.player.play.mockClear();
      first.player.currentTime = 0.4; // 鳴り終わって、終わりの位置にいる
      let resolveSeek: () => void = () => undefined;
      first.player.seekTo.mockImplementation(() => new Promise<void>((resolve) => (resolveSeek = resolve)));
      for (let i = 0; i < VOICES_PER_KIND; i += 1) at(T0 + 1000 + i * 1000); // 間隔は過ぎている
      at(T0 + 10_000);
      for (let i = 0; i < VOICES_PER_KIND; i += 1) result.current.play('ball', 'bounce');
      expect(first.player.seekTo).toHaveBeenCalledWith(0);
      expect(first.player.play).not.toHaveBeenCalled(); // 戻し終えるまで、鳴らさない
      await act(async () => resolveSeek());
      expect(first.player.play).toHaveBeenCalledTimes(1);
    });
  });

  it('iOS：鳴り終わりは、頭に戻すだけ（`seekTo(0)`）。`pause()` を出さない（B-18 の直しを戻さない）', async () => {
    await withPlatform('ios', async () => {
      await withKinds(['ball']);
      const player = made()[0].player;
      const listener = player.addListener.mock.calls[0][1] as (status: {
        didJustFinish: boolean;
      }) => void;
      listener({ didJustFinish: false });
      expect(player.seekTo).not.toHaveBeenCalled();
      listener({ didJustFinish: true });
      expect(player.seekTo).toHaveBeenCalledWith(0);
      expect(made().every((m) => m.player.pause.mock.calls.length === 0)).toBe(true);
    });
  });
});
