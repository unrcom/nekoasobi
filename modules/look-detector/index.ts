/**
 * look-detector（Expo Local Module）の TypeScript 側ラッパー。
 * apps/catcha/ios/CATCHA/LookDetector.swift（React Native レガシー
 * ネイティブモジュール）を置き換える Expo Modules API 版（v0.2 Code
 * Generation Revision 2・Step 22）。
 *
 * apps/catcha/app/camera-probe.tsx は、NativeModules.LookDetector を
 * 直接使う代わりに、この index.ts の `detect` 関数経由で呼ぶ。
 *
 * requireOptionalNativeModule を使う（requireNativeModule ではなく）。
 * ネイティブ側が組み込まれていない環境（prebuild していない・Expo Go など）
 * では例外を投げずに null を返すため、camera-probe.tsx の
 * 「部品が組み込めなかった」フォールバック表示に自然につながる
 * （expo-modules-core/build/requireNativeModule.d.ts 参照）。
 */
import { requireOptionalNativeModule } from 'expo-modules-core';

/** ネイティブ側（LookDetector.swift）の `detect` の戻り値の形。 */
export type LookDetectionNativeResult = {
  /**
   * この端末で見分けができるか。iOS 17 未満では false になり、
   * cat は常に present=false・looking=false（Step 16）。
   */
  supported: boolean;
  cat: { present: boolean; looking: boolean };
  human: { present: boolean; looking: boolean };
};

type LookDetectorNativeModule = {
  detect: (pointerString: string, orientation: string, isMirrored: boolean) => Promise<LookDetectionNativeResult>;
};

let cachedModule: LookDetectorNativeModule | null | undefined;

/**
 * ネイティブモジュールを読み込む（初回のみ）。モジュールが見つからない
 * 場合（ios/ を prebuild していない、Expo Go で動かしている等）は null。
 */
function loadNativeModule(): LookDetectorNativeModule | null {
  if (cachedModule === undefined) {
    cachedModule = requireOptionalNativeModule<LookDetectorNativeModule>('LookDetector');
  }
  return cachedModule;
}

/** ネイティブモジュールが読み込めているか（camera-probe.tsx のフォールバック判定用）。 */
export function isLookDetectorAvailable(): boolean {
  return loadNativeModule() !== null;
}

/**
 * カメラの 1 フレーム（CVPixelBuffer のポインタ、10 進文字列化したもの）から、
 * ネコ・人間の見分け結果を得る。ネイティブモジュールが読み込めていない場合は
 * 例外を投げる（呼び出し側は isLookDetectorAvailable で事前に確かめる）。
 *
 * @param pointerString `NativeBuffer.pointer.toString()`（bigint → string）
 * @param orientation `Frame.orientation`（'up'|'right'|'down'|'left'）
 * @param isMirrored `Frame.isMirrored`
 */
export async function detect(
  pointerString: string,
  orientation: string,
  isMirrored: boolean,
): Promise<LookDetectionNativeResult> {
  const native = loadNativeModule();
  if (native === null) {
    throw new Error('LookDetector（ネイティブモジュール）が見つかりません（ios/ への組み込みは autolinking が行うため、npx expo prebuild 後に有効になります）');
  }
  return native.detect(pointerString, orientation, isMirrored);
}
