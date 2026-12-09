/**
 * 段の止まった絵（PreyStill。U3。BR1.5・NFR1.2・NFR7.1。`frontend-components.md` の PreyStill）。動かない。飾りなので、読み上げの対象から外す。
 * 絵は、種類と背景の組ごとに 1 枚だけ、JS スレッドで `drawStill`（`src/prey/engine/drawStill.ts`）を呼んで作り、モジュールの表に持つ
 * （画面を離れても残る。段が 14 でも、絵は 種類の数 × 背景の数 まで。同じ種類の段は、同じ絵を使う。描き直しで作り直さない）。
 * 背景が変われば、その背景の絵を作る（前の背景の絵は残す）。大きさの倍率は 1・四角は固定の小さい正方形（S8 の大きさの設定を映さない）。
 * 絵が作れない（`drawStill` が `null` を返す・投げる）ときは、種類の名前の頭の文字を出す。作れなかったことも表に持つ（同じ種類・背景で、何度も作り直さない）。
 * 動く見本（`PreyPreview`）ではない。毎コマ描く仕事を持たない（NFR1.1）。見本の `paintStill`（UI スレッドの道）は使わない。
 */
import { Canvas, Picture, type SkPicture } from '@shopify/react-native-skia';
import React, { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { drawStill } from '../prey/engine/drawStill';
import type { Background } from '../settings';
import { colors } from './theme';

/** 絵の四角の一辺（pt）。固定の小さい正方形（計画の「決めていないこと」の 2。ここで決めた） */
export const STILL_SIZE = 56;
/** 絵の大きさの倍率（いつも 1） */
const STILL_SCALE = 1;

/** 種類・背景 → 絵（`null`＝作れなかった）。モジュールの表なので、画面を離れても残る */
const cache = new Map<string, SkPicture | null>();

function stillKey(kindId: string, background: Background): string {
  return `${kindId}|${background}`;
}

/**
 * その種類・背景の止まった絵（なければ作って持つ）。作れなければ `null`（これも持つ）。投げない。
 * 呼ぶのは JS スレッド。`drawStill` は worklet だが、ふつうの関数としても呼べる。
 */
export function stillPictureOf(kindId: string, background: Background): SkPicture | null {
  const key = stillKey(kindId, background);
  if (cache.has(key)) return cache.get(key) ?? null;
  let picture: SkPicture | null;
  try {
    picture = drawStill({ kindId, boxWidth: STILL_SIZE, boxHeight: STILL_SIZE, background, sizeScale: STILL_SCALE });
  } catch {
    picture = null;
  }
  cache.set(key, picture);
  return picture;
}

/** 持っている絵の数（試験が、作り直さないことを見るため） */
export function stillCacheSize(): number {
  return cache.size;
}

/** 持っている絵を全部捨てる（試験が、毎回まっさらから始めるため。アプリでは呼ばない） */
export function clearStillCache(): void {
  cache.clear();
}

export type PreyStillProps = {
  kindId: string;
  /** 絵が作れないとき、頭の文字を出す（画面が種類の一覧から読んで渡す） */
  name: string;
  background: Background;
  testID: string;
};

export const PreyStill = React.memo(function PreyStill({ kindId, name, background, testID }: PreyStillProps) {
  const picture = useMemo(() => stillPictureOf(kindId, background), [kindId, background]);
  return (
    <View
      style={styles.box}
      accessible={false}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      pointerEvents="none"
      testID={testID}
    >
      {picture ? (
        <View style={styles.fill} testID={`${testID}-canvas`}>
          <Canvas style={StyleSheet.absoluteFill}>
            <Picture picture={picture} />
          </Canvas>
        </View>
      ) : (
        <View style={[styles.fill, styles.letterBox]} testID={`${testID}-letter`}>
          <Text style={styles.letter}>{name.charAt(0)}</Text>
        </View>
      )}
    </View>
  );
});

const styles = StyleSheet.create({
  box: { width: STILL_SIZE, height: STILL_SIZE, borderRadius: 6, overflow: 'hidden' },
  fill: { width: STILL_SIZE, height: STILL_SIZE },
  letterBox: { backgroundColor: colors.surfaceAlt, alignItems: 'center', justifyContent: 'center' },
  letter: { fontSize: 20, fontWeight: '700', color: colors.text },
});
