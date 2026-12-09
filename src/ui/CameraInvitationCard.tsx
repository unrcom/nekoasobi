/**
 * カメラの案内の枠（U4。BR5.1〜BR5.4・BR6.2・BR11.1）。遊ぶ前の案内（S2a。`app/guide.tsx`）の中、「α」の絵と置き方の文の下・カウントダウンの上に出す。
 * 出すかどうかは、親が `decideInvitation`（`src/play/cameraInvitation.ts`）の答えで決める。この部品は、受け取った値で見せるだけ（状態を持たない）。
 *
 * U5・U6 が使う入り口（props）：
 *   variant  'ios' | 'android'   説明の文を分ける（FD-Q7）。端末の種類は、親が `usePorts().platform` で決めて渡す
 *   osHint   boolean             端末（OS）が許可を聞けない状態（断った・制限）のとき、端末の設定での許可の文を足す（BR6.2）
 *   onUse    「カメラを使う」     親が、設定のカメラを ON にして、待たずに遊びへ進む（BR5.2）
 *   onSkip   「今回は使わない」   親が、何も書かずに、待たずに遊びへ進む（BR5.3）
 * 文は `screenTexts.ts` の `CAMERA_INVITATION_TEXT` の 1 か所から引く。ボタンは `controls.tsx` の `Button`（44 pt 以上・読み上げの名前はボタンの文字）。
 * 文字を切る指定（`numberOfLines`）は使わない（文字を最大にしても切れない。画面は中身をスクロールできる形のまま）。
 * 映像・コマには触れない（BR11.2）。親（`GuideScreen`）が描き直されても、この部品は、props が同じなら描き直さない（`React.memo`。カウントダウンが進むたびに描き直さない）。
 */
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { CAMERA_INVITATION_TEXT } from '../shell/screenTexts';
import { Button } from './controls';
import { colors, fontSize, spacing } from './theme';

export type CameraInvitationCardProps = {
  variant: 'ios' | 'android';
  osHint: boolean;
  onUse: () => void;
  onSkip: () => void;
};

export const CameraInvitationCard = React.memo(function CameraInvitationCard({ variant, osHint, onUse, onSkip }: CameraInvitationCardProps) {
  const body = variant === 'android' ? CAMERA_INVITATION_TEXT.bodyAndroid : CAMERA_INVITATION_TEXT.bodyIos;
  return (
    <View style={styles.card} testID="invitation-card">
      <Text accessible accessibilityRole="header" style={styles.heading} testID="invitation-card-heading">
        {CAMERA_INVITATION_TEXT.heading}
      </Text>
      <Text style={styles.body} testID="invitation-card-body">
        {body}
      </Text>
      {osHint ? (
        <Text style={styles.hint} testID="invitation-card-os-hint">
          {CAMERA_INVITATION_TEXT.osHint}
        </Text>
      ) : null}
      <View style={styles.buttons}>
        <Button label={CAMERA_INVITATION_TEXT.use} onPress={onUse} testID="invitation-card-use" />
        <Button label={CAMERA_INVITATION_TEXT.skip} onPress={onSkip} variant="secondary" testID="invitation-card-skip" />
      </View>
    </View>
  );
});

const styles = StyleSheet.create({
  card: {
    alignSelf: 'stretch',
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: 8,
    borderWidth: 1.5,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  heading: { fontSize: fontSize.body, fontWeight: '700', color: colors.text },
  body: { fontSize: fontSize.body, color: colors.text },
  hint: { fontSize: fontSize.body, color: colors.textMuted },
  buttons: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md, justifyContent: 'center' },
});
