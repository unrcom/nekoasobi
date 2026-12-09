/**
 * 決まりの関数（LC1。BR1.3・BR2〜BR5・BR7・BR11.1・BR13）。純粋：保存・時計・乱数・ログに触れない（SD11）。
 * おかしな値（数でない・NaN・無限・知らない種類の id）を受け取っても、投げず・変えず・理由を返す（SD8）。
 * check は、画面が押す前にボタンを押せなくするため。apply は、押したときに使い、中で同じ check をする。
 * 押せないときは、受け取った settings をそのまま（同じ参照で）返す。
 *
 * v0.4.0 U1 で、次を足した（古い check・apply の場合・applyPreset・resetKind・toPlayInput は、変えていない。BR8.1）：
 *   順番の段の操作 7 つ（BR1.7）：addStep・removeStep・moveStepUp・moveStepDown・setStepKind・stepStepCount・setStepSeconds。
 *     段は位置（0 から）で指す（BR1.3）。押せない理由は 5 つだけ：step_full・step_not_found・at_edge・unknown_kind・invalid_value。
 *     理由の決め方（私の案）：種類を渡す操作は、位置→種類の順に見る。足す操作は、種類→段の数の順に見る
 *   カメラ（setCameraOn。BR6.1・BR6.3）・回数を 1 足す（addPlayCount。上限 99,999 は at_max。BR5.3）・印を付ける（setLegacyMark。BR5.4）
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
  PLAY_COUNT_MAX,
  PREY_ORDER_MAX,
  PRESET_V0_KIND_IDS,
  SCALE_MAX,
  SCALE_MIN,
  SCALE_STEP,
  SECONDS_STEP,
  STEP_COUNT_MAX,
  STEP_COUNT_MIN,
  TOTAL_MAX,
} from './constants';
import { defaultPreySetup } from './defaults';
import { defaultPreyStep, snapStepSeconds } from './order';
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
  PreyStep,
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

/** 位置が、順番の中（0 以上・段の数より小さい整数）か。小数・NaN・数でないものは、順番の外（BR1.3） */
function hasStep(settings: DeviceSettings, position: unknown): position is number {
  return typeof position === 'number' && Number.isInteger(position) && position >= 0 && position < settings.preyOrder.length;
}

function replaceOrder(settings: DeviceSettings, preyOrder: readonly PreyStep[]): DeviceSettings {
  return { ...settings, preyOrder };
}

function replaceStepAt(settings: DeviceSettings, position: number, patch: Partial<PreyStep>): DeviceSettings {
  return replaceOrder(
    settings,
    settings.preyOrder.map((s, i) => (i === position ? { ...s, ...patch } : s)),
  );
}

/** 位置の 2 つの段を入れかえる（位置は、呼ぶ側が順番の中だと確かめたもの） */
function swapSteps(settings: DeviceSettings, a: number, b: number): DeviceSettings {
  const next = [...settings.preyOrder];
  [next[a], next[b]] = [next[b], next[a]];
  return replaceOrder(settings, next);
}

/** 押せるか・変えられるかの答え（BR2.2〜BR4.4・BR13.1。SD8） */
export function check(settings: DeviceSettings, change: Change): ChangeCheck {
  switch (change.type) {
    // ---- 順番の段の操作（BR1.1〜BR1.4・BR1.7・BR1.8）----
    case 'addStep': {
      if (!setupOf(settings, change.kindId)) return refuse('unknown_kind');
      return settings.preyOrder.length >= PREY_ORDER_MAX ? refuse('step_full') : ALLOWED;
    }
    case 'removeStep':
      return hasStep(settings, change.position) ? ALLOWED : refuse('step_not_found');
    case 'moveStepUp': {
      if (!hasStep(settings, change.position)) return refuse('step_not_found');
      return change.position === 0 ? refuse('at_edge') : ALLOWED;
    }
    case 'moveStepDown': {
      if (!hasStep(settings, change.position)) return refuse('step_not_found');
      return change.position === settings.preyOrder.length - 1 ? refuse('at_edge') : ALLOWED;
    }
    case 'setStepKind': {
      if (!hasStep(settings, change.position)) return refuse('step_not_found');
      return setupOf(settings, change.kindId) ? ALLOWED : refuse('unknown_kind');
    }
    case 'stepStepCount': {
      if (!hasStep(settings, change.position)) return refuse('step_not_found');
      if (change.delta !== 1 && change.delta !== -1) return refuse('invalid_value');
      const count = settings.preyOrder[change.position].count;
      if (change.delta === -1) return count <= STEP_COUNT_MIN ? refuse('at_edge') : ALLOWED;
      return count >= STEP_COUNT_MAX ? refuse('at_edge') : ALLOWED;
    }
    case 'setStepSeconds': {
      if (!hasStep(settings, change.position)) return refuse('step_not_found');
      return isFiniteNumber(change.value) ? ALLOWED : refuse('invalid_value');
    }
    // ---- カメラ・回数・印（BR5.3・BR5.4・BR6.1）----
    case 'setCameraOn':
      return typeof change.value === 'boolean' ? ALLOWED : refuse('invalid_value');
    case 'addPlayCount':
      return settings.cameraInvitation.playCount >= PLAY_COUNT_MAX ? refuse('at_max') : ALLOWED;
    case 'setLegacyMark':
      // 書けるのは「そう」「そうでない」だけ。「まだ決めていない」は、操作では戻せない（BR5.4）
      return change.value === 'legacy' || change.value === 'new' ? ALLOWED : refuse('invalid_value');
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
    case 'addStep':
      return replaceOrder(settings, [...settings.preyOrder, defaultPreyStep(change.kindId)]); // 末尾に、匹数 1・30 秒の段（BR1.8）
    case 'removeStep':
      return replaceOrder(
        settings,
        settings.preyOrder.filter((_, i) => i !== change.position), // 残りの位置は、詰まる
      );
    case 'moveStepUp':
      return swapSteps(settings, change.position - 1, change.position);
    case 'moveStepDown':
      return swapSteps(settings, change.position, change.position + 1);
    case 'setStepKind':
      return replaceStepAt(settings, change.position, { kindId: change.kindId }); // 種類だけを変える。匹数・時間は変えない
    case 'stepStepCount':
      return replaceStepAt(settings, change.position, { count: settings.preyOrder[change.position].count + change.delta });
    case 'setStepSeconds':
      return replaceStepAt(settings, change.position, { displaySeconds: snapStepSeconds(change.value) });
    case 'setCameraOn':
      return replacePlay(settings, { cameraOn: change.value as boolean }); // カメラの値だけを変える。回数と印は変えない（BR6.3）
    case 'addPlayCount':
      return { ...settings, cameraInvitation: { ...settings.cameraInvitation, playCount: settings.cameraInvitation.playCount + 1 } };
    case 'setLegacyMark':
      return { ...settings, cameraInvitation: { ...settings.cameraInvitation, legacyCameraUserMark: change.value } };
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
