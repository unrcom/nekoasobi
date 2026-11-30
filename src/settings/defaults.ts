/**
 * 初めの値（FR6.1。BR1.1・BR1.2・BR9.1）。保存に触れず、時計も乱数も使わない。
 * 種類の id・並び・初めの間とばらつきは、PreyCatalog（引数 catalog）から読む。名前は使わない。
 */
import {
  ABSENT_END_DEFAULT,
  BORED_DEFAULT,
  INTERVAL_MAX,
  INTERVAL_MIN,
  PLAY_CAP_DEFAULT,
  SECONDS_STEP,
} from './constants';
import { snapToStep } from './snap';
import type { Catalog, CatalogKind, DeviceSettings, PlayPreferences, PreySetup } from './types';

/** 1 つの種類の初めの値：「✓」・1 匹・PreyCatalog の間とばらつき・1 倍（範囲と刻みに収める） */
export function defaultPreySetup(kind: CatalogKind): PreySetup {
  const intervalSec = snapToStep(kind.defaultIntervalSec, INTERVAL_MIN, INTERVAL_MAX, SECONDS_STEP);
  const spreadSec = snapToStep(kind.defaultSpreadSec, 0, intervalSec, SECONDS_STEP);
  return { kindId: kind.id, selected: true, count: 1, intervalSec, spreadSec, sizeScale: 1, speedScale: 1 };
}

/** 遊びの設定の初めの値は、v0.2 と同じ（上限 5 分・いなくなってから 30 秒・飽き 10 秒・音オン・暗い） */
export function defaultPlayPreferences(): PlayPreferences {
  return {
    playCapMinutes: PLAY_CAP_DEFAULT,
    absentEndSeconds: ABSENT_END_DEFAULT,
    boredSeconds: BORED_DEFAULT,
    soundOn: true,
    background: 'dark',
  };
}

export function defaults(catalog: Catalog): DeviceSettings {
  return {
    preySetups: catalog.map(defaultPreySetup),
    playPreferences: defaultPlayPreferences(),
  };
}
