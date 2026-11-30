/**
 * 決まりの関数（LC1。BR1.3・BR2〜BR5・BR7・BR11.1・BR13）。純粋：保存・時計・乱数・ログに触れない（SD11）。
 * おかしな値（数でない・NaN・無限・知らない種類の id）を受け取っても、投げず・変えず・理由を返す（SD8）。
 * check は、画面が押す前にボタンを押せなくするため。apply は、押したときに使い、中で同じ check をする。
 * 押せないときは、受け取った settings をそのまま（同じ参照で）返す。
 */
import { scaleDownTo50, totalOf as totalOfSettings } from './countMath';
import {
  ABSENT_END_OPTIONS,
  BACKGROUND_OPTIONS,
  BORED_OPTIONS,
  COUNT_MAX,
  COUNT_MIN,
  INTERVAL_MAX,
  INTERVAL_MIN,
  PLAY_CAP_MAX,
  PLAY_CAP_MIN,
  PRESET_V0_KIND_IDS,
  SCALE_MAX,
  SCALE_MIN,
  SCALE_STEP,
  SECONDS_STEP,
  TOTAL_MAX,
} from './constants';
import { defaultPreySetup } from './defaults';
import { isFiniteNumber, snapToStep } from './snap';
import type {
  Catalog,
  Change,
  ChangeCheck,
  ChangeReason,
  CountPresetId,
  DeviceSettings,
  PlayInput,
  PlayPreferences,
  PreySetup,
} from './types';

export { totalOfSettings as totalOf };

const ALLOWED: ChangeCheck = Object.freeze({ allowed: true, reason: 'none' });

function refuse(reason: ChangeReason): ChangeCheck {
  return { allowed: false, reason };
}

/** 種類の id から設定を引く。ない id（`__proto__` など）は undefined（SD8：自分のキーだけを見る） */
function setupOf(settings: DeviceSettings, kindId: unknown): PreySetup | undefined {
  if (typeof kindId !== 'string') return undefined;
  return settings.preySetups.find((s) => s.kindId === kindId);
}

function replaceSetup(settings: DeviceSettings, kindId: string, patch: Partial<PreySetup>): DeviceSettings {
  return {
    ...settings,
    preySetups: settings.preySetups.map((s) => (s.kindId === kindId ? { ...s, ...patch } : s)),
  };
}

function replacePlay(settings: DeviceSettings, patch: Partial<PlayPreferences>): DeviceSettings {
  return { ...settings, playPreferences: { ...settings.playPreferences, ...patch } };
}

function isOption<T extends number>(value: unknown, options: readonly T[]): value is T {
  return typeof value === 'number' && (options as readonly number[]).includes(value);
}

/** 押せるか・変えられるかの答え（BR2.2〜BR4.4・BR13.1。SD8） */
export function check(settings: DeviceSettings, change: Change): ChangeCheck {
  switch (change.type) {
    case 'toggleSelected': {
      const setup = setupOf(settings, change.kindId);
      if (!setup) return refuse('unknown_kind');
      if (setup.selected) {
        // 外す：最後の 1 つは外せない（BR2.3）
        const selectedCount = settings.preySetups.filter((s) => s.selected).length;
        return selectedCount <= 1 ? refuse('last_one') : ALLOWED;
      }
      // 付ける：合計が 50 を超えるなら付けられない（BR2.2）
      return totalOfSettings(settings) + setup.count > TOTAL_MAX ? refuse('total_over') : ALLOWED;
    }
    case 'stepCount': {
      const setup = setupOf(settings, change.kindId);
      if (!setup) return refuse('unknown_kind');
      if (change.delta !== 1 && change.delta !== -1) return refuse('invalid_value');
      if (change.delta === -1) return setup.count <= COUNT_MIN ? refuse('at_min') : ALLOWED;
      if (setup.count >= COUNT_MAX) return refuse('at_max');
      // 「✓」の獲物だけが合計に入る（BR2.4・BR3.3）
      if (setup.selected && totalOfSettings(settings) >= TOTAL_MAX) return refuse('total_full');
      return ALLOWED;
    }
    case 'setInterval':
    case 'setSize':
    case 'setSpeed': {
      if (!setupOf(settings, change.kindId)) return refuse('unknown_kind');
      return isFiniteNumber(change.value) ? ALLOWED : refuse('invalid_value');
    }
    case 'setSpread': {
      const setup = setupOf(settings, change.kindId);
      if (!setup) return refuse('unknown_kind');
      if (!isFiniteNumber(change.value)) return refuse('invalid_value');
      return setup.intervalSec <= 0 ? refuse('interval_zero') : ALLOWED;
    }
    case 'stepPlayCap': {
      if (change.delta !== 1 && change.delta !== -1) return refuse('invalid_value');
      const cap = settings.playPreferences.playCapMinutes;
      if (cap === 'unlimited') return change.delta === 1 ? refuse('at_max') : ALLOWED;
      if (change.delta === -1) return cap <= PLAY_CAP_MIN ? refuse('at_min') : ALLOWED;
      return ALLOWED;
    }
    case 'setPlayChoice': {
      switch (change.field) {
        case 'absentEndSeconds':
          return isOption(change.value, ABSENT_END_OPTIONS) ? ALLOWED : refuse('invalid_value');
        case 'boredSeconds':
          return isOption(change.value, BORED_OPTIONS) ? ALLOWED : refuse('invalid_value');
        case 'soundOn':
          return typeof change.value === 'boolean' ? ALLOWED : refuse('invalid_value');
        case 'background':
          return (BACKGROUND_OPTIONS as readonly unknown[]).includes(change.value) ? ALLOWED : refuse('invalid_value');
        default:
          return refuse('invalid_value');
      }
    }
    default:
      return refuse('invalid_value');
  }
}

/** 変更を当てる。押せないとき（check が allowed = false）は、同じ settings をそのまま返す。 */
export function apply(settings: DeviceSettings, change: Change): DeviceSettings {
  if (!check(settings, change).allowed) return settings;
  switch (change.type) {
    case 'toggleSelected': {
      const setup = setupOf(settings, change.kindId) as PreySetup;
      return replaceSetup(settings, setup.kindId, { selected: !setup.selected });
    }
    case 'stepCount': {
      const setup = setupOf(settings, change.kindId) as PreySetup;
      return replaceSetup(settings, setup.kindId, { count: setup.count + change.delta });
    }
    case 'setInterval': {
      const setup = setupOf(settings, change.kindId) as PreySetup;
      const intervalSec = snapToStep(change.value as number, INTERVAL_MIN, INTERVAL_MAX, SECONDS_STEP);
      // 間を短くしたら、ばらつきを下げる。長くしても戻さない（BR4.3）
      return replaceSetup(settings, setup.kindId, { intervalSec, spreadSec: Math.min(setup.spreadSec, intervalSec) });
    }
    case 'setSpread': {
      const setup = setupOf(settings, change.kindId) as PreySetup;
      return replaceSetup(settings, setup.kindId, {
        spreadSec: snapToStep(change.value as number, 0, setup.intervalSec, SECONDS_STEP),
      });
    }
    case 'setSize': {
      const setup = setupOf(settings, change.kindId) as PreySetup;
      return replaceSetup(settings, setup.kindId, { sizeScale: snapToStep(change.value as number, SCALE_MIN, SCALE_MAX, SCALE_STEP) });
    }
    case 'setSpeed': {
      const setup = setupOf(settings, change.kindId) as PreySetup;
      return replaceSetup(settings, setup.kindId, { speedScale: snapToStep(change.value as number, SCALE_MIN, SCALE_MAX, SCALE_STEP) });
    }
    case 'stepPlayCap': {
      const cap = settings.playPreferences.playCapMinutes;
      if (cap === 'unlimited') return replacePlay(settings, { playCapMinutes: PLAY_CAP_MAX }); // 上限なしで「−」は 120 分（BR13.1）
      if (change.delta === 1) return replacePlay(settings, { playCapMinutes: cap >= PLAY_CAP_MAX ? 'unlimited' : cap + 1 });
      return replacePlay(settings, { playCapMinutes: cap - 1 });
    }
    case 'setPlayChoice':
      return replacePlay(settings, { [change.field]: change.value } as Partial<PlayPreferences>);
    default:
      return settings;
  }
}

/** S8 の「初めの値に戻す」：数・間・ばらつき・大きさ・速さの 5 つだけ。「✓」は変えない（BR1.3） */
export function resetKind(settings: DeviceSettings, kindId: string, catalog: Catalog): DeviceSettings {
  if (!setupOf(settings, kindId)) return settings;
  const kind = catalog.find((k) => k.id === kindId);
  if (!kind) return settings;
  const fresh = defaultPreySetup(kind);
  return replaceSetup(settings, kindId, {
    count: fresh.count,
    intervalSec: fresh.intervalSec,
    spreadSec: fresh.spreadSec,
    sizeScale: fresh.sizeScale,
    speedScale: fresh.speedScale,
  });
}

/** 確かめ用のまとめて選ぶボタン（FR4.4。BR7.1〜BR7.4）。「✓」と数だけを変え、間・ばらつき・大きさ・速さは変えない。 */
export function applyPreset(settings: DeviceSettings, presetId: CountPresetId): DeviceSettings {
  if (presetId === 'v0') {
    // v0.0.0 と同じ：紐・しっぽ・じゃらし・ネズミを「✓」・1 匹。ほかは「✓」なし（数はそのまま）
    return {
      ...settings,
      preySetups: settings.preySetups.map((s) =>
        PRESET_V0_KIND_IDS.includes(s.kindId) ? { ...s, selected: true, count: 1 } : { ...s, selected: false },
      ),
    };
  }
  if (presetId === 'each6' || presetId === 'each10') {
    const each = presetId === 'each6' ? 6 : 10;
    const all: DeviceSettings = { ...settings, preySetups: settings.preySetups.map((s) => ({ ...s, selected: true, count: each })) };
    return presetId === 'each6' ? all : scaleDownTo50(all).settings;
  }
  return settings;
}

/** 遊びに渡す、「✓」の獲物の出し方の並び（PreyCatalog の並び順。BR11.1。FR4.2） */
export function toPlayInput(settings: DeviceSettings): PlayInput {
  return {
    items: settings.preySetups
      .filter((s) => s.selected)
      .map((s) => ({
        kindId: s.kindId,
        count: s.count,
        intervalSec: s.intervalSec,
        spreadSec: s.spreadSec,
        sizeScale: s.sizeScale,
        speedScale: s.speedScale,
      })),
  };
}
