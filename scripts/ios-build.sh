#!/bin/bash
# iOS のビルドの入口（Build and Test の戻り 1。診断つきの物を、配る物に入れないため、作り方を 1 つにする）。
#
#   bash scripts/ios-build.sh device [--probe]   Mac から、つないだ端末に入れる（Release。本物のサーバー）
#   bash scripts/ios-build.sh archive            TestFlight に出す物（アーカイブ）を作る。診断は、いつもなし
#
# - `device` に `--probe` を付けたときだけ、向きの診断が入る（`EXPO_PUBLIC_ORIENTATION_PROBE=1`）。ホームの隅の版の文字に「診断」と付く。
# - `archive` と、`--probe` なしの `device` は、作る前に `scripts/check-no-probe.mjs` を必ず通す。診断が立っていたら、ここで止まる。
# - 滑らかさの測りの条件（`src/prey/measureCondition.ts` の `MEASURE_CONDITION`）を入れた測りのビルドは、`device --probe` で作る。上の 2 つ（配る物）は、`scripts/check-no-measure.mjs` も通し、条件が入っていたら止まる。
# - 配る物（上の 2 つ）は、確かめ画面の危ない部品（書き込み・削除・プロジェクト名。`src/dev/` に分けた）も、2 段で検査する（`scripts/check-no-temp-danger.mjs`）：
#   ①ビルドの前にソースを、②ビルドのあとに成果物（main.jsbundle）を見る。②が破れたら、`device` は端末に入れずに失敗し、`archive` は作った .xcarchive を消して失敗する。`device --probe` は通さない。
# - どの形でも、作る前に `scripts/check-app-names.mjs` を通す。`app.json` の name・slug・scheme が `nekoasobi` でない、または bundle id が `com.llamune.nekoasobi` でなければ、ここで止まる。
# - そのすぐあとに、`scripts/check-ios-config.mjs` も通す（1.0.0 の U5）。`ios/`（git に記録されない）の `project.pbxproj`・`Info.plist` が、`app.json` の bundle id・版・ビルド番号・Google の iosUrlScheme とそろっていなければ、ここで止まる。
#   `ios/` がなくても止まる。`DRY_RUN=1` でも、読んで検査する（読むだけで、何も作らない・消さない）。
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

# ios/ と app.json のそろい（bundle id・版・ビルド番号・URL scheme。1.0.0 の U5）。ios/ は git に記録されず、中を直して使っているので、毎回見る。
# `check-app-names.mjs` と同じく、`run` で包まず、診断の有無・DRY_RUN によらず通す（読むだけ）。ios/ がなければ止まる
node scripts/check-ios-config.mjs "$here"

# Google の iOS 用クライアント ID（.env.prod.local から読んだ EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID。上で読み込みずみ）から作った URL scheme が、app.json の iosUrlScheme と同じか。
# 値は画面に出さない。上の検査は app.json と Info.plist の 2 か所しか見ないので、環境ファイルだけ新しい形を、ここで止める（1.0.0 の U5。R-01）。run で包まない
node scripts/check-google-client.mjs "$here"

if [ "$probe" = "1" ]; then
  export EXPO_PUBLIC_ORIENTATION_PROBE=1
  echo "診断：あり（確かめ用。この物は配らない）"
else
  # 診断が立っていたら、ここで止まる（黙って外さない。`.env.prod.local` を読んだあとなので、そこに書いてあっても見つかる）
  node scripts/check-no-probe.mjs "$here"
  # 滑らかさの測りの条件（src/prey/measureCondition.ts）が入っていたら、ここで止まる（測りのビルドは `device --probe` で作る）
  node scripts/check-no-measure.mjs "$here"
  # 確かめ画面の危ない部品（書き込み・削除・u6check・プロジェクト名。src/dev/ に分けた）が、配るビルドに残る側のソースにないか（①。1.0.0 の U1。ビルドの前）。
  # DRY_RUN=1 のときは、命令を出すだけ（中身は読まない）。見るファイルがなければ、通さずに止まる
  run node scripts/check-no-temp-danger.mjs "$here"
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
  if [ "$probe" != "1" ]; then
    # ②成果物の検査（1.0.0 の U1）：この実行の xcodebuild が成功した直後（`set -e` により、失敗したら、ここへは来ない）に、できたバンドルに、危ない部品の目印がないかを見る。
    # 破れたら、端末に入れずに失敗する。`set -e` で先に抜けないよう、`if !` の形にする。DRY_RUN=1 のときは、命令を出すだけ（終わりの番号は 0）。`--probe` は、通さない（この物は配らない）
    if ! run node scripts/check-no-temp-danger.mjs --artifact ios/build/Build/Products/Release-iphoneos/nekoasobi.app/main.jsbundle; then
      echo "成果物に、確かめ画面の危ない部品が残っている。端末には入れない。" >&2
      exit 1
    fi
  fi
  run xcrun devicectl device install app --device "${DEVICE_ID}" ios/build/Build/Products/Release-iphoneos/nekoasobi.app
else
  run xcodebuild archive -workspace ios/nekoasobi.xcworkspace -scheme nekoasobi -configuration Release \
    -destination 'generic/platform=iOS' -archivePath ios/build/nekoasobi.xcarchive -allowProvisioningUpdates
  # ②成果物の検査（1.0.0 の U1）：archive のすぐあと。破れたら、この実行が作った .xcarchive（ios/build/nekoasobi.xcarchive）だけを消して失敗する（ほかの archive には触らない）
  if ! run node scripts/check-no-temp-danger.mjs --artifact ios/build/nekoasobi.xcarchive/Products/Applications/nekoasobi.app/main.jsbundle; then
    run rm -rf ios/build/nekoasobi.xcarchive
    echo "成果物に、確かめ画面の危ない部品が残っている。作った .xcarchive を消した。配れない。" >&2
    exit 1
  fi
fi

if [ "$probe" = "1" ]; then
  echo "診断：あり（確かめ用。この物は配らない）"
else
  echo "診断：なし"
fi
