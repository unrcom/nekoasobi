/**
 * 向きの診断（確かめ用）を出すかどうか。ビルドのときの環境変数 `EXPO_PUBLIC_ORIENTATION_PROBE=1` のときだけ true。
 * 既定はオフ。TestFlight・ストアに出すビルドは、この変数なしで作る（`scripts/ios-build.sh archive` が、立っていたら止める）。
 * Expo は、`process.env.EXPO_PUBLIC_…` の名前の書き方のままの所だけ、ビルドのときに値に置きかえる。名前は分けて書かない。
 */
export function orientationProbeOn(): boolean {
  return process.env.EXPO_PUBLIC_ORIENTATION_PROBE === '1';
}

/**
 * 音の診断（確かめ用）を出すかどうか。ビルドのときの環境変数 `EXPO_PUBLIC_SOUND_PROBE=1` のときだけ true。
 * 0.4.0 の REDMI の実機：種類が替わるたびに最初の 1〜2 秒、音が出ない原因を、端末の記録（logcat）で確かめるための物。既定はオフ。配る版は、この変数なしで作る
 * （`scripts/check-no-probe.mjs` が、立っていたら止める。`scripts/ios-build.sh` が、配る物を作る前に必ず呼ぶ）。名前は分けて書かない（Expo が値に置きかえる）。
 */
export function soundProbeOn(): boolean {
  return process.env.EXPO_PUBLIC_SOUND_PROBE === '1';
}
