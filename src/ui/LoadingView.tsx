/**
 * 読み込み中の部品（SD1：route が loading のとき。起動の最初の知らせが届くまで。`Stack` を置かない）。
 * 時計で打ち切らない（PD5）。読み上げの名前は「読み込み中」。
 */
import React from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { colors, spacing } from './theme';

export function LoadingView() {
  return (
    <View style={styles.center} accessible accessibilityLabel="読み込み中" testID="loading">
      <ActivityIndicator color={colors.primary} />
    </View>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.lg, backgroundColor: colors.surface },
});
