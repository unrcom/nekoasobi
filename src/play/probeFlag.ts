/**
 * 向きの診断（確かめ用）を出すかどうか。ビルドのときの環境変数 `EXPO_PUBLIC_ORIENTATION_PROBE=1` のときだけ true。
 * 既定はオフ。TestFlight・ストアに出すビルドは、この変数なしで作る（`scripts/ios-build.sh archive` が、立っていたら止める）。
 * Expo は、`process.env.EXPO_PUBLIC_…` の名前の書き方のままの所だけ、ビルドのときに値に置きかえる。名前は分けて書かない。
 */
export function orientationProbeOn(): boolean {
  return process.env.EXPO_PUBLIC_ORIENTATION_PROBE === '1';
}
