/**
 * 今井さん（毎日遊ぶ）の流れから導いた受入基準のテスト（0.3.1。AC2.x）。
 * テストの名前に受入基準の番号を入れて、基準とテストを結ぶ。
 * 偽物が見せられるのは、値・呼び出し・文だけ。実機でしか分からない基準（AC2.2.3・AC2.4.1 など）は、ここでは確かめない
 * （`code-summary.md` に「自動の側だけ。実機が要る」と書く）。
 */
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { readdirSync, readFileSync } from 'fs';
import { join, relative } from 'path';
import React from 'react';

import { checkOrientation } from '../../release/configCheck';
import { PENDING_KEY_V2 } from '../../src/account/policy';
import { catTouch, elapsedAtMenuMs, endByOwner, observeLook, openMenu, outcomeOf, startSession } from '../../src/domain/playSession';
import { ABSENT_END_OPTIONS, INTERVAL_MAX, INTERVAL_MIN, SECONDS_STEP, SETTINGS_KEY_V2 } from '../../src/settings/constants';
import { apply } from '../../src/settings/rules';
import { defaults } from '../../src/settings/defaults';
import { createWorld, stepWorld } from '../../src/prey/engine/world';
import { SLIDER_SPECS, spreadSpec } from '../../src/preySetup/boundary';
import { innermostState } from '../../src/prey/behaviors/modifiers';
import { PREY_KINDS } from '../../src/prey/kinds';
import type { ToyAgentState } from '../../src/prey/behaviors/strand';
import type { Agent } from '../../src/prey/types';
import { SettingsScreen } from '../../src/screens/SettingsScreen';
import { SETTINGS_TEXT } from '../../src/shell/settingsTexts';
import { AppStateProvider } from '../../src/state/AppStateProvider';
import { createHarness as createRecordHarness } from '../helpers/account/recordHarness';
import { resetRouter } from '../helpers/routerMock';
import { createHarness, storedText, TEST_CATALOG } from '../helpers/settingsHarness';
import { createRig, flush } from '../helpers/u7/services';
import { drawStroke } from '../helpers/appHarness';
import { anonymousDevice, cameraOnSettings, createFlow, currentPath, mountFlow, serveInsertedRecords } from '../helpers/flowHarness';
import { flowLook } from '../helpers/flowLookHost';
import { mockRouter } from '../helpers/routerMock';
import { running } from '../helpers/u8/fakeLookFeed';
import { lookHost } from '../helpers/u8/fakeLookHost';
import { alphaStroke, lineStroke } from '../fixtures/strokes';
import { clearLatestResult, getLatestResult } from '../../src/state/resultStore';

jest.mock('expo-router', () => require('../helpers/routerMock'));
// カメラの部品は、`flowLook.engage()` を呼んだ流れ全体のテスト（Step 19）だけ偽物。ほかのテストは、本物のまま
jest.mock('../../src/ui/LookDetection', () => require('../helpers/flowLookHost'));

// Apple の公式のボタン（ネイティブの部品）の偽物（設定の画面の「アカウント」の部分が読み込む）
jest.mock('expo-apple-authentication', () => {
  const ReactActual = require('react');
  const { Pressable } = require('react-native');
  return {
    AppleAuthenticationButtonType: { SIGN_IN: 0, CONTINUE: 1, SIGN_UP: 2 },
    AppleAuthenticationButtonStyle: { WHITE: 0, WHITE_OUTLINE: 1, BLACK: 2 },
    AppleAuthenticationButton: (props: { buttonType: number; onPress: () => void }) =>
      ReactActual.createElement(Pressable, { testID: `apple-native-${props.buttonType}`, onPress: props.onPress }),
  };
});

beforeEach(() => resetRouter());

/** 保存の文字を直接置いて、本物の store で読む（そろえていない短い値も読める） */
async function loadFrom(text: string) {
  const h = createHarness();
  await h.storage.setItem(SETTINGS_KEY_V2, text);
  return { h, result: await h.store.loadSettings() };
}

async function storedIntervalOf(h: ReturnType<typeof createHarness>, kindId: string): Promise<number> {
  const read = await h.padded.read(SETTINGS_KEY_V2);
  if (read.status !== 'ok' || read.value === null) throw new Error('保存がない');
  return JSON.parse(read.value).prey[kindId].intervalSec as number;
}

describe('今井さん：「間」の最大は 30 秒（B-36。US2.1）', () => {
  test('AC2.1.1 「間」の最大は 30 秒・最小は 0 秒・刻みは 0.5 秒（S8 の範囲と、変える規則の両方）', () => {
    expect(INTERVAL_MAX).toBe(30);
    expect(SLIDER_SPECS.interval).toEqual({ min: 0, max: 30, step: 0.5 });
    expect(INTERVAL_MIN).toBe(0);
    expect(SECONDS_STEP).toBe(0.5);
  });

  test('AC2.1.1 つまみを最大まで動かしても 30 秒を超えない。0 秒より下にもならない。刻みは 0.5 秒', () => {
    const settings = defaults(TEST_CATALOG);
    const intervalOf = (value: number) => apply(settings, { type: 'setInterval', kindId: 'mouse', value }).preySetups[3].intervalSec;
    expect(intervalOf(30)).toBe(30);
    expect(intervalOf(30.5)).toBe(30);
    expect(intervalOf(60)).toBe(30);
    expect(intervalOf(1000)).toBe(30);
    expect(intervalOf(0)).toBe(0);
    expect(intervalOf(-5)).toBe(0);
    expect(intervalOf(12.2)).toBe(12); // 0.5 秒刻みに合わせる
    expect(intervalOf(12.3)).toBe(12.5);
  });

  test('AC2.1.2 保存してある「間」が 40 秒なら、30 秒として読む。ほかの設定は変わらない', async () => {
    const { result } = await loadFrom(
      storedText({
        prey: { mouse: { intervalSec: 40, spreadSec: 5, count: 3, sizeScale: 1.5, speedScale: 0.8 }, ball: { count: 2 } },
        play: { playCapMinutes: 7, absentEndSeconds: 60, boredSeconds: 30, soundOn: false, background: 'light' },
      }),
    );
    const mouse = result.settings.preySetups.find((s) => s.kindId === 'mouse')!;
    expect(mouse.intervalSec).toBe(30);
    expect(mouse).toMatchObject({ spreadSec: 5, count: 3, sizeScale: 1.5, speedScale: 0.8, selected: true });
    expect(result.settings.preySetups.find((s) => s.kindId === 'ball')).toMatchObject({ count: 2 });
    // v0.4.0 U1：新しい項目 cameraOn（保存にないので、知らせなしで OFF）を見込みに足した（BR8.2）。今の 5 つの値は同じ
    expect(result.settings.playPreferences).toEqual({ playCapMinutes: 7, absentEndSeconds: 60, boredSeconds: 30, soundOn: false, background: 'light', cameraOn: false });
    // 画面に出る S8 の「間」の範囲も、30 秒まで
    expect(SLIDER_SPECS.interval.max).toBe(30);
  });

  test('AC2.1.2 「ばらつき」が 40 秒で保存されていたときも、30 秒に収まる（間も 40 秒だった場合）', async () => {
    const { result } = await loadFrom(storedText({ prey: { mouse: { intervalSec: 55, spreadSec: 50 } } }));
    expect(result.settings.preySetups.find((s) => s.kindId === 'mouse')).toMatchObject({ intervalSec: 30, spreadSec: 30 });
    expect(spreadSpec(30).max).toBe(30);
  });

  test('AC2.1.2 の追記：30 秒より長い保存を切りつめても、知らせ（M32・「設定を読めませんでした」）は出ない。status は ok・直した所の名前もない', async () => {
    const { result } = await loadFrom(storedText({ prey: { mouse: { intervalSec: 55, spreadSec: 50 }, ball: { intervalSec: 40, spreadSec: 5 } } }));
    expect(result.status).toBe('ok');
    expect(result.notice).toBe(false);
    expect(result.repairedParts).toEqual([]);
    expect(result.settings.preySetups.find((s) => s.kindId === 'mouse')).toMatchObject({ intervalSec: 30, spreadSec: 30 });
    expect(result.settings.preySetups.find((s) => s.kindId === 'ball')).toMatchObject({ intervalSec: 30, spreadSec: 5 });
  });

  test('AC2.1.2 の追記：切りつめても、画面に知らせが出ない（S9 の M32 の帯がない）。本物の store から読む', async () => {
    await mountSettingsWith(storedText({ prey: { mouse: { intervalSec: 40, spreadSec: 2 } } }));
    expect(screen.queryByTestId('settings-M32')).toBeNull();
    expect(screen.queryByText(/設定の一部を読めなかった/)).toBeNull();
  });

  test('AC2.1.2 の追記：本当に読めない保存（数でない間・負のばらつき・壊れた文字）は、今までどおり知らせが出る', async () => {
    const bad = await loadFrom(storedText({ prey: { mouse: { intervalSec: 'x', spreadSec: -3 } } }));
    expect(bad.result.status).toBe('repaired');
    expect(bad.result.notice).toBe(true);
    expect(bad.result.repairedParts).toEqual(expect.arrayContaining(['mouse.intervalSec']));
    const broken = await loadFrom('{ broken json');
    expect(broken.result.status).toBe('unreadable');
    expect(broken.result.notice).toBe(true);
    // 30 秒超えと壊れた値が同じ保存にあるとき、知らせは壊れた値のぶんだけ
    const mixed = await loadFrom(storedText({ prey: { mouse: { intervalSec: 55 }, ball: { intervalSec: 'x' } } }));
    expect(mixed.result.notice).toBe(true);
    expect(mixed.result.repairedParts).toEqual(['ball.intervalSec']);
  });

  test.each([0, 12, 29.5, 30])('AC2.1.3 保存してある「間」が %s 秒なら、そのまま読む（境目の 30 も切りつめない）', async (sec) => {
    const { result } = await loadFrom(storedText({ prey: { mouse: { intervalSec: sec, spreadSec: 0 } } }));
    expect(result.settings.preySetups.find((s) => s.kindId === 'mouse')!.intervalSec).toBe(sec);
    expect(result.status).toBe('ok');
  });

  test('AC2.1.4 40 秒を読んだあと、ほかの設定（大きさ）を 1 つ変えて保存すると、保存されている「間」は 30 秒', async () => {
    const { h, result } = await loadFrom(storedText({ prey: { mouse: { intervalSec: 40, spreadSec: 2 } } }));
    expect(result.settings.preySetups.find((s) => s.kindId === 'mouse')!.intervalSec).toBe(30);
    const changed = apply(result.settings, { type: 'setSize', kindId: 'mouse', value: 1.4 });
    const saved = await h.store.saveSettings(changed);
    expect(saved.ok).toBe(true);
    expect(await storedIntervalOf(h, 'mouse')).toBe(30);
    // 起こし直して読み直しても 30 秒のまま・大きさは変えたとおり
    const again = await createHarness({ storage: h.storage.restart() }).store.loadSettings();
    expect(again.settings.preySetups.find((s) => s.kindId === 'mouse')).toMatchObject({ intervalSec: 30, sizeScale: 1.4, spreadSec: 2 });
    expect(again.status).toBe('ok');
  });

  test('AC2.1.5 「間」30 秒・「ばらつき」5 秒の組み合わせは、そのまま遊びの世界に渡り、出てくる間は 25〜35 秒に収まる', () => {
    const rand = seeded(21);
    const spec = { kindId: 'string', count: 1, intervalSec: 30, spreadSec: 5, sizeScale: 1, speedScale: 1 };
    const field = { width: 1024, height: 768 };
    const w = createWorld({ specs: [spec], field, isTablet: true, now: 0, rand });
    const a = w.agents[0];
    expect([a.intervalSec, a.spreadSec]).toEqual([30, 5]);
    // 最初の待ちは 0〜30 秒。そのあとの待ちは、出きったときから 25〜35 秒
    expect(a.nextAppearAt!).toBeGreaterThanOrEqual(0);
    expect(a.nextAppearAt!).toBeLessThanOrEqual(30_000);
    const waits: number[] = [];
    let t = 0;
    for (let i = 0; i < 300; i += 1) {
      t = a.nextAppearAt!;
      stepWorld(w, field, t, rand);
      forceStringLeave(a);
      t += 16;
      stepWorld(w, field, t, rand);
      expect(a.phase).toBe('waiting');
      waits.push(a.nextAppearAt! - t);
    }
    expect(Math.min(...waits)).toBeGreaterThanOrEqual(25_000);
    expect(Math.max(...waits)).toBeLessThanOrEqual(35_000);
    expect(Math.min(...waits)).toBeLessThan(26_500); // 本当にばらつく
    expect(Math.max(...waits)).toBeGreaterThan(33_500);
  });

  test('AC2.1.5 範囲を超える組み合わせ（間 45・ばらつき 40）は、遊びの世界でも 30・30 に収まる（設定の範囲と同じ数を使う）', () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined); // 世界は、収めた値ごとに警告を残す（BR2.1）
    const spec = { kindId: 'string', count: 1, intervalSec: 45, spreadSec: 40, sizeScale: 1, speedScale: 1 };
    const w = createWorld({ specs: [spec], field: { width: 1024, height: 768 }, isTablet: true, now: 0, rand: seeded(3) });
    expect([w.agents[0].intervalSec, w.agents[0].spreadSec]).toEqual([INTERVAL_MAX, INTERVAL_MAX]);
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  test('AC2.1.5 設定の側でも、「間」を 30 にして「ばらつき」を足すと、ばらつきは間を超えない', () => {
    const settings = defaults(TEST_CATALOG);
    const long = apply(settings, { type: 'setInterval', kindId: 'mouse', value: 30 });
    const spread = apply(long, { type: 'setSpread', kindId: 'mouse', value: 40 }).preySetups[3];
    expect(spread).toMatchObject({ intervalSec: 30, spreadSec: 30 });
    const five = apply(long, { type: 'setSpread', kindId: 'mouse', value: 5 }).preySetups[3];
    expect(five).toMatchObject({ intervalSec: 30, spreadSec: 5 });
  });
});

// ======================================================================
// Step 10：背景の初めの値（B-37。US2.7）と、設定の名前（B-38。US2.6）
// ======================================================================

/** 本物の store（偽物は端末の保存だけ）を、設定の画面につないで開く。偽物の端末の保存に、保存の文字を先に置ける */
async function mountSettingsWith(storedTextOrNull: string | null) {
  const rig = createRig();
  const h = createHarness();
  if (storedTextOrNull !== null) await h.storage.setItem(SETTINGS_KEY_V2, storedTextOrNull);
  (rig.services as { settings: unknown }).settings = h.store;
  rig.account.setProviders(['google']);
  const rendered = await render(
    <AppStateProvider
      services={rig.services}
      speak={(t) => void rig.spoken.push(t)}
      appState={{ currentState: 'active', addEventListener: (_t, l) => rig.appState.addEventListener('change', l as never) }}
    >
      <SettingsScreen focusHandleOf={() => 3} />
    </AppStateProvider>,
  );
  await act(async () => undefined);
  await act(async () => rig.account.setView({ readStatus: 'ok', phase: 'anonymous' }));
  await flush(60);
  return { rig, h, rendered };
}

const checked = (id: string) => Boolean(screen.getByTestId(id).props.accessibilityState.checked);

describe('今井さん：設定を保存していない端末の背景は「白」。保存してある背景は変わらない（B-37。US2.7）', () => {
  test('AC2.7.3 設定を一度も保存していない端末（0.3.0 から更新した端末を含む）は、読むと背景が「白」（light）で、保存なしの印（fresh）', async () => {
    const result = await createHarness().store.loadSettings(); // 保存のキーがない
    expect(result.status).toBe('fresh');
    expect(result.settings.playPreferences.background).toBe('light');
  });

  test('AC2.7.3 同じ端末で設定の画面を開くと、背景は「白」（light）が選ばれていて、暗いは選ばれていない', async () => {
    await mountSettingsWith(null);
    expect(checked('settings-background-light')).toBe(true);
    expect(checked('settings-background-dark')).toBe(false);
  });

  test('AC2.7.1 背景を「暗い」で保存してある端末は、0.3.1 で開いても「暗い」のまま（読んだ値・設定の画面の両方）', async () => {
    const text = storedText({ play: { background: 'dark' } });
    const { result } = await loadFrom(text);
    expect(result.status).toBe('ok');
    expect(result.settings.playPreferences.background).toBe('dark');
    await mountSettingsWith(text);
    expect(checked('settings-background-dark')).toBe(true);
    expect(checked('settings-background-light')).toBe(false);
  });

  test('AC2.7.1 「暗い」を保存してある端末で、ほかの設定を保存しても、保存される背景は「暗い」のまま', async () => {
    const { h, result } = await loadFrom(storedText({ play: { background: 'dark', soundOn: true } }));
    const next = apply(result.settings, { type: 'setPlayChoice', field: 'soundOn', value: false });
    expect((await h.store.saveSettings(next)).ok).toBe(true);
    const read = await h.padded.read(SETTINGS_KEY_V2);
    if (read.status !== 'ok' || read.value === null) throw new Error('保存がない');
    expect(JSON.parse(read.value).play).toMatchObject({ background: 'dark', soundOn: false });
  });

  test('AC2.7.1 「明るい」（light）を保存してある端末も、そのまま（初めの値と同じなので、変わったことは見えないが、読み間違えない）', async () => {
    const { result } = await loadFrom(storedText({ play: { background: 'light' } }));
    expect(result.settings.playPreferences.background).toBe('light');
    expect(result.status).toBe('ok');
  });

  test('AC2.7.2 0.3.0 までに保存した設定は、そのまま読める（読み直しで変わるのは、30 秒を超えた「間」だけ）。壊れたことの知らせも出ない', async () => {
    const catalog = PREY_KINDS.map((k) => ({ id: k.id, defaultIntervalSec: k.defaultIntervalSec, defaultSpreadSec: k.defaultSpreadSec, defaultSoundId: k.defaultSoundId }));
    const prey: Record<string, Record<string, unknown>> = {};
    catalog.forEach((k, i) => {
      prey[k.id] = { selected: i % 2 === 0, count: i + 1, intervalSec: 4 + i, spreadSec: 1 + i / 2, sizeScale: 1.2, speedScale: 0.9 };
    });
    const play = { playCapMinutes: 12, absentEndSeconds: 120, boredSeconds: 60, soundOn: false, background: 'dark' };
    const h = createHarness({ catalog });
    await h.storage.setItem(SETTINGS_KEY_V2, JSON.stringify({ prey, play }));
    const result = await h.store.loadSettings();
    expect(result.status).toBe('ok');
    expect(result.notice).toBe(false);
    // v0.4.0 U1：新しい項目 cameraOn（保存にないので、知らせなしで OFF）を見込みに足した（BR8.2）。今の 5 つの値は同じ
    expect(result.settings.playPreferences).toEqual({ ...play, cameraOn: false });
    for (const s of result.settings.preySetups) {
      const stored = prey[s.kindId];
      // 0.4.0 U10：音の選び（soundId）が足された。0.3.0 までの保存には音の項目がないので、その種類の初めの音で、知らせなしに読める（上の notice＝false）
      const kind = catalog.find((k) => k.id === s.kindId);
      expect(s).toEqual({ kindId: s.kindId, ...stored, soundId: kind?.defaultSoundId });
    }
  });

  test('AC2.7.2 0.3.0 までに端末へ置いた送り前の記録も、そのまま読める', async () => {
    const records = createRecordHarness();
    const v030Record = {
      clientId: 'old-1',
      playedAt: '2026-11-30T09:15:00.000Z',
      durationMs: 91_000,
      elapsedMs: 95_000,
      cameraUsed: true,
      catDurationMs: 12_000,
      humanDurationMs: 0,
      tapCount: 7,
      hitCounts: { mouse: 3 },
      failures: 0,
      ownerUserId: 'user-a',
    };
    await records.padded.write(PENDING_KEY_V2, JSON.stringify([v030Record]), { allowMarked: true });
    await records.sync.init();
    expect(records.sync.pendingRecords()).toHaveLength(1);
    expect(records.sync.pendingRecords()[0]).toMatchObject({ clientId: 'old-1', durationMs: 91_000, tapCount: 7, hitCounts: { mouse: 3 } });
  });
});

describe('今井さん：設定の名前は「ネコも人もいなくなってから終わるまで」（B-38。US2.6）', () => {
  test('AC2.6.1 設定の画面に、新しい名前が見える文字として出る（古い名前は出ない）', async () => {
    await mountSettingsWith(null);
    expect(SETTINGS_TEXT.absentEnd).toBe('ネコも人もいなくなってから終わるまで');
    expect(screen.getByText('ネコも人もいなくなってから終わるまで')).toBeTruthy();
    expect(screen.queryByText('ネコがいなくなってから終わるまで')).toBeNull();
  });

  test('AC2.6.1 読み上げの名前も同じ（グループの名前と、選べる値ごとの名前の頭）。値は今までどおり', async () => {
    await mountSettingsWith(null);
    expect(screen.getByTestId('settings-absent-group').props.accessibilityLabel).toBe('ネコも人もいなくなってから終わるまで');
    expect(screen.getByTestId('settings-absent-30').props.accessibilityLabel).toBe('ネコも人もいなくなってから終わるまで 30秒');
    expect(screen.getByTestId('settings-absent-60').props.accessibilityLabel).toBe('ネコも人もいなくなってから終わるまで 1分');
    expect(checked('settings-absent-30')).toBe(true);
  });

  test('AC2.6.1 選べる値と、押したときの保存は、名前を変える前と同じ（中身の動きは変わらない）', async () => {
    const { h } = await mountSettingsWith(null);
    expect(ABSENT_END_OPTIONS).toEqual([30, 60, 120, 300]);
    await fireEvent.press(screen.getByTestId('settings-absent-120'));
    await flush(60);
    expect(checked('settings-absent-120')).toBe(true);
    const read = await h.padded.read(SETTINGS_KEY_V2);
    if (read.status !== 'ok' || read.value === null) throw new Error('保存がない');
    expect(JSON.parse(read.value).play.absentEndSeconds).toBe(120); // 本物の保存に、押した値が入る
  });
});

// ======================================================================
// Step 12：スクロールのバーを出さない（B-35。US2.5）
// ======================================================================

/** JSX の開きの印 `<ScrollView ...>` の、印の中の文字（中かっこの中の `=>`・`>` では閉じない） */
function openingTagsOf(source: string, names: readonly string[]): { name: string; tag: string }[] {
  const found: { name: string; tag: string }[] = [];
  for (const m of source.matchAll(new RegExp(`<(${names.join('|')})(?=[\\s>/])`, 'g'))) {
    let depth = 0;
    let i = (m.index ?? 0) + m[0].length;
    for (; i < source.length; i += 1) {
      const c = source[i];
      if (c === '{') depth += 1;
      else if (c === '}') depth -= 1;
      else if (c === '>' && depth === 0 && source[i - 1] !== '=') break;
    }
    found.push({ name: m[1], tag: source.slice(m.index ?? 0, i + 1) });
  }
  return found;
}

function sourceFilesUnder(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...sourceFilesUnder(path));
    else if (/\.tsx$/.test(entry.name)) out.push(path);
  }
  return out;
}

describe('今井さん：縦スクロールのバーを出さない（B-35。US2.5）', () => {
  const ROOT = join(__dirname, '..', '..');
  const SCROLLERS = ['ScrollView', 'FlatList', 'SectionList', 'Animated.ScrollView'] as const;

  test('AC2.5.1 画面（src/screens・app）の縦スクロールの部品は、全部 showsVerticalScrollIndicator={false}。S0・S2・S6・S7・S8・S9・「遊ぶ前に」を含む', () => {
    const files = [...sourceFilesUnder(join(ROOT, 'src', 'screens')), ...sourceFilesUnder(join(ROOT, 'app')), ...sourceFilesUnder(join(ROOT, 'src', 'ui'))];
    const hits = files.flatMap((file) => openingTagsOf(readFileSync(file, 'utf8'), SCROLLERS).map((t) => ({ file: relative(ROOT, file), ...t })));
    // 取りこぼしを見張る：画面のスクロール部品は 11 個（S0・S2・S6 の一覧・S7・S8・S9・遊ぶ前に・確かめ用の一時の画面・0.4.0 U3 の種類の一覧・0.4.0 U5 の S9b・1.0.0 U1 のライセンスの一覧〔`FlatList`〕）
    expect(hits.map((h) => h.file).sort()).toEqual(
      [
        'app/guide.tsx',
        'app/temp-check.tsx',
        'src/screens/HomeScreen.tsx',
        'src/screens/LicenseScreen.tsx',
        'src/screens/LogoutConfirmScreen.tsx',
        'src/screens/PreyOrderScreen.tsx',
        'src/screens/PreySettingsScreen.tsx',
        'src/screens/RecordsScreen.tsx',
        'src/screens/SettingsScreen.tsx',
        'src/screens/WelcomeScreen.tsx',
        'src/ui/PreyKindPicker.tsx',
      ].sort(),
    );
    for (const h of hits) expect({ file: h.file, off: /showsVerticalScrollIndicator=\{false\}/.test(h.tag) }).toEqual({ file: h.file, off: true });
  });

  test('AC2.5.1 見張りの道具は、バーの設定がない部品を見つける（設定なし・true は見つかる。false・コメントは見つけない）', () => {
    const bad = openingTagsOf('<ScrollView style={s}>\n<FlatList renderItem={(r) => r.x} data={d} />\n<ScrollView showsVerticalScrollIndicator>', SCROLLERS);
    expect(bad).toHaveLength(3);
    expect(bad.filter((b) => /showsVerticalScrollIndicator=\{false\}/.test(b.tag))).toHaveLength(0);
    const good = openingTagsOf('<ScrollView a={() => 1} showsVerticalScrollIndicator={false} b="x">', SCROLLERS);
    expect(good).toHaveLength(1);
    expect(/showsVerticalScrollIndicator=\{false\}/.test(good[0].tag)).toBe(true);
  });

  test('AC2.5.1 S9（設定）の画面を出すと、縦スクロールの部品のバーは出ない設定。スクロール自体はできる（部品は ScrollView のまま）', async () => {
    await mountSettingsWith(null);
    const scroll = screen.getByTestId('settings-scroll');
    expect(scroll.props.showsVerticalScrollIndicator).toBe(false);
    expect(scroll.props.scrollEnabled).not.toBe(false);
    expect(scroll.props.horizontal).not.toBe(true);
  });
});

function seeded(seed = 7) {
  let x = seed;
  return () => {
    x = (x * 16807) % 2147483647;
    return x / 2147483647;
  };
}

/** 紐が、体ごと画面の外に出きった形にする（`__tests__/prey/appearTiming.test.ts` と同じ作り） */
function forceStringLeave(agent: Agent): void {
  const toy = (innermostState(agent.state) as ToyAgentState).toy;
  toy.travel!.hasBeenInside = true;
  toy.startledUntil = 0;
  toy.points.forEach((p) => {
    p.x = -5_000;
    p.y = -5_000;
  });
}

// ======================================================================
// Step 14：今井さんの流れ（2 匹で遊ぶ）の遊んだ時間の数（B-14。US2.9 の AC2.9.1 の数の側。流れ全体は Step 19）
// ======================================================================

describe('今井さん：ネコが 2 匹で見ていても、メニュー・結果・記録の時間は二重にならない（B-14。AC2.9.1 の数の決め）', () => {
  const T = 7_000_000;
  const SEC = 1000;
  const LOOKING = { cat: 'looking', human: 'absent' } as const;

  test('AC2.9.1 2 匹が 20 秒見て、メニューを開き、5 秒後に終える：メニュー 20 秒 ≤ 結果 25 秒・記録も 25 秒。ネコの時間は 20 秒（40 秒にならない）', () => {
    let s = startSession(T, { playCapMinutes: 5, absentEndSeconds: 30 });
    for (let sec = 0; sec <= 20; sec += 1) {
      s = observeLook(s, T + sec * SEC, LOOKING); // 1 匹目
      s = observeLook(s, T + sec * SEC, LOOKING); // 2 匹目（同じ時刻に、同じ「見ている」が重なって届く）
    }
    s = catTouch(s, T + 10 * SEC);
    s = openMenu(s, T + 20 * SEC);
    const menuValue = elapsedAtMenuMs(s, T + 20 * SEC);
    const ended = endByOwner(s, T + 25 * SEC);
    const outcome = outcomeOf(ended);
    expect(menuValue).toBe(20 * SEC);
    expect(outcome).toMatchObject({ recorded: true, durationMs: 25 * SEC, cameraUsed: true });
    expect(outcome.recorded && outcome.catDurationMs).toBe(20 * SEC);
    expect(outcome.recorded && outcome.catDurationMs).toBeLessThan(menuValue + 1);
    expect(menuValue).toBeLessThanOrEqual(25 * SEC);
  });
});

// ======================================================================
// Step 19：流れ全体（US2.9。AC2.9.1・AC2.9.2）。本物の AccountService・RecordSync・設定の保存・画面・遊びの状態を、偽の通信・偽のカメラの上で通す
// （AC2.9.3 は、S8 の見本の偽物が要るので、`us2-imai-s8.test.tsx` にある）
// ======================================================================

describe('今井さん：ネコが 2 匹で見ている遊びの流れ全体（US2.9。AC2.9.1・AC2.9.2）', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    clearLatestResult();
    flowLook.engage();
  });
  afterEach(() => {
    flowLook.reset();
    jest.useRealTimers();
  });

  const SEC = 1000;
  const advance = async (ms: number) =>
    act(async () => {
      jest.advanceTimersByTime(ms);
    });
  const press = async (id: string) => {
    await fireEvent.press(screen.getByTestId(id));
    await act(async () => flush(60));
  };
  /** 「ネコが見ている」を、1 秒おきに、2 匹ぶん（同じ時刻に 2 回）届ける */
  const twoCatsLook = () =>
    act(async () => {
      const now = Date.now();
      lookHost.set(running('looking', 'absent', now)); // 1 匹目
      lookHost.set(running('looking', 'absent', now)); // 2 匹目（同じ時刻に、同じ「見ている」が重なって届く）
    });

  /** ホーム → 遊ぶ前に → 遊び（2 匹が 20 秒見る）→ 「α」でメニュー（20 秒）→ 5 秒 → 遊びを終える → 結果 */
  async function playWithTwoCats(h: Awaited<ReturnType<typeof anonymousDevice>>) {
    // U4：カメラを使う遊び。設定のカメラが ON の端末（初めは OFF で、1〜10 回目はカメラを使わない）
    const flow = createFlow({ account: h, settings: await cameraOnSettings() });
    await mountFlow(flow);
    await press('home-play');
    await press('guide-start-button');
    expect(currentPath()).toBe('/play');
    await twoCatsLook();
    await drawStroke(screen.getByTestId('play-field'), lineStroke(), 1);
    for (let i = 0; i < 20; i += 1) {
      await advance(SEC);
      await twoCatsLook();
    }
    await drawStroke(screen.getByTestId('play-field'), alphaStroke(), 2);
    const menuText = screen.getByTestId('owner-menu-played-time');
    expect(menuText).toHaveTextContent('遊んだ時間 20秒');
    for (let i = 0; i < 5; i += 1) {
      await advance(SEC);
      await twoCatsLook();
    }
    await press('owner-menu-end-button');
    expect(currentPath()).toBe('/result');
    return { flow, menuValueText: menuText.props.accessibilityLabel as string };
  }

  test('AC2.9.1 2 匹のネコが同時に見ている遊び（20 秒見て、メニュー、5 秒後に終える）：メニューは 20 秒・結果は 25 秒・記録も 25 秒。ネコの時間は二重に数えない（実際の 2 匹の映り方は実機が要る）', async () => {
    const h = await anonymousDevice();
    serveInsertedRecords(h); // 通信あり：送った記録は、サーバーの一覧に出る
    const { menuValueText } = await playWithTwoCats(h);

    expect(menuValueText).toBe('遊んだ時間 20秒');
    // 結果の画面：大きい数字は始めてから終わるまで（25 秒）。ネコの時間も 25 秒以内（2 匹ぶんの 50 秒にならない）
    expect(screen.getByTestId('result-time')).toHaveTextContent('25秒');
    expect(screen.getByTestId('result-time').props.accessibilityLabel).toBe('遊んだ時間 25秒');
    const result = getLatestResult();
    expect(result).toMatchObject({ recorded: true, endReason: 'owner', record: { durationMs: 25 * SEC, elapsedMs: 25 * SEC, cameraUsed: true } });
    const record = result?.recorded ? result.record : undefined;
    expect(record!.catDurationMs).toBeGreaterThan(0);
    expect(record!.catDurationMs).toBeLessThanOrEqual(25 * SEC);
    expect(screen.getByTestId('result-cat-duration')).toHaveTextContent(/^ネコ：\d+秒$/);
    // メニューの値（20 秒）と結果の値（25 秒）の差は、開いていた時間（5 秒）以内
    expect(25 * SEC - 20 * SEC).toBeLessThanOrEqual(10 * SEC);

    // 結果の「α」でホームへ → 記録の画面：サーバーの一覧に、25 秒の 1 行が出る
    await drawStroke(screen.getByTestId('result-screen'), alphaStroke(), 3);
    await act(async () => flush(60));
    await press('home-records');
    await act(async () => flush(60));
    const rows = screen.getAllByTestId(/^records-item-/);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toHaveTextContent(/25秒/); // 行の文字は、日付・遊んだ時間・内わけが 1 つにつながる
    expect(h.table.inserts).toHaveLength(1);
    expect(h.table.inserts[0]).toMatchObject({ duration_ms: 25 * SEC, camera_used: true });
    expect(h.table.inserts[0].cat_duration_ms).toBeLessThanOrEqual(25 * SEC);
  });

  test('AC2.9.2 通信がなくても遊びは止まらず、結果と記録に時間が出る。記録は端末に置いたままで、通信が戻ると送られる（自動の側だけ。本物のサーバー・通信の復帰は実機が要る）', async () => {
    const h = await anonymousDevice();
    h.table.onInsert = () => ({ type: 'no_reply' }); // 通信がない
    const { flow } = await playWithTwoCats(h);

    expect(screen.getByTestId('result-time')).toHaveTextContent('25秒'); // 止まらず、結果が出る
    const result = getLatestResult();
    const clientId = result?.recorded ? result.record.clientId : '';
    expect(clientId).not.toBe('');
    expect(h.records.pendingRecords().map((r) => r.clientId)).toEqual([clientId]); // 端末に置いたまま
    expect(h.records.recordState(clientId)).not.toBe('sent');
    expect(mockRouter.replace).toHaveBeenCalledWith('/result');

    // 結果の「α」でホームへ → 記録の画面：端末の記録の 1 行が出る（まだ送っていない）
    await drawStroke(screen.getByTestId('result-screen'), alphaStroke(), 3);
    await act(async () => flush(60));
    await press('home-records');
    await act(async () => flush(60));
    expect(screen.getAllByTestId(/^records-item-/)).toHaveLength(1);

    // 通信が戻る：送られて、端末に置いた記録がなくなり、サーバーの側に 1 件ある
    serveInsertedRecords(h);
    await act(async () => flow.rig.net.setOnline(false));
    await act(async () => flow.rig.net.setOnline(true));
    await act(async () => flush(80));
    expect(h.records.pendingRecords()).toHaveLength(0);
    expect(h.records.recordState(clientId)).toBe('sent');
    expect(h.table.server.map((r) => r.clientId)).toEqual([clientId]);
    expect(h.table.inserts.filter((row) => row.client_id === clientId).length).toBeGreaterThanOrEqual(2); // 1 回目は返事なし・2 回目で届いた
  });
});

// ======================================================================
// Step 8：iPad で、遊びの間の向きの固定を邪魔しない設定（B-11。US2.8。AC2.8.1。自動の側だけ。実機（本物）が要る）
// 偽物が見せられるのは、設定ファイルの値だけ。本物の iPad が、この設定で向きを保つかは、見えない
// ======================================================================
describe('今井さん：iPad の設定が、遊びの間の向きの固定を邪魔しない（B-11。US2.8）', () => {
  const appJson = JSON.parse(readFileSync(join(__dirname, '..', '..', 'app.json'), 'utf8')) as {
    expo: { orientation: string; ios: { supportsTablet: boolean; requireFullScreen: boolean } };
  };

  test('AC2.8.1 iPad は全画面で使う（requireFullScreen が true。窓の大きさが変わる使い方だと、OS が向きの固定を「好み」にして断りうる）', () => {
    expect(appJson.expo.ios.requireFullScreen).toBe(true);
    expect(appJson.expo.ios.supportsTablet).toBe(true);
  });

  test('AC2.8.1 設定ファイルの向きは「default」（全部の向きを許す）。固定は、遊びの画面が、始めた向きで頼む', () => {
    expect(appJson.expo.orientation).toBe('default');
  });

  test('AC2.8.1 リリースの確かめ（checkOrientation）は、この設定を通し、全画面でない設定は落とす', () => {
    expect(checkOrientation(appJson)).toEqual([]);
    const windowed = { expo: { ...appJson.expo, ios: { ...appJson.expo.ios, requireFullScreen: false } } };
    expect(checkOrientation(windowed).map((i) => i.message).join('')).toContain('requireFullScreen');
  });
});
