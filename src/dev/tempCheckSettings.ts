/**
 * 確かめ画面（`app/temp-check.tsx`）の「最長を書く」「最短を書く」の設定の見本（U4：本当の最長・最短。BR9.2）。1.0.0 の U1 で、`app/temp-check.tsx` から、ここへ分けた（FR4.1）。
 * 設定の保存を書き換える確かめ（`src/dev/TempCheckDanger.tsx`）だけが使う。`src/dev/` は、開発用（`__DEV__`）か、診断あり（`EXPO_PUBLIC_ORIENTATION_PROBE=1`）のときだけ読み込む（配るビルドには入れない）。
 */
import { PREY_KINDS } from '../prey/kinds';
import { defaults, type DeviceSettings } from '../settings';

/**
 * 保存の文字がいちばん長くなる設定（U4：本当の最長。BR9.2）：順番は 14 段（各 5 匹・各 120 秒）・回数は上限（99,999）・印「そう」・カメラ ON。
 * 種類ごとの設定は、間 30・ばらつき 30・2 倍・遊びの設定は最長の値（古い項目 selected・count は、0.3.1 の保存を読み替える道のために残る）。
 */
export function longestSettings(): DeviceSettings {
  const base = defaults(PREY_KINDS);
  return {
    ...base,
    preySetups: base.preySetups.map((s, i) => ({ ...s, selected: i < 2, count: 20, intervalSec: 30, spreadSec: 30, sizeScale: 2, speedScale: 2 })),
    preyOrder: Array.from({ length: 14 }, (_, i) => ({ kindId: PREY_KINDS[i % PREY_KINDS.length].id, count: 5, displaySeconds: 120 })),
    playPreferences: { playCapMinutes: 120, absentEndSeconds: 300, boredSeconds: 120, soundOn: false, background: 'light', cameraOn: true },
    cameraInvitation: { playCount: 99999, legacyCameraUserMark: 'legacy' },
  };
}

/** 保存の文字がいちばん短くなる設定（U4：本当の最短。BR9.2）：順番は空・回数 0・印「まだ決めていない」・カメラ OFF（縮むときの確かめ） */
export function shortestSettings(): DeviceSettings {
  const base = defaults(PREY_KINDS);
  return {
    ...base,
    preySetups: base.preySetups.map((s) => ({ ...s, count: 1, intervalSec: 0, spreadSec: 0, sizeScale: 0.5, speedScale: 0.5 })),
    preyOrder: [],
    playPreferences: { playCapMinutes: 1, absentEndSeconds: 30, boredSeconds: 10, soundOn: true, background: 'dark', cameraOn: false },
    cameraInvitation: { playCount: 0, legacyCameraUserMark: 'unmarked' },
  };
}
