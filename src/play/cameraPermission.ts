/**
 * 端末（OS）のカメラの許可の状態を、聞かずに読む口（U4。BR4.2・BR4.4・BR6.2。NFR5.1・NFR5.2）。
 * 読むだけ：許可を頼む関数は呼ばない。許可を頼むのは、`src/ui/LookDetection.tsx` の 1 か所だけ（SD7）。
 * カメラのコマ・映像・顔や体の特徴には触れない（NFR5）。
 *
 * - 見分けの部品を読み込む 1 行は、この関数の中に置かず、`load`（部品を返す関数）として受ける。本物の `load` は、
 *   `src/ui/cameraPermissionSource.ts` が持つ（見分けの部品の名前を `src/play/` の中に置かない。U8-UT-16 の読み合わせのため。
 *   部品は、呼ばれたときだけ読み込む＝起動で全員が読み込まない）。
 * - 持ち主（`VisionCamera`）から切り離さずに読む：値を、持ち主の持ち物として読むだけで、関数は取り出さない
 *   （Nitro の関数は、持ち主から切り離すとアプリごと落ちる。`LookDetection.tsx` の `createDeviceFactory` の注を参照）。
 * - 部品がない・値が読めない・知らない値・読む呼び出しが投げたときは、`unreadable`（「まだ聞いていない」とは別。BR4.2）。投げない。
 * - 本物の値（iOS・Android の実機が返す値）は、Node の試験では確かめられない（Build and Test の実機）。
 */
import type { CameraPermissionStatus } from './cameraInvitation';

/** 許可の状態を読む口（組み立てが 1 つ作って渡す。試験は偽物を渡す） */
export type CameraPermissionReader = () => CameraPermissionStatus;

const KNOWN: readonly string[] = ['authorized', 'denied', 'restricted', 'not-determined'];

/** OS の許可の状態を読む。`load` が返す部品の持ち主から、値だけを読む。部品がない・読めない・知らない値・投げたときは `unreadable`。投げない */
export function readCameraPermissionStatus(load: () => unknown): CameraPermissionStatus {
  try {
    const module = load() as { VisionCamera?: { cameraPermissionStatus?: unknown } } | null | undefined;
    const owner = module?.VisionCamera;
    if (owner === undefined || owner === null) return 'unreadable';
    // 持ち主の持ち物として値を読むだけ（関数は取り出さない・呼ばない）
    const status = owner.cameraPermissionStatus;
    return typeof status === 'string' && KNOWN.includes(status) ? (status as CameraPermissionStatus) : 'unreadable';
  } catch {
    return 'unreadable';
  }
}
