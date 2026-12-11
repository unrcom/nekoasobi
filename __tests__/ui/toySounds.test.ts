/**
 * 遊び画面の短い音（`src/ui/useToySounds.ts`。FR2.6・FR4.4。0.4.0 U10：獲物の音の入れ替え。BR2.3・BR4.1〜BR4.5・NFR1.1・TD10・FD-Q8・FD-Q11）。
 * 偽の再生器と偽の時計で、「作られた再生器の数・どのファイルか・呼び出しの数」を見る。本物の再生器・実機の聞こえ方は、自動テストでは見えない。
 *
 * jest では、WAV の `require` はどれも同じ数（1）になり、どのファイルで再生器が作られたか区別できない。そこで、用意した音の一覧（`src/prey/sounds.ts`）の
 * 音のファイルだけを、`<音の id>#<番号>` の文字に置きかえる（種類の定義も、同じ置きかえた一覧から引く。小鳥の flap と「捕まえた」は、置きかえない）。
 * 0.3.1 の B-18 の試験（`stories/us1-tanaka.test.tsx`）は、ここを置きかえない本物のままで見る。
 */
import { renderHook } from '@testing-library/react-native';
import { createAudioPlayer } from 'expo-audio';

import { PREY_KINDS } from '../../src/prey/kinds';
import type { PreyKind } from '../../src/prey/types';
import { NO_SOUND } from '../../src/settings/soundIds';
import type { PlaySoundChoices } from '../../src/settings/types';
import { FREQUENT_GAP_LIMIT_MS, kindsOfPlay, SOUND_BUDGET_PER_SEC, SOUND_WINDOW_MS, useToySounds, VOICES_PER_KIND } from '../../src/ui/useToySounds';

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

type FakePlayer = { play: jest.Mock; pause: jest.Mock; seekTo: jest.Mock; remove: jest.Mock; addListener: jest.Mock; currentTime: number };
type Made = { source: unknown; player: FakePlayer };

const T0 = 1_700_000_000_000;
const mock = createAudioPlayer as jest.Mock;
/** 偽の再生器（`__tests__/setup.ts` の expo-audio の置きかえと同じ形）。作る関数を一時的に替えた試験のあと、これに戻す */
const makeFake = () => ({
  play: jest.fn(),
  pause: jest.fn(),
  seekTo: jest.fn(() => Promise.resolve()),
  remove: jest.fn(),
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

describe('鳴り終わりの頭戻し（0.4.0 の実機の直し：Android は、頭に戻す前に止める）', () => {
  const finishOf = (player: FakePlayer) => player.addListener.mock.calls[0][1] as (status: { didJustFinish: boolean }) => void;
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

  it('Android：鳴り終わったら、`pause()` を出してから `seekTo(0)`（出さないと、再生器がまた鳴り出して、鳴り続ける）', async () => {
    await withPlatform('android', async () => {
      await withKinds(['ball']);
      const player = made()[0].player;
      const order: string[] = [];
      player.pause.mockImplementation(() => order.push('pause'));
      player.seekTo.mockImplementation(() => {
        order.push('seekTo');
        return Promise.resolve();
      });
      finishOf(player)({ didJustFinish: false });
      expect(order).toEqual([]); // 鳴り終わっていない通知では、何もしない
      finishOf(player)({ didJustFinish: true });
      expect(order).toEqual(['pause', 'seekTo']);
      expect(player.seekTo).toHaveBeenCalledWith(0);
    });
  });

  it('Android：止める頼みが投げても、頭に戻す（遊びは止めない）', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    await withPlatform('android', async () => {
      await withKinds(['ball']);
      const player = made()[0].player;
      player.pause.mockImplementation(() => {
        throw new Error('released');
      });
      expect(() => finishOf(player)({ didJustFinish: true })).not.toThrow();
      expect(player.seekTo).toHaveBeenCalledWith(0);
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('pause after finish failed'), expect.any(Error));
    });
  });

  it('iOS：鳴り終わりに `pause()` を出さない（B-18 の直しを戻さない。音の仕組みを閉じる頼みを、鳴らすたびに出さない）', async () => {
    await withPlatform('ios', async () => {
      await withKinds(['ball']);
      const player = made()[0].player;
      finishOf(player)({ didJustFinish: true });
      expect(player.seekTo).toHaveBeenCalledWith(0);
      expect(made().every((m) => m.player.pause.mock.calls.length === 0)).toBe(true);
    });
  });
});
