/**
 * U9 PT-06（見えているか・「また出た」の合図）・PT-07（動きを減らす設定の (a)〜(e)）・PT-12-R11a（動いている見本の数）。
 * 画面が前に出ているかは偽（`useScreenFocus`）。AppState・AccessibilityInfo は spy で決める。
 */
import { act, renderHook } from '@testing-library/react-native';
import { AccessibilityInfo, AppState } from 'react-native';

import { usePreviewEnv } from '../../../src/preySetup/previewEnv';
import { createSetupLog } from '../../../src/preySetup/setupLog';
import { runFrame, setPreviewActive, startRun, stopRun, type PreviewRefs, type Ref } from '../../../src/preySetup/frameRunner';
import { resetFocus, setFocus } from '../../helpers/u9/fakeFocus';
import { resetRig, rig } from '../../helpers/u9/previewRig';

jest.mock('../../../src/preySetup/useScreenFocus', () => require('../../helpers/u9/fakeFocus'));
jest.mock('react-native-worklets', () => require('../../helpers/u9/previewRig').workletsMock());
jest.mock('../../../src/prey/engine/world', () => require('../../helpers/u9/previewRig').worldModuleMock());
jest.mock('../../../src/prey/engine/drawWorld', () => require('../../helpers/u9/previewRig').drawWorldModuleMock());
jest.mock('../../../src/prey/engine/drawStill', () => require('../../helpers/u9/previewRig').drawStillModuleMock());

type Listener = (v: unknown) => void;
let appListener: Listener | undefined;
let reduceListener: Listener | undefined;
let removed: string[] = [];
let readReduce: () => Promise<boolean> = () => Promise.resolve(false);
const logs: string[] = [];

beforeEach(() => {
  resetRig();
  resetFocus(false);
  removed = [];
  logs.length = 0;
  appListener = undefined;
  reduceListener = undefined;
  readReduce = () => Promise.resolve(false);
  Object.defineProperty(AppState, 'currentState', { value: 'active', configurable: true });
  jest.spyOn(AppState, 'addEventListener').mockImplementation(((_t: string, l: Listener) => {
    appListener = l;
    return { remove: () => void removed.push('app') };
  }) as never);
  jest.spyOn(AccessibilityInfo, 'addEventListener').mockImplementation(((_t: string, l: Listener) => {
    reduceListener = l;
    return { remove: () => void removed.push('reduce') };
  }) as never);
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockImplementation(() => readReduce());
});
afterEach(() => jest.restoreAllMocks());

const log = () => createSetupLog({ warn: (m) => void logs.push(m), error: (m) => void logs.push(m) });
const flushAsync = () => act(async () => void (await Promise.resolve()));

describe('U9 PT-06: 見えているかの入力（画面ごとに 1 組）と「また出た」の合図', () => {
  it('U9 PT-06: focused と appActive のどちらかが偽なら screenVisible は偽', async () => {
    const { result } = await renderHook(() => usePreviewEnv(log(), 'S7'));
    expect(result.current.screenVisible).toBe(false); // まだ前に出ていない（動かさない側）
    await act(async () => setFocus(true));
    expect(result.current.screenVisible).toBe(true);
    await act(async () => appListener?.('inactive')); // iOS のコントロールセンターなど
    expect(result.current.screenVisible).toBe(false);
    await act(async () => appListener?.('background'));
    expect(result.current.appActive).toBe(false);
    await act(async () => appListener?.('active'));
    expect(result.current.screenVisible).toBe(true);
  });

  it('U9 PT-06: S7 の「また出た」の合図：最初の focus では進めない。外れて前に出たら 1 つ進める', async () => {
    const { result } = await renderHook(() => usePreviewEnv(log(), 'S7'));
    await act(async () => setFocus(true));
    expect(result.current.token).toBe(0);
    await act(async () => setFocus(false));
    expect(result.current.token).toBe(0);
    await act(async () => setFocus(true));
    expect(result.current.token).toBe(1);
  });

  it('U9 PT-06: アプリが active に戻ったときも進める（画面が前に出ているとき）。前に出ていなければ、前に出たときの 1 回だけ', async () => {
    const { result } = await renderHook(() => usePreviewEnv(log(), 'S7'));
    await act(async () => setFocus(true));
    await act(async () => appListener?.('background'));
    await act(async () => appListener?.('active'));
    expect(result.current.token).toBe(1);
    await act(async () => setFocus(false));
    await act(async () => appListener?.('background'));
    await act(async () => appListener?.('active'));
    expect(result.current.token).toBe(1); // 前に出ていない間は進めない
    await act(async () => setFocus(true));
    expect(result.current.token).toBe(2);
  });

  it('U9 PT-06: S8 には「また出た」の合図がない（いつも 0）', async () => {
    const { result } = await renderHook(() => usePreviewEnv(log(), 'S8'));
    await act(async () => setFocus(true));
    await act(async () => setFocus(false));
    await act(async () => setFocus(true));
    expect(result.current.token).toBe(0);
  });
});

describe('U9 PT-07: 動きを減らす設定（PD5）', () => {
  it('U9 PT-07: (a) 答えが来るまでは null（動かさない）。読み出しが true を返したら true', async () => {
    let resolve: (v: boolean) => void = () => undefined;
    readReduce = () => new Promise<boolean>((r) => (resolve = r));
    const { result } = await renderHook(() => usePreviewEnv(log(), 'S7'));
    expect(result.current.reduceMotion).toBeNull();
    await act(async () => resolve(true));
    expect(result.current.reduceMotion).toBe(true);
  });

  it('U9 PT-07: (b) 知らせが先に false を送り、あとから読み出しが true を返す → 古い答えを捨てて false（知らせが勝つ）', async () => {
    let resolve: (v: boolean) => void = () => undefined;
    readReduce = () => new Promise<boolean>((r) => (resolve = r));
    const { result } = await renderHook(() => usePreviewEnv(log(), 'S7'));
    await act(async () => reduceListener?.(false));
    expect(result.current.reduceMotion).toBe(false);
    await act(async () => resolve(true));
    expect(result.current.reduceMotion).toBe(false);
  });

  it('U9 PT-07: (c) 読み出しが拒まれる → 止まった絵の側（true）に倒れ、記録が 1 回', async () => {
    readReduce = () => Promise.reject(new Error('no module'));
    const { result } = await renderHook(() => usePreviewEnv(log(), 'S7'));
    await flushAsync();
    await flushAsync();
    expect(result.current.reduceMotion).toBe(true);
    expect(logs.filter((l) => l.includes('reduce_motion_read_failed'))).toHaveLength(1);
  });

  it('U9 PT-07: (d) オン → オフの知らせで false になる', async () => {
    readReduce = () => Promise.resolve(true);
    const { result } = await renderHook(() => usePreviewEnv(log(), 'S7'));
    await flushAsync();
    await act(async () => reduceListener?.(false));
    expect(result.current.reduceMotion).toBe(false);
  });

  it('U9 PT-07: (e) 画面を離れたら、購読（AppState・動きを減らす設定）の remove が呼ばれる', async () => {
    const { unmount } = await renderHook(() => usePreviewEnv(log(), 'S7'));
    await unmount();
    expect(removed).toEqual(expect.arrayContaining(['app', 'reduce']));
  });
});

const ref = <T,>(value: T): Ref<T> => ({ value });
function makeRefs(): PreviewRefs {
  return {
    world: ref({ fake: true } as never),
    picture: ref({} as never),
    active: ref(false),
    epoch: ref(0),
    runMs: ref(0),
    counted: ref(false),
    box: ref({ width: 44, height: 44 }),
    background: ref('dark'),
  };
}

describe('U9 PT-02: 動かす順（倍率 → 世代と動いた時間 → active）', () => {
  it('U9 PT-02: startRun は、「倍率を変える」を、active を真にするより前に呼ぶ（動き出す前に倍率が入る）。止めるときは動いた時間を変えない', () => {
    const refs = makeRefs();
    let active = false;
    Object.defineProperty(refs, 'active', {
      value: {
        get value() {
          return active;
        },
        set value(v: boolean) {
          active = v;
          rig.calls.push(`active:${v}`);
        },
      },
    });
    refs.runMs.value = 777;
    startRun(refs, 'mouse', 1.3, 0.8, 4, false);
    expect(rig.calls).toEqual(['setPreviewScales', 'active:true']);
    expect(rig.scaleArgs[0]).toEqual(['mouse', 1.3, 0.8]);
    expect(refs.epoch.value).toBe(4);
    expect(refs.runMs.value).toBe(777); // 続きから
    startRun(refs, 'mouse', 1, 1, 5, true);
    expect(refs.runMs.value).toBe(0); // 0 秒から
    stopRun(refs);
    expect(refs.runMs.value).toBe(0);
    expect(active).toBe(false);
  });
});

describe('U9 PT-12-R11a: 動いている見本の数は、UI スレッドが active を切るのと同じ所で減る', () => {
  it('U9 PT-12-R11a: 5 秒の知らせ（onTimeUp）が JS に届かなくても、runFrame が止めた所で数が減る', () => {
    const refs = makeRefs();
    const count = ref(0);
    const hooks = { stopAfterMs: 100, runningCount: count, onTimeUp: () => undefined, onFail: () => undefined };
    startRun(refs, 'mouse', 1, 1, 0, true, count);
    expect(count.value).toBe(1);
    runFrame(refs, hooks, { timeSincePreviousFrame: 60 }, 0);
    expect(count.value).toBe(1);
    runFrame(refs, hooks, { timeSincePreviousFrame: 60 }, 0); // 120 ms：止める時間に届く
    expect(refs.active.value).toBe(false);
    expect(count.value).toBe(0);
    runFrame(refs, hooks, { timeSincePreviousFrame: 60 }, 0); // 終わったあとの来訪者は捨てる
    expect(count.value).toBe(0);
    expect(rig.calls.filter((c) => c === 'stepWorld')).toHaveLength(2);
  });

  it('U9 PT-12-R11a: 数は 2 重に増えない・減らない（動かす 2 回・止める 2 回）。描けなかったときも減る', () => {
    const refs = makeRefs();
    const count = ref(0);
    startRun(refs, 'mouse', 1, 1, 0, true, count);
    startRun(refs, 'mouse', 1, 1, 0, false, count);
    expect(count.value).toBe(1);
    stopRun(refs, count);
    stopRun(refs, count);
    expect(count.value).toBe(0);
    startRun(refs, 'mouse', 1, 1, 1, true, count);
    rig.throwOn.stepWorld = true;
    const failed: number[] = [];
    runFrame(refs, { stopAfterMs: null, runningCount: count, onTimeUp: () => undefined, onFail: (e) => void failed.push(e) }, { timeSincePreviousFrame: 16 }, 0);
    expect(count.value).toBe(0);
    expect(failed).toEqual([1]);
  });

  it('U9 PT-12-R11a: 数を渡さなければ（確かめ用の表示がオフ）、数える仕事は何もない', () => {
    const refs = makeRefs();
    setPreviewActive(refs, true);
    expect(refs.counted.value).toBe(false);
    expect(refs.active.value).toBe(true);
  });
});
