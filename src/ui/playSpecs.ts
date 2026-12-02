/**
 * 遊びの画面が世界に渡す「出し方」（PreySpawnSpec）を、今の設定から作る。
 * U8（遊び）ができるまでの渡し方：数は今の設定の「種類ごとの数」、間とばらつきは PreyCatalog の初めの値（BR8.1）、倍率は 1。
 * U8 が獲物ごとの設定（間・ばらつき・大きさ・速さ）から作る形にかえるとき、このファイルごと置きかえる。
 */
import { countOf, type PreyCounts } from '../prey/mix';
import { PREY_KINDS } from '../prey/kinds';
import type { PreySpawnSpec } from '../prey/types';
import type { Background, DeviceSettings, PlayCapMinutes } from '../settings';

/** 遊びの画面が読む値（今の遊びの画面が使う形）。U3 の設定（`DeviceSettings`）から `playSettingsOf` で作る */
export type PlaySettingsForPlay = {
  /** 触られないまま終わるまでの秒数（U3 の `absentEndSeconds`。v0.2 の `idleSeconds` と同じ意味。BR10.7） */
  idleSeconds: number;
  playCapMinutes: PlayCapMinutes;
  boredSeconds: number;
  soundOn: boolean;
  background: Background;
  /** 「✓」の種類の、種類ごとの数。✓のない種類は 0 匹 */
  preyCounts: PreyCounts;
};

/**
 * U3 の設定から、今の遊びの画面が読む値を作る（B7 の仮のつなぎ。NFR10.4）。
 * 見分けの途切れを数える秒数（`lookGraceSeconds`）は U3 が持たなくなったので渡さず、遊びの既定（60 秒）のまま。
 * 間・ばらつき・大きさ・速さは、今の渡し方（`specsOfCounts`）のとおり使わない。U8 が `toPlayInput` から作る形に置きかえる。
 */
export function playSettingsOf(settings: DeviceSettings): PlaySettingsForPlay {
  const preyCounts: Record<string, number> = {};
  for (const setup of settings.preySetups) {
    if (setup.selected && setup.count > 0) preyCounts[setup.kindId] = setup.count;
  }
  const { playCapMinutes, absentEndSeconds, boredSeconds, soundOn, background } = settings.playPreferences;
  return { idleSeconds: absentEndSeconds, playCapMinutes, boredSeconds, soundOn, background, preyCounts };
}

/** 種類の一覧の順に、数が 1 匹以上の種類だけの出し方を作る。 */
export function specsOfCounts(counts: PreyCounts): PreySpawnSpec[] {
  return PREY_KINDS.flatMap((kind) => {
    const count = countOf(counts, kind.id);
    if (count <= 0) return [];
    return [
      {
        kindId: kind.id,
        count,
        intervalSec: kind.defaultIntervalSec,
        spreadSec: kind.defaultSpreadSec,
        sizeScale: 1,
        speedScale: 1,
      },
    ];
  });
}
