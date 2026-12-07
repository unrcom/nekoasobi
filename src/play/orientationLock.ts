/**
 * 遊びの間の向きの固定（B-11・B-12。FR3.2）。始めた向きを、固定の頼みの種類にする。
 * 向きが「不明」のとき（縦で始めて端末が傾いている・平置きなど。B-12）は、「固定しない」にせず、
 * 画面の幅と高さから縦か横かを決めて固定する（縦は上下どちらでも、横は左右どちらでもよい）
 */
import * as ScreenOrientation from 'expo-screen-orientation';

export function lockFor(
  orientation: ScreenOrientation.Orientation,
  window: { width: number; height: number },
): ScreenOrientation.OrientationLock {
  switch (orientation) {
    case ScreenOrientation.Orientation.PORTRAIT_UP:
      return ScreenOrientation.OrientationLock.PORTRAIT_UP;
    case ScreenOrientation.Orientation.PORTRAIT_DOWN:
      return ScreenOrientation.OrientationLock.PORTRAIT_DOWN;
    case ScreenOrientation.Orientation.LANDSCAPE_LEFT:
      return ScreenOrientation.OrientationLock.LANDSCAPE_LEFT;
    case ScreenOrientation.Orientation.LANDSCAPE_RIGHT:
      return ScreenOrientation.OrientationLock.LANDSCAPE_RIGHT;
    default:
      return window.width > window.height ? ScreenOrientation.OrientationLock.LANDSCAPE : ScreenOrientation.OrientationLock.PORTRAIT;
  }
}
