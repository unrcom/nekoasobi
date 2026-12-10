#!/bin/bash
# iOS のビルドの入口（Build and Test の戻り 1。診断つきの物を、配る物に入れないため、作り方を 1 つにする）。
#
#   bash scripts/ios-build.sh device [--probe]   Mac から、つないだ端末に入れる（Release。本物のサーバー）
#   bash scripts/ios-build.sh archive            TestFlight に出す物（アーカイブ）を作る。診断は、いつもなし
#
# - `device` に `--probe` を付けたときだけ、向きの診断が入る（`EXPO_PUBLIC_ORIENTATION_PROBE=1`）。ホームの隅の版の文字に「診断」と付く。
# - `archive` と、`--probe` なしの `device` は、作る前に `scripts/check-no-probe.mjs` を必ず通す。診断が立っていたら、ここで止まる。
# - 滑らかさの測りの条件（`src/prey/measureCondition.ts` の `MEASURE_CONDITION`）を入れた測りのビルドは、`device --probe` で作る。上の 2 つ（配る物）は、`scripts/check-no-measure.mjs` も通し、条件が入っていたら止まる。
# - どの形でも、作る前に `scripts/check-app-names.mjs` を通す。`app.json` の name・slug・scheme が `nekoasobi` でない、または bundle id が `dev.nekoui.app` でなければ、ここで止まる。
# - `device` は、環境変数 DEVICE_ID（devicectl の ID）と DEVICE_UDID が要る（秘密ではない）。
# - 接続先は `.env.prod.local`（本物）から読む。値は画面に出さない。
# - DRY_RUN=1 のときは、打つ命令を出すだけで、何も作らない・消さない（確かめ用）。

set -euo pipefail

here="$(cd "$(dirname "$0")/.." && pwd)"
cd "$here"

mode="${1:-}"
flag="${2:-}"
probe=0

case "$mode:$flag" in
  device:) ;;
  device:--probe) probe=1 ;;
  archive:) ;;
  *)
    echo "使い方：bash scripts/ios-build.sh device [--probe] | archive（archive に --probe は付けられない）" >&2
    exit 2
    ;;
esac

run() {
  if [ "${DRY_RUN:-}" = "1" ]; then
    echo "[DRY_RUN] $*"
  else
    "$@"
  fi
}

export LANG=en_US.UTF-8 LC_ALL=en_US.UTF-8

if [ ! -f ./.env.prod.local ]; then
  echo ".env.prod.local がない（本物の接続先を読めない）" >&2
  exit 1
fi
set -a
# shellcheck disable=SC1091
. ./.env.prod.local
set +a

# アプリの名前（app.json の name・slug・scheme と bundle id）が食い違っていたら、ここで止まる（`device` でも `archive` でも、診断の有無によらず通す。
# 下の道（ios/nekoasobi.xcworkspace など）は、name から決まる）
node scripts/check-app-names.mjs "$here"

if [ "$probe" = "1" ]; then
  export EXPO_PUBLIC_ORIENTATION_PROBE=1
  echo "診断：あり（確かめ用。この物は配らない）"
else
  # 診断が立っていたら、ここで止まる（黙って外さない。`.env.prod.local` を読んだあとなので、そこに書いてあっても見つかる）
  node scripts/check-no-probe.mjs "$here"
  # 滑らかさの測りの条件（src/prey/measureCondition.ts）が入っていたら、ここで止まる（測りのビルドは `device --probe` で作る）
  node scripts/check-no-measure.mjs "$here"
fi

if [ "$mode" = "device" ] && { [ -z "${DEVICE_ID:-}" ] || [ -z "${DEVICE_UDID:-}" ]; }; then
  echo "DEVICE_ID と DEVICE_UDID を、先に export する" >&2
  exit 1
fi

# 前のビルドの値が、キャッシュから混ざらないようにする
run rm -rf "${TMPDIR:-/tmp}"/metro-* "${TMPDIR:-/tmp}"/haste-map-*

if [ "$mode" = "device" ]; then
  run xcodebuild -workspace ios/nekoasobi.xcworkspace -scheme nekoasobi -configuration Release \
    -destination "platform=iOS,id=${DEVICE_UDID}" -derivedDataPath ios/build -allowProvisioningUpdates
  run xcrun devicectl device install app --device "${DEVICE_ID}" ios/build/Build/Products/Release-iphoneos/nekoasobi.app
else
  run xcodebuild archive -workspace ios/nekoasobi.xcworkspace -scheme nekoasobi -configuration Release \
    -destination 'generic/platform=iOS' -archivePath ios/build/nekoasobi.xcarchive -allowProvisioningUpdates
fi

if [ "$probe" = "1" ]; then
  echo "診断：あり（確かめ用。この物は配らない）"
else
  echo "診断：なし"
fi
