/**
 * 音の診断（`src/ui/soundProbe.ts`。確かめ用の一時の物）。オフのときは何も出さない・何もしない。オンのときだけ、端末の記録に行を出す。
 * 診断のオン・オフは、ビルドのときの環境変数（`EXPO_PUBLIC_SOUND_PROBE`）なので、環境変数を替えて、部品を読み込み直して見る。
 */
import type { AudioPlayer } from 'expo-audio';

const NAME = 'EXPO_PUBLIC_SOUND_PROBE';
const saved = process.env[NAME];

function load(on: boolean) {
  if (on) process.env[NAME] = '1';
  else delete process.env[NAME];
  let mod!: typeof import('../../src/ui/soundProbe');
  jest.isolateModules(() => {
    mod = require('../../src/ui/soundProbe');
  });
  return mod;
}

const fakePlayer = (status: object | Error) =>
  ({
    get currentStatus() {
      if (status instanceof Error) throw status;
      return status;
    },
  }) as unknown as AudioPlayer;
const STATUS = { playbackState: 'ready', isLoaded: true, playing: false, isBuffering: false, currentTime: 0, duration: 0.28 };

let warn: jest.SpyInstance;
beforeEach(() => {
  jest.useFakeTimers();
  warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => {
  jest.useRealTimers();
  warn.mockRestore();
  if (saved === undefined) delete process.env[NAME];
  else process.env[NAME] = saved;
});

describe('音の診断：オフのとき', () => {
  it('何も出さない。`play` の呼びだけは、そのまま行う。見張りは何も動かさない', () => {
    const p = load(false);
    expect(p.PROBE_ON).toBe(false);
    const call = jest.fn();
    p.probeLine('x');
    p.probeCue('ball:bounce', 'voice=0/5');
    p.probePlay(fakePlayer(STATUS), 'ball:bounce', 'direct', call);
    p.probePrepared(['ball'], 0, 1, 0);
    p.probeStartHeartbeat()();
    jest.advanceTimersByTime(1000);
    expect(call).toHaveBeenCalledTimes(1);
    expect(warn).not.toHaveBeenCalled();
    expect(p.probeStatus(fakePlayer(STATUS))).toBe('');
    expect(p.probeNow()).toBe(0);
  });
});

describe('音の診断：オンのとき', () => {
  it('`[soundprobe]` の行を出す。番号は増える', () => {
    const p = load(true);
    p.probeLine('a');
    p.probeLine('b');
    expect(warn.mock.calls[0][0]).toMatch(/^\[soundprobe\] #1 t=\d+ a$/);
    expect(warn.mock.calls[1][0]).toMatch(/^\[soundprobe\] #2 t=\d+ b$/);
  });

  it('`play`：呼ぶ前の様子と、呼ぶのにかかった時間を 1 行、120 ミリ秒後の様子を 1 行。再生器の作られてからの時間つき', () => {
    const p = load(true);
    const player = fakePlayer(STATUS);
    p.probeCreated(player, 'ball:bounce#0:0', Date.now());
    jest.advanceTimersByTime(500);
    const call = jest.fn();
    p.probePlay(player, 'ball:bounce', 'direct', call);
    expect(call).toHaveBeenCalledTimes(1);
    const lines = warn.mock.calls.map((c) => c[0] as string);
    expect(lines.some((l) => /play ball:bounce path=direct age=500ms took=\d+ms before\[state=ready loaded=true playing=false/.test(l))).toBe(true);
    expect(lines.some((l) => l.includes('after120'))).toBe(false);
    jest.advanceTimersByTime(120);
    expect(warn.mock.calls.map((c) => c[0] as string).some((l) => /after120 ball:bounce \[state=ready/.test(l))).toBe(true);
  });

  it('再生器の様子が読めなくても、投げない（理由を書く）', () => {
    const p = load(true);
    expect(p.probeStatus(fakePlayer(new Error('released')))).toContain('status-unreadable');
  });

  it('合図の行に、切り替え（用意し直し）からのミリ秒が付く', () => {
    const p = load(true);
    p.probeCue('ball:bounce', 'x');
    expect(warn.mock.calls[0][0]).toContain('sinceSwitch=none');
    p.probePrepared(['ball', 'mouse'], Date.now(), 5, 0);
    jest.advanceTimersByTime(300);
    p.probeCue('ball:bounce', 'y');
    expect(warn.mock.calls[warn.mock.calls.length - 1][0]).toContain('sinceSwitch=300ms');
  });

  it('JS の見張り：予定より 100 ミリ秒を超えて遅れたときだけ、遅れを書く', () => {
    const p = load(true);
    const stop = p.probeStartHeartbeat();
    jest.advanceTimersByTime(500);
    expect(warn).not.toHaveBeenCalled(); // 遅れなし
    const real = Date.now;
    const base = real();
    jest.spyOn(Date, 'now').mockReturnValue(base + 5000); // JS が 5 秒止まったあとの最初の見張り
    jest.advanceTimersByTime(50);
    expect(warn.mock.calls.some((c) => /js-stall late=\d+ms/.test(c[0] as string))).toBe(true);
    stop();
  });
});
