/**
 * U9 境目の関数（LC8。SD3・SD4・SD5）。純粋：保存・時計・ログに触れない。
 * - 道で受け取った種類を確かめる（`parseKindParam`。`Set` に入っているかだけで見る）
 * - 保存の失敗の項目の名前「種類.項目」を作り・読む（`fieldKey`・`parseSaveField`。Q-B=A：型は U9 が持つ）
 * - スライダーの範囲と刻み（`SLIDER_SPECS`。数は U3 の定数を読む。U3 の `apply` と食い違えば UT-04 (e) が落ちる）
 * - 読み込んだ設定の大きさ・速さを、U3 の決まりに通して直す（`repairedScales`。保存は頼まない。SD4）
 */
import { apply, check, resetKind } from '../settings';
import {
  INTERVAL_MAX,
  INTERVAL_MIN,
  SCALE_MAX,
  SCALE_MIN,
  SCALE_STEP,
  SECONDS_STEP,
} from '../settings/constants';
import type { Catalog, Change, DeviceSettings, PreySetup } from '../settings/types';
import { PREY_KIND_IDS } from '../prey/kinds';

/**
 * S8 の項目（保存を頼むときの名前の後ろ）。7 種類 × 6 項目 = 42 の組。
 * 「同時に出る数」（`count`）は、U3 で S8 の行がなくなった（数は順番の段が持つ。BR2.2）ので、ここから外した。
 * 'sound'（音の選び）は、0.4.0 U10 で足した（BR5.1）。保存の失敗の文（M22）が、「音」の行の下に出る。
 */
export const PREY_ITEMS = ['interval', 'spread', 'size', 'speed', 'sound', 'reset'] as const;
export type PreyItem = (typeof PREY_ITEMS)[number];

/** U7 の `saveError(S8)` が返す、保存に失敗した項目の名前（`updateSettings` の `field` と同じ文字）。`string` に代入できる */
export type PreySettingField = `${string}.${PreyItem}`;

const KIND_SET: ReadonlySet<string> = new Set(PREY_KIND_IDS);
const ITEM_SET: ReadonlySet<string> = new Set(PREY_ITEMS);

/** 種類の id の集合に入っているか（`in`・`obj[key]` は使わない。`__proto__` などは偽） */
export function isKnownKind(value: unknown): value is string {
  return typeof value === 'string' && KIND_SET.has(value);
}

/**
 * 道の引数（文字・文字の並び・ない、のどれにもなる）を、種類の id にする。
 * 文字 1 つのときだけ見る。並び・ない・空・数・オブジェクトは null。前後の空白・大文字は直さない（`Mouse` は null）
 */
export function parseKindParam(raw: unknown): string | null {
  return isKnownKind(raw) ? raw : null;
}

export function fieldKey(kindId: string, item: PreyItem): PreySettingField {
  return `${kindId}.${item}`;
}

export type ParsedSaveField =
  | { tag: 'item'; item: PreyItem }
  | { tag: 'other-kind' }
  | { tag: 'none' }
  | { tag: 'malformed' };

/**
 * `saveError(S8)` の値を読む（SD5）。今開いている獲物の項目なら `item`、別の獲物なら `other-kind`、ない（null・undefined）なら `none`、
 * 決めた形でないものは `malformed`（M22 を出さない。ログを 1 回）
 */
export function parseSaveField(field: unknown, currentKind: string): ParsedSaveField {
  if (field === null || field === undefined) return { tag: 'none' };
  if (typeof field !== 'string' || field.length > 64) return { tag: 'malformed' };
  const parts = field.split('.');
  if (parts.length !== 2) return { tag: 'malformed' };
  const [kind, item] = parts;
  if (!isKnownKind(kind) || !ITEM_SET.has(item)) return { tag: 'malformed' };
  return kind === currentKind ? { tag: 'item', item: item as PreyItem } : { tag: 'other-kind' };
}

/**
 * 間を変える U3 の変更（`Change` の `setInterval`。これはタイマーではなく、U3 の変更の名前）。
 * U7 の画面のソースの見張り（`shell/sourceCheck.test.ts`）は、画面のファイルに `setInterval` の語を置かせないので、名前はここ（画面の外）に置く。
 */
export function intervalChange(kindId: string, value: number): Change {
  return { type: 'setInterval', kindId, value };
}

export type SliderSpec = { min: number; max: number; step: number };

/**
 * スライダーの範囲・刻み。数は U3 の定数（`settings/constants.ts`）を読み、U9 では持たない。
 * ばらつきの右の端は、そのときの間（`spreadSpec`）。
 */
export const SLIDER_SPECS = {
  interval: { min: INTERVAL_MIN, max: INTERVAL_MAX, step: SECONDS_STEP },
  spread: { min: 0, max: INTERVAL_MAX, step: SECONDS_STEP },
  size: { min: SCALE_MIN, max: SCALE_MAX, step: SCALE_STEP },
  speed: { min: SCALE_MIN, max: SCALE_MAX, step: SCALE_STEP },
} as const satisfies Record<string, SliderSpec>;

export type SliderItem = keyof typeof SLIDER_SPECS;

/** ばらつきのスライダーの範囲（右の端は、今の間） */
export function spreadSpec(intervalSec: number): SliderSpec {
  return { min: 0, max: Math.max(0, intervalSec), step: SECONDS_STEP };
}

export function setupOf(settings: DeviceSettings, kindId: string): PreySetup | undefined {
  return settings.preySetups.find((s) => s.kindId === kindId);
}

/**
 * スライダーの途中の値（大きさ・速さ）を、U3 の `apply` に通して、刻みと範囲を合わせた値にして見本へ渡す（SD4）。保存は頼まない。
 * 通らない値（数でない）のときは、`fallback`（今見せている値）。
 */
export function snappedScale(settings: DeviceSettings, kindId: string, type: 'setSize' | 'setSpeed', value: number, fallback: number): number {
  const change = { type, kindId, value } as const;
  if (!check(settings, change).allowed) return fallback;
  const next = setupOf(apply(settings, change), kindId);
  const fixed = type === 'setSize' ? next?.sizeScale : next?.speedScale;
  return typeof fixed === 'number' && Number.isFinite(fixed) ? fixed : fallback;
}

export type RepairedScales = {
  sizeScale: number;
  speedScale: number;
  /** 範囲の外・刻みに乗っていない・数でない、で直したもの */
  repaired: readonly ('size' | 'speed')[];
};

/**
 * 読み込んだ大きさ・速さを、U3 の `apply` に通して直した値にする（SD4）。数でない値（NaN・無限）は、U3 の `resetKind` が返す初めの値。
 * 直したかを返す。保存は頼まない（呼ぶ側が、画面を開くごとに 1 回記録する）。
 */
export function repairedScales(settings: DeviceSettings, kindId: string, catalog: Catalog): RepairedScales {
  const setup = setupOf(settings, kindId);
  const initial = setupOf(resetKind(settings, kindId, catalog), kindId);
  const repaired: ('size' | 'speed')[] = [];
  const one = (type: 'setSize' | 'setSpeed', raw: unknown, fallback: number): number => {
    const change = { type, kindId, value: raw as number } as const;
    if (!check(settings, change).allowed) {
      repaired.push(type === 'setSize' ? 'size' : 'speed');
      return fallback;
    }
    const next = setupOf(apply(settings, change), kindId);
    const fixed = type === 'setSize' ? next?.sizeScale : next?.speedScale;
    if (typeof fixed !== 'number' || !Number.isFinite(fixed)) {
      repaired.push(type === 'setSize' ? 'size' : 'speed');
      return fallback;
    }
    if (!Object.is(fixed, raw)) repaired.push(type === 'setSize' ? 'size' : 'speed');
    return fixed;
  };
  const initialSize = initial?.sizeScale ?? 1;
  const initialSpeed = initial?.speedScale ?? 1;
  return {
    sizeScale: one('setSize', setup?.sizeScale, initialSize),
    speedScale: one('setSpeed', setup?.speedScale, initialSpeed),
    repaired,
  };
}
