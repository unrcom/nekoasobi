/**
 * 見分け（U4）の JS の側の、開発用だけ出すログの口（SD4・LP7）。JS の側は、これを通さずにログを出さない
 * （`console.` を直に使わない。`__tests__/ui/lookNoNetworkOrStorage.test.ts` が見張る）。
 * 開発用のビルド（`__DEV__`）のときだけ出す。リリースのビルドでは何も出さない。
 * 出してよいのは、誤りの名前・かかった時間・数だけ。映像・位置・点数・顔や体の特徴の値は出さない（NFR1.3）。
 * 確かめ用の表示（FR11.5）は、ここを切りかえない。
 */
export const LookLog = {
  d(message: string): void {
    if (__DEV__) console.log(`[LookDetection] ${message}`);
  },
  warn(message: string): void {
    if (__DEV__) console.warn(`[LookDetection] ${message}`);
  },
};
