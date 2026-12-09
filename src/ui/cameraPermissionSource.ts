/**
 * 本物の「許可の状態を読む口」（U4。`src/play/cameraPermission.ts` の `readCameraPermissionStatus` に、見分けの部品を読み込む関数を渡す）。
 * `LookDetection.tsx` と同じく、見分けの部品（`react-native-vision-camera`）に触れるファイルは `src/ui/` に置く（`src/play/` には置かない）。
 * 読むだけ：許可を頼む関数は呼ばない（許可を頼むのは `LookDetection.tsx` の 1 か所）。コマ・映像には触れない。
 * 部品は、呼ばれたときだけ読み込む（このファイルを読み込んだだけでは、読み込まない）。投げない（読めなければ `unreadable`）。
 */
import type { CameraPermissionStatus } from '../play/cameraInvitation';
import { readCameraPermissionStatus } from '../play/cameraPermission';

/** 見分けの部品を読み込む（呼ばれたときだけ。投げることがある。`readCameraPermissionStatus` が `try` で受ける） */
function loadVisionCamera(): unknown {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  return require('react-native-vision-camera');
}

/** OS のカメラの許可の状態を、聞かずに読む（本物）。`defaultServices.ts` が組み立てに渡す */
export function readDeviceCameraPermission(): CameraPermissionStatus {
  return readCameraPermissionStatus(loadVisionCamera);
}
