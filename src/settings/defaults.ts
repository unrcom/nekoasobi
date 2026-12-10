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
import { defaultCameraInvitation } from './invitation';
import { defaultPreyOrder } from './order';
import { snapToStep } from './snap';
import type { Catalog, CatalogKind, DeviceSettings, PlayPreferences, PreySetup } from './types';

/**
 * 1 つの種類の初めの値：「✓」・1 匹・PreyCatalog の間とばらつき・1 倍（範囲と刻みに収める）・PreyCatalog の初めの音（0.4.0 U10。BR2.2）。
 * 初めの音は、一覧にあるかを、ここでは確かめない（種類の定義を作るとき `defaultMainSound` が確かめる。試験も見張る）
 */
export function defaultPreySetup(kind: CatalogKind): PreySetup {
  const intervalSec = snapToStep(kind.defaultIntervalSec, INTERVAL_MIN, INTERVAL_MAX, SECONDS_STEP);
  const spreadSec = snapToStep(kind.defaultSpreadSec, 0, intervalSec, SECONDS_STEP);
  return { kindId: kind.id, selected: true, count: 1, intervalSec, spreadSec, sizeScale: 1, speedScale: 1, soundId: kind.defaultSoundId };
}

/**
 * 遊びの設定の初めの値（上限 5 分・いなくなってから 30 秒・飽き 10 秒・音オン・背景は白）。
 * 背景は、v0.2〜0.3.0 までは「暗い」だったが、0.3.1 で「白」（`'light'`）にした（B-37・FR4.7）。
 * 効くのは、設定の保存がない端末だけ。保存してある背景（「暗い」を含む）は、読むときにそのまま使い、変えない（AC2.7.1）。
 */
export function defaultPlayPreferences(): PlayPreferences {
  return {
    playCapMinutes: PLAY_CAP_DEFAULT,
    absentEndSeconds: ABSENT_END_DEFAULT,
    boredSeconds: BORED_DEFAULT,
    soundOn: true,
    background: 'light',
    cameraOn: false, // カメラは初め OFF（BR6.1。FD-Q5）
  };
}

/** 初めの値（BR4.9）：順番＝カタログの全種類を 1 段ずつ（各 1 匹・30 秒）・カメラ OFF・回数 0・印「まだ決めていない」 */
export function defaults(catalog: Catalog): DeviceSettings {
  return {
    preySetups: catalog.map(defaultPreySetup),
    preyOrder: defaultPreyOrder(catalog),
    playPreferences: defaultPlayPreferences(),
    cameraInvitation: defaultCameraInvitation(),
  };
}
