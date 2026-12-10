/**
 * 読み手（LC3。SD9・BR9.1〜BR9.7・BR5.3）。保存の文字から SettingsReadResult を作る。純粋（保存・ログに触れない）。
 * 項目の表（FieldSpec）だけを通る：決まった名前を 1 つずつ読み、`...raw`・`Object.assign` で保存の中身を写さない。
 * 保存の見出しの `__proto__`・`constructor` は、自分のキー（hasOwnProperty）として確かめた名前のときだけ読む。
 * 保存の形は `{ prey: { <種類の id>: {…6 つの値＋soundId} }, play: {…5 つの値＋cameraOn}, order: [{kindId, count, displaySeconds}…], invitation: {playCount, legacyMark} }`
 * （名前では保存しない。BR8.1。`order`・`cameraOn`・`invitation` は U1 で、`soundId`（種類ごとの音の選び）は 0.4.0 U10 で足した。ない保存＝0.3.1 までの保存も読める。BR4.1・BR4.5）。
 */
import {
  ABSENT_END_OPTIONS,
  BACKGROUND_OPTIONS,
  BORED_OPTIONS,
  COUNT_MAX,
  COUNT_MIN,
  INTERVAL_MAX,
  INTERVAL_MIN,
  MAX_STORED_LENGTH,
  PLAY_CAP_MAX,
  PLAY_CAP_MIN,
  SCALE_MAX,
  SCALE_MIN,
  SCALE_STEP,
  SECONDS_STEP,
  TOTAL_MAX,
} from './constants';
import { scaleDownTo50, totalOf } from './countMath';
import { defaultPlayPreferences, defaultPreySetup, defaults } from './defaults';
import { readInvitation, toStoredInvitation } from './invitation';
import { orderFromSetups, readOrder } from './order';
import { isFiniteNumber, nearestOption, snapToStep } from './snap';
import { isSoundChoice } from './soundIds';
import type { Catalog, DeviceSettings, PlayPreferences, PreySetup, SettingsReadResult } from './types';

export type ReadOutcome = {
  result: SettingsReadResult;
  /** 形が読めなかった（JSON でない・まとまりでない・大きすぎる）。ログの出来事を分けるため */
  badShape: boolean;
  /** 合計 50 に減らしたとき、1 匹に上げた分で超えて BR6.4 で減らしたか（SD11） */
  overflowTrimmed: boolean;
};

export type ObjectReadOutcome = { settings: DeviceSettings; repairedParts: string[]; overflowTrimmed: boolean };

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function hasOwn(obj: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, key);
}

/** 自分のキーだけを読む。ない・自分のキーでないときは undefined */
export function ownValue(obj: Record<string, unknown> | undefined, key: string): unknown {
  return obj !== undefined && hasOwn(obj, key) ? obj[key] : undefined;
}

type Reader<T> = (raw: unknown, name: string, repaired: string[]) => T;

function boolField(fallback: boolean): Reader<boolean> {
  return (raw, name, repaired) => {
    if (typeof raw === 'boolean') return raw;
    repaired.push(name);
    return fallback;
  };
}

/** 範囲と刻みのある数。数でない・ない → 初めの値。範囲の外・刻みの外 → 合わせる（BR9.3・BR9.4。直したに数える） */
function snappedField(fallback: number, min: number, max: number, step: number): Reader<number> {
  return (raw, name, repaired) => {
    if (!isFiniteNumber(raw)) {
      repaired.push(name);
      return fallback;
    }
    const value = snapToStep(raw, min, max, step);
    if (value !== raw) repaired.push(name);
    return value;
  };
}

function optionField<T extends number>(fallback: T, options: readonly T[]): Reader<T> {
  return (raw, name, repaired) => {
    if (!isFiniteNumber(raw)) {
      repaired.push(name);
      return fallback;
    }
    const value = nearestOption(raw, options);
    if (value !== raw) repaired.push(name);
    return value;
  };
}

function playCapField(fallback: PlayPreferences['playCapMinutes']): Reader<PlayPreferences['playCapMinutes']> {
  return (raw, name, repaired) => {
    if (raw === 'unlimited') return raw;
    if (!isFiniteNumber(raw)) {
      repaired.push(name);
      return fallback;
    }
    const value = snapToStep(raw, PLAY_CAP_MIN, PLAY_CAP_MAX, 1);
    if (value !== raw) repaired.push(name); // 200 分は 120 分にする（上限なしにはしない。BR9.4）
    return value;
  };
}

function backgroundField(fallback: PlayPreferences['background']): Reader<PlayPreferences['background']> {
  return (raw, name, repaired) => {
    if (typeof raw === 'string' && (BACKGROUND_OPTIONS as readonly string[]).includes(raw)) return raw as PlayPreferences['background'];
    repaired.push(name);
    return fallback;
  };
}

/**
 * 遊びの設定の項目の表（FieldSpec）。今の 5 つの値に、カメラ（cameraOn）を足した。v0.2 の読み替えも同じ読み方を使う（legacy.ts）。
 * 今の 5 つの値は、ない値も直したに数える（今のまま）。カメラだけは、自分のキーがない（0.3.1 までの保存）ときは、
 * 知らせなしで初めの値（OFF）にする。ある・おかしい（真偽でない）ときは、OFF にして直したに数える（BR4.5・BR6.1）。
 */
export function readPlayPreferences(raw: Record<string, unknown> | undefined, repaired: string[]): PlayPreferences {
  const d = defaultPlayPreferences();
  const cameraOn =
    raw !== undefined && hasOwn(raw, 'cameraOn') ? boolField(d.cameraOn)(raw.cameraOn, 'play.cameraOn', repaired) : d.cameraOn;
  return {
    playCapMinutes: playCapField(d.playCapMinutes)(ownValue(raw, 'playCapMinutes'), 'play.playCapMinutes', repaired),
    absentEndSeconds: optionField(d.absentEndSeconds, ABSENT_END_OPTIONS)(ownValue(raw, 'absentEndSeconds'), 'play.absentEndSeconds', repaired),
    boredSeconds: optionField(d.boredSeconds, BORED_OPTIONS)(ownValue(raw, 'boredSeconds'), 'play.boredSeconds', repaired),
    soundOn: boolField(d.soundOn)(ownValue(raw, 'soundOn'), 'play.soundOn', repaired),
    background: backgroundField(d.background)(ownValue(raw, 'background'), 'play.background', repaired),
    cameraOn,
  };
}

/**
 * 音の選び（0.4.0 U10。BR3.2）：一覧の id か `none` ならそのまま。それ以外（一覧にない id・文字列でない値・空の文字列・null）は、
 * その種類の初めの音にして「直した」に数える（画面の知らせが出る。FD-Q9）
 */
function soundField(fallback: string): Reader<string> {
  return (raw, name, repaired) => {
    if (isSoundChoice(raw)) return raw;
    repaired.push(name);
    return fallback;
  };
}

/** 獲物 1 種類の値の項目の表（6 つの値と、0.4.0 U10 の音の選び） */
function readPreySetup(kind: Catalog[number], raw: Record<string, unknown> | undefined, repaired: string[]): PreySetup {
  const d = defaultPreySetup(kind);
  const id = kind.id;
  const selected = boolField(d.selected)(ownValue(raw, 'selected'), `${id}.selected`, repaired);
  const count = snappedField(d.count, COUNT_MIN, COUNT_MAX, 1)(ownValue(raw, 'count'), `${id}.count`, repaired);
  // 0.3.1：v0.3.0 までに保存した 30 秒より長い値（間の最大は 60 → 30）は、知らせなしで 30 秒に切りつめる（「直した」に数えない。AC2.1.2）。
  // 数でない・負などの壊れた値は、今までどおり「直した」（初めの値・端の値にして知らせる）
  const capOld = (value: unknown): unknown => (isFiniteNumber(value) && value > INTERVAL_MAX ? INTERVAL_MAX : value);
  const intervalSec = snappedField(d.intervalSec, INTERVAL_MIN, INTERVAL_MAX, SECONDS_STEP)(capOld(ownValue(raw, 'intervalSec')), `${id}.intervalSec`, repaired);
  // ばらつきは間より長くならない（BR4.2・BR9.5）。間が 0 なら 0
  const rawSpread = capOld(ownValue(raw, 'spreadSec'));
  let spreadSec: number;
  if (!isFiniteNumber(rawSpread)) {
    repaired.push(`${id}.spreadSec`);
    spreadSec = Math.min(d.spreadSec, intervalSec);
  } else {
    spreadSec = snapToStep(rawSpread, 0, intervalSec, SECONDS_STEP);
    if (spreadSec !== rawSpread) repaired.push(`${id}.spreadSec`);
  }
  const sizeScale = snappedField(d.sizeScale, SCALE_MIN, SCALE_MAX, SCALE_STEP)(ownValue(raw, 'sizeScale'), `${id}.sizeScale`, repaired);
  const speedScale = snappedField(d.speedScale, SCALE_MIN, SCALE_MAX, SCALE_STEP)(ownValue(raw, 'speedScale'), `${id}.speedScale`, repaired);
  // 音の選び：自分のキーがない（0.3.1 までの保存）ときは、知らせなしで初めの音（`cameraOn` と同じ読み方。BR3.2・FD-Q9）。
  // 自分のキーがあって一覧にも `none` にもない・文字列でないときは、初めの音にして「直した」に数える
  const soundId = raw !== undefined && hasOwn(raw, 'soundId') ? soundField(d.soundId)(raw.soundId, `${id}.soundId`, repaired) : d.soundId;
  return { kindId: id, selected, count, intervalSec, spreadSec, sizeScale, speedScale, soundId };
}

/**
 * 保存の形のまとまり（JSON.parse した値）から、決まりを満たす設定を作る。
 * 読む順（`functional-spec.md` の手順 1）：種類ごとの設定 → 遊びの設定（カメラを含む）→ 回数と印 →
 * まとまりの決め（BR9.5：「✓」が 1 つもなければ全部「✓」・合計が 50 を超えれば WF4 で 50 に）→ **そのあとに**順番。
 * 順番（`order`）：項目がない（0.3.1 までの保存）→ 当てたあとの「✓」と数から作る（BR7.1。直したに数えない。BR7.4）。
 * 項目がある → 段を 1 つずつ読む（BR4.3）。順番がある保存では、「✓」と数は順番に使わない（BR7.5）。
 */
export function readObject(raw: Record<string, unknown>, catalog: Catalog): ObjectReadOutcome {
  const repaired: string[] = [];
  const prey = ownValue(raw, 'prey');
  const preyObject = isPlainObject(prey) ? prey : undefined;

  const preySetups = catalog.map((kind) => {
    const entry = ownValue(preyObject, kind.id);
    if (!isPlainObject(entry)) {
      repaired.push(kind.id); // 保存にない種類は、その種類だけ初めの値にする（BR9.3）
      return defaultPreySetup(kind);
    }
    return readPreySetup(kind, entry, repaired);
  });

  const play = ownValue(raw, 'play');
  const playPreferences = readPlayPreferences(isPlainObject(play) ? play : undefined, repaired);

  const cameraInvitation = readInvitation(ownValue(raw, 'invitation'), repaired);

  // 順番は、「✓」と合計の直しのあとに作る（順番が空の間は、ここで使う設定の順番は見ない）
  let settings: DeviceSettings = { preySetups, preyOrder: [], playPreferences, cameraInvitation };
  if (preySetups.length > 0 && !preySetups.some((s) => s.selected)) {
    repaired.push('selection');
    settings = { ...settings, preySetups: preySetups.map((s) => ({ ...s, selected: true })) };
  }
  let overflowTrimmed = false;
  if (totalOf(settings) > TOTAL_MAX) {
    repaired.push('total');
    const scaled = scaleDownTo50(settings);
    settings = scaled.settings;
    overflowTrimmed = scaled.overflowTrimmed;
  }
  const preyOrder = hasOwn(raw, 'order') ? readOrder(ownValue(raw, 'order'), catalog, repaired) : orderFromSetups(settings.preySetups);
  return { settings: { ...settings, preyOrder }, repairedParts: repaired, overflowTrimmed };
}

/** 設定を、保存の形のまとまりにする（種類の id を見出しにする。名前を書かない。BR8.1） */
export function toStored(settings: DeviceSettings): Record<string, unknown> {
  const prey: Record<string, unknown> = {};
  for (const s of settings.preySetups) {
    prey[s.kindId] = {
      selected: s.selected,
      count: s.count,
      intervalSec: s.intervalSec,
      spreadSec: s.spreadSec,
      sizeScale: s.sizeScale,
      speedScale: s.speedScale,
      soundId: s.soundId,
    };
  }
  const p = settings.playPreferences;
  return {
    prey,
    // 順番：段の並び。各段は kindId・count・displaySeconds（位置は保存しない。BR1.3。`entities.md` の置き場と名前）
    order: settings.preyOrder.map((s) => ({ kindId: s.kindId, count: s.count, displaySeconds: s.displaySeconds })),
    play: {
      playCapMinutes: p.playCapMinutes,
      absentEndSeconds: p.absentEndSeconds,
      boredSeconds: p.boredSeconds,
      soundOn: p.soundOn,
      background: p.background,
      cameraOn: p.cameraOn,
    },
    invitation: toStoredInvitation(settings.cameraInvitation),
  };
}

/** 書く前に整える（BR8.2）。決まりを満たさない設定は、読むのと同じ決まりで整える。整えた所の名前を返す。 */
export function normalizeSettings(settings: DeviceSettings, catalog: Catalog): ObjectReadOutcome {
  return readObject(toStored(settings), catalog);
}

function unreadable(catalog: Catalog, badShape: boolean): ReadOutcome {
  return {
    result: { status: 'unreadable', settings: defaults(catalog), notice: true, repairedParts: [] },
    badShape,
    overflowTrimmed: false,
  };
}

/** 保存の文字を読む（WF1 の 4〜9）。保存がないときは、呼ぶ側が fresh にする（BR9.1）。投げない。 */
export function parseStored(text: string, catalog: Catalog): ReadOutcome {
  if (text.length > MAX_STORED_LENGTH) return unreadable(catalog, true);
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return unreadable(catalog, true);
  }
  if (!isPlainObject(parsed)) return unreadable(catalog, true);
  const read = readObject(parsed, catalog);
  const repaired = read.repairedParts.length > 0;
  return {
    result: {
      status: repaired ? 'repaired' : 'ok',
      settings: read.settings,
      notice: repaired,
      repairedParts: read.repairedParts,
    },
    badShape: false,
    overflowTrimmed: read.overflowTrimmed,
  };
}

export function freshResult(catalog: Catalog): SettingsReadResult {
  return { status: 'fresh', settings: defaults(catalog), notice: false, repairedParts: [] };
}

export function unreadableResult(catalog: Catalog): SettingsReadResult {
  return { status: 'unreadable', settings: defaults(catalog), notice: true, repairedParts: [] };
}
