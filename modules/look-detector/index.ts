/**
 * look-detector（Expo Local Module）の TypeScript 側ラッパー（U4 の最終の形。TD5）。
 * iOS は `ios/LookDetector.swift`（Vision）、Android は `android/…/LookDetectorModule.kt`（ML Kit）。
 * 2 つの端末で、同じ `detect`・`capability` の形にそろえる。
 *
 * requireOptionalNativeModule を使う（requireNativeModule ではなく）。
 * ネイティブ側が組み込まれていない環境（prebuild していない・Expo Go など）では例外を投げずに null を返すので、
 * 呼び出し側は「見分けの部品がない」（`no_native_module`）として扱える（expo-modules-core の requireNativeModule.d.ts 参照）。
 *
 * この橋の外に出すものは、許可リスト方式で読み直した小さな値だけ（SD2）：
 *   - `detect`：ネコと人間の `present` と `looking`（'yes'・'no'・'unknown'）、かかった時間 ms
 *   - `capability`：見分けの力か、部品がないわけの名前
 * 点数・位置・顔や体の特徴の値は、ネイティブの側で作らず、もし余分な項目が来ても、ここで捨てる。
 * 誤りは、`LookErrorCode` の名前だけ（部品の誤りの文は返さない。SD3）。
 */
import { requireOptionalNativeModule } from 'expo-modules-core';

import {
  UNSUPPORTED_REASONS,
  capabilityFor,
  readAnswer,
  toLookErrorCode,
  type LookAnswer,
  type LookCapability,
  type LookErrorCode,
  type UnsupportedReason,
} from '../../src/domain/lookDetection';

/** 見分けの部品の誤り。名前（`code`）だけを持ち、部品の誤りの文は持たない（SD3）。 */
export class LookDetectorError extends Error {
  readonly code: LookErrorCode;

  constructor(code: LookErrorCode) {
    super(code);
    this.name = 'LookDetectorError';
    this.code = code;
  }
}

/** `capability()` の答え：見分けの力、または部品がないわけ（BR2.2）。 */
export type LookDetectorCapability =
  | Readonly<{ ok: true; capability: LookCapability }>
  | Readonly<{ ok: false; reason: UnsupportedReason }>;

type LookDetectorNativeModule = {
  detect: (pointerString: string, orientation: string, isMirrored: boolean) => Promise<unknown>;
  capability: () => Promise<unknown>;
};

let cachedModule: LookDetectorNativeModule | null | undefined;

/**
 * ネイティブモジュールを読み込む（初回のみ）。モジュールが見つからない場合
 * （prebuild していない、Expo Go で動かしている等）は null。
 */
function loadNativeModule(): LookDetectorNativeModule | null {
  if (cachedModule === undefined) {
    cachedModule = requireOptionalNativeModule<LookDetectorNativeModule>('LookDetector');
  }
  return cachedModule;
}

/** テスト用：読み込みの覚えを消す。 */
export function resetLookDetectorModuleForTest(): void {
  cachedModule = undefined;
}

/** ネイティブモジュールが読み込めているか。 */
export function isLookDetectorAvailable(): boolean {
  return loadNativeModule() !== null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/**
 * カメラの 1 コマ（箱の番号を 10 進の文字にしたもの）から、ネコ・人間の見分けの答えを得る。
 * ネイティブモジュールが読み込めていないとき・部品が誤りで終わったとき・答えの形が合わないときは、
 * `LookDetectorError`（名前だけ）を投げる。
 *
 * @param pointerString `NativeBuffer.pointer.toString()`（bigint → string）。箱は、ネイティブの側が 1 回だけ返す（BR3.4）
 * @param orientation `Frame.orientation`（'up'|'right'|'down'|'left'）
 * @param isMirrored `Frame.isMirrored`
 */
export async function detect(pointerString: string, orientation: string, isMirrored: boolean): Promise<LookAnswer> {
  const native = loadNativeModule();
  if (native === null) throw new LookDetectorError('detector_failed');
  let raw: unknown;
  const startedAt = Date.now();
  try {
    raw = await native.detect(pointerString, orientation, isMirrored);
  } catch (error) {
    throw new LookDetectorError(toLookErrorCode(error));
  }
  const answer = readAnswer(raw);
  if (answer === null) throw new LookDetectorError('bad_answer');
  // かかった時間：ネイティブが測って返したもの（Android。顔とネコの合計）を使う。返さないとき（iOS）は、
  // 頼んでから返るまでを JS の側で測る（確かめ用。NFR2.5）
  return answer.ms !== null ? answer : { ...answer, ms: Math.max(0, Date.now() - startedAt) };
}

/**
 * この端末で見分けを使えるかを、見分けの部品に聞く（W1 の 3）。
 * 部品がなければ `no_native_module`、読み込みが誤りなら `detector_load_failed`、iOS 17 未満は `os_too_old`。
 * 前のカメラは、ここでは調べない（JS の側で調べる）。
 */
export async function capability(): Promise<LookDetectorCapability> {
  const native = loadNativeModule();
  if (native === null) return { ok: false, reason: 'no_native_module' };
  let raw: unknown;
  try {
    raw = await native.capability();
  } catch {
    return { ok: false, reason: 'detector_load_failed' };
  }
  if (!isRecord(raw)) return { ok: false, reason: 'detector_load_failed' };
  if (raw.ok === true) {
    if (raw.platform === 'ios' || raw.platform === 'android') return { ok: true, capability: capabilityFor(raw.platform) };
    return { ok: false, reason: 'detector_load_failed' };
  }
  const reason = raw.reason;
  if (typeof reason === 'string' && (UNSUPPORTED_REASONS as readonly string[]).includes(reason)) {
    return { ok: false, reason: reason as UnsupportedReason };
  }
  return { ok: false, reason: 'detector_load_failed' };
}
