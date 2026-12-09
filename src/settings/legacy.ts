/**
 * v0.2 の設定（`nekoui.settings.v1`）を、新しい形に読み替える純粋な計算（WF5 の 2〜8。BR10.2〜BR10.8）。
 * 保存・ログに触れない。同じ入力からは、いつも同じ答えを返す（途中で止まっても、次の起動でもう一度走れば同じ設定になる。ADR-006）。
 * 新しい 2 種類（はねるボール・けだま。v0.2 にない種類）は、v1 の中身を**読まずに**、いつも「✓」・1 匹にする（BR10.5）。
 * v1 に、ほかの版のビルドが 0 を書いていても（U2 のレビュー R-02）、読み替えの結果は変わらない。
 */
import { COUNT_MAX, LEGACY_KIND_IDS, MAX_STORED_LENGTH, TOTAL_MAX } from './constants';
import { scaleDownTo50, splitEvenly, totalOf } from './countMath';
import { defaultPreySetup, defaults } from './defaults';
import { defaultCameraInvitation } from './invitation';
import { orderFromSetups } from './order';
import { hasOwn, isPlainObject, ownValue, readPlayPreferences } from './reader';
import { isFiniteNumber } from './snap';
import type { Catalog, DeviceSettings, PreySetup, SettingsReadResult } from './types';

export type LegacyConversion = {
  result: SettingsReadResult;
  overflowTrimmed: boolean;
};

/** v0.1 のころの保存の獲物の数（5, 10, …, 50） */
function isLegacyTotal(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 5 && value <= 50 && value % 5 === 0;
}

function unreadableConversion(catalog: Catalog): LegacyConversion {
  return {
    result: { status: 'unreadable', settings: defaults(catalog), notice: true, repairedParts: [] },
    overflowTrimmed: false,
  };
}

export function convertLegacy(text: string, catalog: Catalog): LegacyConversion {
  if (text.length > MAX_STORED_LENGTH) return unreadableConversion(catalog);
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return unreadableConversion(catalog);
  }
  // まとまりとして読めない：7 種類と遊びの設定をすべて初めの値にし、知らせを残す（BR10.8）
  if (!isPlainObject(parsed)) return unreadableConversion(catalog);

  const repaired: string[] = [];
  const legacyIds = catalog.map((k) => k.id).filter((id) => LEGACY_KIND_IDS.includes(id));
  const counts = new Map<string, { selected: boolean; count: number }>();

  const preyCounts = ownValue(parsed, 'preyCounts');
  if (preyCounts !== undefined && !isPlainObject(preyCounts)) {
    repaired.push('preyCounts');
    legacyIds.forEach((id) => counts.set(id, { selected: true, count: 1 }));
  } else if (isPlainObject(preyCounts)) {
    // v0.2 と同じ読み方：書いていない種類は 0 匹（BR10.2）
    for (const id of legacyIds) {
      const raw = hasOwn(preyCounts, id) ? preyCounts[id] : undefined;
      if (raw === undefined) {
        counts.set(id, { selected: false, count: 1 });
        continue;
      }
      if (!isFiniteNumber(raw)) {
        repaired.push(`${id}.count`); // 数でない種類は「✓」・1 匹（BR10.8）
        counts.set(id, { selected: true, count: 1 });
        continue;
      }
      const n = Math.max(0, Math.floor(raw));
      if (n !== raw) repaired.push(`${id}.count`); // 負や整数でない数は 0 以上の整数に（BR10.8）
      counts.set(id, n >= 1 ? { selected: true, count: Math.min(COUNT_MAX, n) } : { selected: false, count: 1 });
    }
  } else if (hasOwn(parsed, 'preyCount')) {
    const total = parsed.preyCount;
    if (isLegacyTotal(total)) {
      // v0.1 のころの合計 1 つを、5 種類に同じ数ずつ分ける（今の splitEvenly。BR10.2）
      for (const { kind, count } of splitEvenly(total, legacyIds)) counts.set(kind, { selected: count >= 1, count: Math.min(COUNT_MAX, Math.max(1, count)) });
    } else {
      repaired.push('preyCount'); // 5〜50 の 5 刻みでない数は、5 種類とも「✓」・1 匹にし、知らせを残す（BR10.8）
      legacyIds.forEach((id) => counts.set(id, { selected: true, count: 1 }));
    }
  } else {
    legacyIds.forEach((id) => counts.set(id, { selected: true, count: 1 })); // どちらもなければ 5 種類とも 1 匹
  }

  // 7 種類の間・ばらつき・大きさ・速さは初めの値（BR10.6）。新しい種類は「✓」・1 匹（BR10.5）
  const preySetups: PreySetup[] = catalog.map((kind) => {
    const base = defaultPreySetup(kind);
    const legacy = counts.get(kind.id);
    return legacy ? { ...base, selected: legacy.selected, count: legacy.count } : base;
  });

  // 遊びの設定の 5 つの値を移す（idleSeconds は absentEndSeconds に。lookGraceSeconds は捨てる。BR10.7）
  const mapped: Record<string, unknown> = {};
  for (const [from, to] of [
    ['playCapMinutes', 'playCapMinutes'],
    ['idleSeconds', 'absentEndSeconds'],
    ['boredSeconds', 'boredSeconds'],
    ['soundOn', 'soundOn'],
    ['background', 'background'],
  ] as const) {
    if (hasOwn(parsed, from)) mapped[to] = parsed[from];
  }
  const playRepaired: string[] = [];
  const playPreferences = readPlayPreferences(mapped, playRepaired);
  // v0.1 の保存にない値は、初めの値で、知らせは出さない（BR10.7）。あるのに読めない値だけ、知らせを残す
  for (const name of playRepaired) {
    if (hasOwn(mapped, name.replace(/^play\./, ''))) repaired.push(name);
  }

  // 順番は、「✓」と合計の直しのあとに、できあがった「✓」と数から作る（BR7.2。同じ作り方 BR7.1。知らせなし・BR7.4）。回数と印は初めの値
  let settings: DeviceSettings = { preySetups, preyOrder: [], playPreferences, cameraInvitation: defaultCameraInvitation() };
  if (preySetups.length > 0 && !preySetups.some((s) => s.selected)) {
    settings = { ...settings, preySetups: preySetups.map((s) => ({ ...s, selected: true })) };
  }
  let overflowTrimmed = false;
  if (totalOf(settings) > TOTAL_MAX) {
    const scaled = scaleDownTo50(settings); // 20 匹に下げたあとの数を、同じ割合で減らす（BR10.5。知らせなし）
    settings = scaled.settings;
    overflowTrimmed = scaled.overflowTrimmed;
  }
  settings = { ...settings, preyOrder: orderFromSetups(settings.preySetups) };
  const notice = repaired.length > 0;
  return { result: { status: notice ? 'repaired' : 'ok', settings, notice, repairedParts: repaired }, overflowTrimmed };
}
