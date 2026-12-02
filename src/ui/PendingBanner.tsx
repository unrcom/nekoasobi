/**
 * PendingBanner（S2 の送れていない記録の帯。今の `app/index.tsx` の帯と `SaveStatus` を移した。WF4 の 5）。
 * 帯を出すのは、送れていない記録がある（`hasFailed`）か、phase が pending で件数が 1 以上のとき。再試行の状態：idle・retrying・success・error。
 * `blocked`（C-A6）が真のときは、帯に M55「記録を端末に保存できません」を足す（S9a の件数の文には出さない）。
 * 再試行は、1 回の押しで 1 回（`usePressOnce`）。再試行の間は押せない（NFR4.3）。
 */
import React from 'react';
import { StyleSheet, View } from 'react-native';

import type { PendingRead } from '../shell/boundary';
import { Button, ErrorMessage, NoticeBanner } from './controls';
import { usePressOnce } from './hooks';
import { SaveStatus } from './SaveStatus';
import { colors, spacing } from './theme';

export type RetryState = 'idle' | 'retrying' | 'success' | 'error';

/** M55 */
export const PENDING_BLOCKED_TEXT = '記録を端末に保存できません';
export const RETRY_ERROR_TEXT = '送れませんでした。通信状態を確認してください';

/** 帯を出すか（成功の短い表示 `success` は、呼び手が `retryState` で出し続ける間も出す） */
export function shouldShowPendingBanner(
  status: PendingRead,
  phase: 'not_started' | 'pending' | 'anonymous' | 'linked' | 'gone' | 'unknown',
  retryState: RetryState = 'idle',
): boolean {
  return status.hasFailed || (phase === 'pending' && status.count >= 1) || retryState === 'success';
}

export type PendingBannerProps = {
  status: PendingRead;
  phase: 'not_started' | 'pending' | 'anonymous' | 'linked' | 'gone' | 'unknown';
  retryState: RetryState;
  onRetry: () => Promise<unknown> | void;
  testID?: string;
};

export function PendingBanner({ status, phase, retryState, onRetry, testID = 'pending-banner' }: PendingBannerProps) {
  const { press, pressing } = usePressOnce(onRetry);
  if (!shouldShowPendingBanner(status, phase, retryState)) return null;
  const failed = status.hasFailed;
  const retrying = pressing || retryState === 'retrying';

  if (retryState === 'success' && !failed) {
    return (
      <View style={[styles.banner, styles.ok]} testID={testID}>
        <SaveStatus status="saved" testID={`${testID}-success`} />
      </View>
    );
  }
  return (
    <View style={[styles.banner, failed ? styles.error : styles.ok]} testID={testID}>
      <View style={styles.text}>
        <SaveStatus status={retrying ? 'retrying' : failed ? 'failed' : 'pending'} testID={`${testID}-status`} />
        {status.blocked ? <NoticeBanner text={PENDING_BLOCKED_TEXT} testID={`${testID}-blocked`} /> : null}
        {retryState === 'error' ? <ErrorMessage message={RETRY_ERROR_TEXT} testID={`${testID}-error`} /> : null}
      </View>
      <Button label="再試行" onPress={() => press()} variant="secondary" disabled={retrying} testID={`${testID}-retry`} />
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    borderWidth: 1.5,
    borderRadius: 8,
    padding: spacing.md,
    marginBottom: spacing.md,
  },
  error: { backgroundColor: colors.errorSurface, borderColor: colors.error },
  ok: { backgroundColor: colors.surfaceAlt, borderColor: colors.success },
  text: { flex: 1 },
});
