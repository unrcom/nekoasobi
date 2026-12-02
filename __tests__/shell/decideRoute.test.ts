/**
 * UT-01・CT-01: 画面の振り分け（SD1）。
 * ready（2）× readStatus（ok・unreadable・知らない値 3 つ）× phase（5 つ＋知らない値 3 つ）× playing（2）× previous（4）の全部。
 * S0（welcome）になるのは、「ready・ok・phase が not_started か gone・遊び中でない」だけ。
 */
import { decideRoute, isPlayOutsideHome, type Route, type RouteInput } from '../../src/shell/decideRoute';

const READY = [true, false];
const READ_STATUSES: unknown[] = ['ok', 'unreadable', 'OK', undefined, 42];
const PHASES: unknown[] = ['not_started', 'pending', 'anonymous', 'linked', 'gone', 'zzz', undefined, null];
const PLAYING = [true, false];
const PREVIOUS: Route[] = ['loading', 'unreadable', 'welcome', 'home'];

/** 表の行を、書き写さずに別の言い方で決める（上から順に当てはまる行）。関数の答えとくらべる */
function expected(i: RouteInput): Route {
  if (!i.ready) return 'loading';
  if (i.playing) return i.previous;
  if (i.readStatus !== 'ok') return 'unreadable';
  if (i.phase === 'not_started' || i.phase === 'gone') return 'welcome';
  if (['pending', 'anonymous', 'linked'].includes(i.phase as string)) return 'home';
  return i.previous === 'loading' ? 'unreadable' : i.previous;
}

describe('UT-01: decideRoute の全部の組み合わせ', () => {
  const all: RouteInput[] = [];
  for (const ready of READY)
    for (const readStatus of READ_STATUSES)
      for (const phase of PHASES) for (const playing of PLAYING) for (const previous of PREVIOUS) all.push({ ready, readStatus, phase, playing, previous });

  it('UT-01: 組み合わせの数が、2 × 5 × 8 × 2 × 4 = 640', () => {
    expect(all).toHaveLength(640);
  });

  it('UT-01: 640 通りすべてで、表のとおりに決まり、投げない', () => {
    for (const input of all) {
      expect({ input, route: decideRoute(input) }).toEqual({ input, route: expected(input) });
    }
  });

  it('UT-01: S0（welcome）になるのは、ready・ok・not_started か gone・遊び中でない、のときだけ（previous は関係ない）', () => {
    for (const input of all) {
      const isWelcome = decideRoute(input) === 'welcome';
      const mustBeWelcome =
        input.ready && !input.playing && input.readStatus === 'ok' && (input.phase === 'not_started' || input.phase === 'gone');
      if (mustBeWelcome) expect(isWelcome).toBe(true);
      else if (isWelcome) {
        // それ以外で welcome になるのは、「previous のまま」の行（遊び中・知らない phase）で、previous が welcome だったときだけ
        expect(input.previous).toBe('welcome');
      }
    }
  });

  it('CT-01: readStatus が ok でない（unreadable・知らない値・なし）と、遊び中でなければ、どの phase でも unreadable。S0 にも home にもならない', () => {
    for (const readStatus of ['unreadable', 'OK', undefined, 42, null, {}]) {
      for (const phase of PHASES) {
        for (const previous of PREVIOUS) {
          expect(decideRoute({ ready: true, readStatus, phase, playing: false, previous })).toBe('unreadable');
        }
      }
    }
  });

  it('UT-01: ready が false なら、何があっても loading', () => {
    for (const input of all.filter((i) => !i.ready)) expect(decideRoute(input)).toBe('loading');
  });

  it('UT-01: playing が真（ready）なら、previous のまま。読めなかった・gone になっても動かない（WF8）', () => {
    expect(decideRoute({ ready: true, readStatus: 'unreadable', phase: 'gone', playing: true, previous: 'home' })).toBe('home');
    expect(decideRoute({ ready: true, readStatus: 'ok', phase: 'gone', playing: true, previous: 'home' })).toBe('home');
    expect(decideRoute({ ready: true, readStatus: 'ok', phase: 'anonymous', playing: true, previous: 'welcome' })).toBe('welcome');
  });

  it('UT-01: 遊びを終えると（playing が偽）、決め直す。遊び中に gone になっていれば welcome', () => {
    expect(decideRoute({ ready: true, readStatus: 'ok', phase: 'gone', playing: false, previous: 'home' })).toBe('welcome');
  });

  it('UT-01: phase が知らない値で、previous が loading なら unreadable。そうでなければ previous（起動のあとで知らない phase が来ても、今の画面のまま）', () => {
    expect(decideRoute({ ready: true, readStatus: 'ok', phase: 'zzz', playing: false, previous: 'loading' })).toBe('unreadable');
    expect(decideRoute({ ready: true, readStatus: 'ok', phase: 'zzz', playing: false, previous: 'home' })).toBe('home');
    expect(decideRoute({ ready: true, readStatus: 'ok', phase: 'zzz', playing: false, previous: 'welcome' })).toBe('welcome');
    expect(decideRoute({ ready: true, readStatus: 'ok', phase: 'zzz', playing: false, previous: 'unreadable' })).toBe('unreadable');
  });

  it('UT-01: previous が型の外の値でも、loading として決める（投げない）', () => {
    const input = { ready: true, readStatus: 'ok', phase: 'zzz', playing: false, previous: 'nowhere' as unknown as Route };
    expect(decideRoute(input)).toBe('unreadable');
  });

  it('UT-01: 同じ入力には、いつも同じ答え（保存・時計に触れない）。入力を書きかえない', () => {
    const input: RouteInput = { ready: true, readStatus: 'ok', phase: 'linked', playing: false, previous: 'loading' };
    const copy = { ...input };
    expect(decideRoute(input)).toBe('home');
    expect(decideRoute(input)).toBe('home');
    expect(input).toEqual(copy);
  });
});

describe('UT-01: isPlayOutsideHome（SD1 の行 2。警告 play_outside_home を残す場面）', () => {
  it('遊び中で、previous が loading・unreadable・welcome のとき真。home のとき偽。遊び中でないとき偽', () => {
    for (const previous of PREVIOUS) {
      expect(isPlayOutsideHome({ ready: true, playing: true, previous })).toBe(previous !== 'home');
      expect(isPlayOutsideHome({ ready: true, playing: false, previous })).toBe(false);
    }
    expect(isPlayOutsideHome({ ready: false, playing: true, previous: 'loading' })).toBe(false);
  });
});
