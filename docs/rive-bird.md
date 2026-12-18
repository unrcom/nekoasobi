# 小鳥の Rive ファイルの約束（bird.riv）

アプリ（`src/prey/render/BirdRive.tsx`）と、Rive のファイル `assets/rive/bird.riv` との約束。
アプリが合図を送る改造は次の版でする（`docs/backlog.md` の #11、#8 と組）。このメモは、その前にファイルの側を約束どおりに作るためのもの。

## ファイルの作り

| 項目 | 値 |
|---|---|
| アートボード | `Bird`（128 × 128、背景は透明） |
| 小鳥の置き方 | 右向き。体の真ん中を、アートボードの真ん中あたり（64, 70）に置く。左へ進むときは、アプリが左右を反転する |
| 骨組み | 体（`body`）・頭（`head`）・羽（`wing`）。しっぽと足は体につく |
| ステートマシン | `Bird`（アートボードの既定。読み込むと自動で動く） |

## 合図（入力）

| 名前 | 種類 | 意味 |
|---|---|---|
| `tap` | trigger | タップされた（ネコが触った）。びっくりして縮む |
| `flying` | boolean | `true` の間は羽ばたいて逃げる。`false` に戻すと普段に戻る |

アプリの小鳥の状態との合わせ方（次の版）：

- 捕まった（`caught`）になったとき → `tap` を送る
- 逃げている（`flee`）の間 → `flying` を `true`、それ以外 → `false`（今の `BirdPose.flying` をそのまま渡せる）

## 状態（アニメーション）

| 状態 | アニメーション | 動き | 次へ |
|---|---|---|---|
| `idle` | `idle`（くり返す） | その場で小さく跳ね、首をかしげる | `tap` → `tapped`、`flying` が true → `flee` |
| `tapped` | `tapped`（1 回） | びっくりして体を縮め、羽を少し広げる | 終わったら `idle`、途中でも `flying` が true → `flee` |
| `flee` | `flee`（くり返す） | 羽を広げて羽ばたき、足をたたむ | `flying` が false → `idle` |

合図がなければ、`idle` をくり返す。

## 注意

- 画面の上を動くこと（歩く・跳ねて進む・逃げて画面の外へ出る）はアプリがする。ファイルの中の動きは、その場での体の動きだけにする
- 跳ねの高さは今、アプリも浮かせている（`BirdRive.tsx` の `lift`）。Rive の `idle` の跳ねは小さくしておき、次の版でどちらで浮かせるか決める
- 入力（trigger・boolean）は Rive では古い方式（新しい方式はビューモデル）。ただし今も動き、rive-react-native から `fireState` / `setInputState` で一番かんたんに送れるので、こちらにした
- 元のファイルは `apps/catcha/rive/bird/`（Rive CLI のプロジェクト。`scene.rml`）。`.riv` は `rive . --publish --output-dir=../../assets/rive` で作る（Rive へのログインが要る）
