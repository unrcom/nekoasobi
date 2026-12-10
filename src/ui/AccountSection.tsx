/**
 * AccountSection（S0・S9 のアカウントのまとまり。FR8.9・FR9.1・FR9.2・FR9.7。機能の仕様の 4.4 の表）。
 * 状態は AppState から渡してもらう（ここでは、押せるか・何を出すかの形だけを決める）。文は 1 か所の定数（`ACCOUNT_TEXT`。SD10）。
 *   S9  pending                  ボタンをすべて押せなくし、M11
 *   S9  anonymous                「記録を守る」（見出し・説明・サインインのボタン）と「記録とアカウントを消す」だけ。結果の文があれば、まとまりの下に。
 *                                サインインのボタンは `onRestore`（まとめる道。`restore_merge`）だけに結ぶ（0.3.1。OQ9。つなぐ道は S9 からは通らない）
 *   S9  linked                   「○○ のアカウントにつないでいます」とアドレス・「アカウントを切り替える」（見出しの下に Apple・Google のボタン）・「ログアウト」・
 *                                「記録とアカウントを消す」の順（U5。BR4.1。切り替えとログアウトは、linked のときだけ描く・読み上げにも入れない）
 *   S9  サインインしている間      ボタンをすべて押せなくし、M3（待つ間の文）。切り替えの間は「サインインしています」（U5。BR4.5）
 *   S0                           「前に使っていたアカウントで入る」だけ（Apple は iOS だけ）。はじめる・説明・わけの 1 行は WelcomeScreen
 * Android の S0 は Google だけと M30（Apple のボタンも Apple の文もない）。S9 に M30 は出さない（0.3.1。v1.0 は iOS だけ）。
 * Apple と Google のボタンは、同じ大きさ（同じ部品・同じ種類）。Apple の公式のボタンは、S0・S9 とも `SIGN_IN`（文はシステムが出す）。
 */
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';

import type { Provider } from '../account/types';
import { LOGOUT_TEXT } from '../shell/settingsTexts';
import { AppleButton } from './AppleButton';
import { Button, ErrorMessage, StatusText, SubHeading } from './controls';
import { colors, fontSize, PROVIDER_BUTTON_HEIGHT, PROVIDER_BUTTON_RADIUS, spacing } from './theme';

/** 文は、ここだけに置く（SD10） */
export const ACCOUNT_TEXT = {
  /** M3：サインインしている間（S9 の「記録を守る」・S0 のサインイン） */
  M3: 'サインインして、記録をまとめています',
  /** M4：`link`（つなぐ）の待つ間。S9 のボタンは `link` を通さなくなったので、S9 からは出ない（サービスの `link` は残す） */
  M4: 'つないでいます',
  M11: '通信がつながると使えます',
  M30: 'Apple でサインインした記録は、Android では使えません。',
  protectHeading: '記録を守る',
  protectBoth:
    'アプリを消したときや端末を替えたときに、同じ記録を使うには、Apple か Google のアカウントでサインインしておいてください。ほかの端末ですでにサインインしているアカウントなら、この端末の記録も、そのアカウントにまとめます。',
  protectGoogleOnly:
    'アプリを消したときや端末を替えたときに、同じ記録を使うには、Google のアカウントでサインインしておいてください。ほかの端末ですでにサインインしているアカウントなら、この端末の記録も、そのアカウントにまとめます。',
  restoreHeading: '前に使っていたアカウントで入る',
  linkedApple: 'Apple のアカウントにつないでいます',
  linkedGoogle: 'Google のアカウントにつないでいます',
  appleRelay: '（Apple の転送用のアドレスです）',
  deleteButton: '記録とアカウントを消す',
  /** 切り替えの待つ間の文（U5。BR4.5。案。M3「…記録をまとめています」は、まとめないので合わない） */
  switching: 'サインインしています',
  // Apple のボタンの文は、ここに書かない（公式のボタンがシステムの言葉で出す。本人の決め：メッセージ 2e58c9c1）
  /** Google のボタン（S9 の「記録を守る」・S0。押す前に、記録の有無を約束しない文） */
  signIn: { google: 'Google でサインイン' },
} as const;

/** Apple でメールを非公開にしたときの転送用のアドレスか */
export function isAppleRelayAddress(email: string | undefined): boolean {
  return typeof email === 'string' && /@privaterelay\.appleid\.com$/i.test(email.trim());
}

/**
 * 今の操作：none＝なし／linking＝つないでいる（M4）／restoring＝サインインして、まとめている・入っている（M3）／deleting＝消している（S9a が出ている。ボタンを押せなくする）／
 * loggingOut＝ログアウトしている（M70。S9b が出ている。U5）／switching＝切り替えている（サインインしています。U5）
 */
export type AccountActivity = 'none' | 'linking' | 'restoring' | 'deleting' | 'loggingOut' | 'switching';

export type AccountSectionProps = {
  place: 'welcome' | 'settings';
  /** `boundary.readProviders` を通した値。空ならサインインのボタンを出さない */
  providers: readonly Provider[];
  /** S9 の見せ方を決める。welcome では使わない */
  phase?: 'pending' | 'anonymous' | 'linked';
  linkedProvider?: Provider;
  linkedEmail?: string;
  activity: AccountActivity;
  /** 結果の文（M6・M8・M9・M10・M63 など）。まとまりの下に出す。ない・空なら出さない */
  result?: { text: string; tone: 'error' | 'info' };
  /** サインインのボタンを押したとき。S9 の「記録を守る」も、S0 のサインインも、これを呼ぶ（S9 は `restore_merge`・S0 は `restore_welcome` に結ぶのは呼び手） */
  onRestore: (provider: Provider) => void;
  /** U5：「アカウントを切り替える」の見出しの下の Apple・Google のボタンを押したとき（linked の S9 だけ） */
  onSwitch?: (provider: Provider) => void;
  /** U5：「ログアウト」を押したとき（S9b を開く。操作は、まだ始めない。linked の S9 だけ） */
  onLogout?: () => void;
  onDelete: () => void;
  /** 真のとき、待つ間の文と結果の文を、このまとまりの中に出さない（S0 は、「はじめる」の上に自分で出す。mockups の S0） */
  hideStatus?: boolean;
  /** つないだあと、フォーカスを移す先（「○○ のアカウントにつないでいます」の文。S9 の `useFocusOn`） */
  linkedFocusRef?: React.RefObject<unknown>;
  /** 「記録とアカウントを消す」のボタン（S9a を閉じたあと、フォーカスを戻す先） */
  deleteButtonRef?: React.RefObject<unknown>;
  testID?: string;
};

export function AccountSection(props: AccountSectionProps) {
  const { place, providers, phase, activity, result, testID = 'account-section' } = props;
  const hasApple = providers.includes('apple');
  const androidNote = !hasApple; // Apple がない（Android）形では、S0 に M30 を出す（S9 には出さない）
  const pending = place === 'settings' && phase === 'pending';
  const busy = activity !== 'none';
  const allOff = pending || busy;
  const waiting =
    activity === 'linking'
      ? ACCOUNT_TEXT.M4
      : activity === 'restoring'
        ? ACCOUNT_TEXT.M3
        : activity === 'switching'
          ? ACCOUNT_TEXT.switching
          : activity === 'loggingOut'
            ? LOGOUT_TEXT.M70
            : undefined;

  /**
   * サインインのボタン 1 つ。S0 は `restore`、S9 の「記録を守る」は `protect`（見分けの名前だけ違う。押したら、どちらも `onRestore`）。
   * S9 の linked の「アカウントを切り替える」は `switch`（押したら `onSwitch`。U5。「記録を守る」と同じ並び・同じ大きさ）。
   * Apple は公式のボタン（どちらも SIGN_IN。文は書かない。0.3.1：S9 は CONTINUE をやめた。ボタンの文を「Google でサインイン」にそろえたため）、
   * Google はふつうのボタン。2 つは、同じ高さ・同じ幅・同じ角の丸み（`PROVIDER_BUTTON_*`。UT-21）。
   */
  const providerButton = (p: Provider, kind: 'protect' | 'restore' | 'switch') => {
    const id = `${testID}-${kind}-${p}`;
    const onPress = () => (kind === 'switch' ? props.onSwitch?.(p) : props.onRestore(p));
    if (p === 'apple') {
      return (
        <View key={p} style={styles.provider}>
          <AppleButton kind="restore" disabled={allOff} onPress={onPress} testID={id} />
        </View>
      );
    }
    return (
      <Button
        key={p}
        label={ACCOUNT_TEXT.signIn.google}
        variant="secondary"
        disabled={allOff}
        onPress={onPress}
        testID={id}
        style={[styles.provider, styles.providerSize]}
      />
    );
  };

  // S0 だけのまとまり（S9 には出さない）
  const restoreBlock = (
    <View style={styles.block}>
      <SubHeading>{ACCOUNT_TEXT.restoreHeading}</SubHeading>
      {providers.map((p) => providerButton(p, 'restore'))}
      {androidNote ? <Text style={styles.note}>{ACCOUNT_TEXT.M30}</Text> : null}
    </View>
  );

  if (place === 'welcome') {
    return (
      <View testID={testID}>
        {restoreBlock}
        {waiting && !props.hideStatus ? <StatusText text={waiting} testID={`${testID}-status`} /> : null}
        {result && !props.hideStatus ? <ResultText result={result} testID={`${testID}-result`} /> : null}
      </View>
    );
  }

  if (phase === 'linked') {
    const providerText = props.linkedProvider === 'apple' ? ACCOUNT_TEXT.linkedApple : ACCOUNT_TEXT.linkedGoogle;
    const relay = props.linkedProvider === 'apple' && isAppleRelayAddress(props.linkedEmail);
    return (
      <View testID={testID}>
        <SubHeading>アカウント</SubHeading>
        <Text ref={props.linkedFocusRef as never} accessible style={styles.body}>
          {providerText}
        </Text>
        {props.linkedEmail ? <Text style={styles.email}>{props.linkedEmail}</Text> : null}
        {relay ? <Text style={styles.note}>{ACCOUNT_TEXT.appleRelay}</Text> : null}
        {/* U5（BR4.1）：切り替え（見出しの下に Apple・Google。Android は Google だけ）→ ログアウト → 消す、の順。確認の画面は、ログアウトだけ */}
        <View style={styles.block} testID={`${testID}-switch-block`}>
          <Text style={styles.body} testID={`${testID}-switch`}>
            {LOGOUT_TEXT.switchButton}
          </Text>
          {providers.map((p) => providerButton(p, 'switch'))}
        </View>
        {waiting ? <StatusText text={waiting} testID={`${testID}-status`} /> : null}
        {result ? <ResultText result={result} testID={`${testID}-result`} /> : null}
        <Button
          label={LOGOUT_TEXT.logoutButton}
          variant="secondary"
          disabled={allOff}
          onPress={() => props.onLogout?.()}
          testID={`${testID}-logout`}
          style={styles.provider}
        />
        <Button
          label={ACCOUNT_TEXT.deleteButton}
          variant="dangerOutline"
          disabled={allOff}
          onPress={props.onDelete}
          testID={`${testID}-delete`}
          style={styles.provider}
          buttonRef={props.deleteButtonRef}
        />
      </View>
    );
  }

  // pending と anonymous（つないでいない）
  return (
    <View testID={testID}>
      <SubHeading>アカウント</SubHeading>
      <View style={styles.block}>
        <Text style={styles.body}>{ACCOUNT_TEXT.protectHeading}</Text>
        <Text style={styles.note}>{hasApple ? ACCOUNT_TEXT.protectBoth : ACCOUNT_TEXT.protectGoogleOnly}</Text>
        {providers.map((p) => providerButton(p, 'protect'))}
      </View>
      {pending ? <StatusText text={ACCOUNT_TEXT.M11} testID={`${testID}-status`} /> : null}
      {waiting ? <StatusText text={waiting} testID={`${testID}-status`} /> : null}
      {result ? <ResultText result={result} testID={`${testID}-result`} /> : null}
      <Button
        label={ACCOUNT_TEXT.deleteButton}
        variant="dangerOutline"
        disabled={allOff}
        onPress={props.onDelete}
        testID={`${testID}-delete`}
        style={styles.provider}
        buttonRef={props.deleteButtonRef}
      />
    </View>
  );
}

function ResultText({ result, testID }: { result: { text: string; tone: 'error' | 'info' }; testID: string }) {
  return result.tone === 'error' ? <ErrorMessage message={result.text} testID={testID} /> : <StatusText text={result.text} testID={testID} />;
}

const styles = StyleSheet.create({
  block: { marginBottom: spacing.md },
  body: { fontSize: fontSize.body, color: colors.text, marginBottom: spacing.xs },
  email: { fontSize: fontSize.body, color: colors.text, marginBottom: spacing.xs },
  note: { fontSize: fontSize.caption, color: colors.textMuted, marginBottom: spacing.sm },
  /** Apple・Google・消すのボタンの間は 8 pt 以上 */
  provider: { marginTop: spacing.sm },
  /** Google のボタン：Apple の公式のボタンと同じ高さ・同じ幅・同じ角の丸み */
  providerSize: { width: '100%', minHeight: PROVIDER_BUTTON_HEIGHT, borderRadius: PROVIDER_BUTTON_RADIUS },
});
