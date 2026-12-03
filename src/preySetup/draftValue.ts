/**
 * U9 下書きと見本の値（LC9。PD7・SD4）。純粋。
 * スライダーを指で動かしている間の値（下書き）は画面だけが持つ。`base` は動かし始めたときの設定の値。
 * 設定の値が `base` のままのときだけ、下書きを見せる。`onChange`（指を離したときの 1 回）で下書きを消す。
 */
export type Draft = { base: number; value: number } | null;

export function shownValue(settingsValue: number, draft: Draft): number {
  return draft !== null && Object.is(draft.base, settingsValue) ? draft.value : settingsValue;
}

/** 動かしている途中の値を下書きにする（動かし始めの `base` は、続けて動かしている間は変えない） */
export function nextDraft(prev: Draft, settingsValue: number, value: number): Draft {
  return { base: prev !== null && Object.is(prev.base, settingsValue) ? prev.base : settingsValue, value };
}

/** 指を離した・取り消した・読み上げで 1 段変えた（`onChange`）あとは、下書きを持たない */
export function clearedDraft(): Draft {
  return null;
}
