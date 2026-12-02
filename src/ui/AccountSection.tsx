/**
 * AccountSection（S0・S9 のアカウントのまとまり。FR8.9・FR9.1・FR9.2・FR9.7。機能の仕様の 4.4 の表）。
 * 状態は AppState から渡してもらう（ここでは、押せるか・何を出すかの形だけを決める）。文は 1 か所の定数（`ACCOUNT_TEXT`。SD10）。
 *   S9  pending                  ボタンをすべて押せなくし、M11
 *   S9  anonymous                「記録を守る」（つなぐ）・「前の記録を戻す」・「記録とアカウントを消す」。結果の文があれば、まとまりの下に
 *   S9  linked                   「○○ のアカウントにつないでいます」とアドレス・「記録とアカウントを消す」だけ
 *   S9  つないでいる間・戻している間  ボタンをすべて押せなくし、M4 か M3（待つ間の文）
 *   S0                           「前の記録を戻す」だけ（Apple は iOS だけ）。はじめる・説明・わけの 1 行は WelcomeScreen
 * Android は Google だけと M30（Apple のボタンも Apple の文もない）。Apple と Google のボタンは、同じ大きさ（同じ部品・同じ種類）。
 */
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';

import type { Provider } from '../account/types';
import { AppleButton } from './AppleButton';
import { Button, ErrorMessage, StatusText, SubHeading } from './controls';
import { colors, fontSize, PROVIDER_BUTTON_HEIGHT, PROVIDER_BUTTON_RADIUS, spacing } from './theme';

/** 文は、ここだけに置く（SD10） */
export const ACCOUNT_TEXT = {
  M3: '記録を戻しています',
  M4: 'つないでいます',
  M11: '通信がつながると使えます',
  M30: 'Apple のアカウントにつないだ記録は、Android では戻せません。',
  protectHeading: '記録を守る',
  protectBoth: 'アプリを消したときや端末を替えたときに記録を戻すには、先に Apple か Google のアカウントにつないでおいてください。',
  protectGoogleOnly: 'アプリを消したときや端末を替えたときに記録を戻すには、先に Google のアカウントにつないでおいてください。',
  restoreHeading: '前の記録を戻す',
  linkedApple: 'Apple のアカウントにつないでいます',
  linkedGoogle: 'Google のアカウントにつないでいます',
  appleRelay: '（Apple の転送用のアドレスです）',
  deleteButton: '記録とアカウントを消す',
  // Apple のボタンの文は、ここに書かない（公式のボタンがシステムの言葉で出す。本人の決め：メッセージ 2e58c9c1）
  link: { google: 'Google のアカウントにつなぐ' },
  restore: { google: 'Google で前の記録を戻す' },
} as const;

/** Apple でメールを非公開にしたときの転送用のアドレスか */
export function isAppleRelayAddress(email: string | undefined): boolean {
  return typeof email === 'string' && /@privaterelay\.appleid\.com$/i.test(email.trim());
}

/** 今の操作：none＝なし／linking＝つないでいる（M4）／restoring＝記録を戻している（M3）／deleting＝消している（S9a が出ている。ボタンを押せなくする） */
export type AccountActivity = 'none' | 'linking' | 'restoring' | 'deleting';

export type AccountSectionProps = {
  place: 'welcome' | 'settings';
  /** `boundary.readProviders` を通した値。空ならサインインのボタンを出さない */
  providers: readonly Provider[];
  /** S9 の見せ方を決める。welcome では使わない */
  phase?: 'pending' | 'anonymous' | 'linked';
  linkedProvider?: Provider;
  linkedEmail?: string;
  activity: AccountActivity;
  /** 結果の文（M6・M7・M8・M9・M10）。まとまりの下に出す。ない・空なら出さない */
  result?: { text: string; tone: 'error' | 'info' };
  onLink: (provider: Provider) => void;
  onRestore: (provider: Provider) => void;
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
  const androidNote = !hasApple; // Apple がない（Android）形では、M30 を出す
  const pending = place === 'settings' && phase === 'pending';
  const busy = activity !== 'none';
  const allOff = pending || busy;
  const waiting = activity === 'linking' ? ACCOUNT_TEXT.M4 : activity === 'restoring' ? ACCOUNT_TEXT.M3 : undefined;

  /**
   * サインインのボタン 1 つ。Apple は公式のボタン（つなぐ＝CONTINUE・戻す＝SIGN_IN。文は書かない）、Google はふつうのボタン。
   * 2 つは、同じ高さ・同じ幅・同じ角の丸み（`PROVIDER_BUTTON_*`。UT-21）。
   */
  const providerButton = (p: Provider, kind: 'link' | 'restore') => {
    const id = `${testID}-${kind}-${p}`;
    const onPress = () => (kind === 'link' ? props.onLink(p) : props.onRestore(p));
    if (p === 'apple') {
      return (
        <View key={p} style={styles.provider}>
          <AppleButton kind={kind} disabled={allOff} onPress={onPress} testID={id} />
        </View>
      );
    }
    return (
      <Button
        key={p}
        label={ACCOUNT_TEXT[kind].google}
        variant="secondary"
        disabled={allOff}
        onPress={onPress}
        testID={id}
        style={[styles.provider, styles.providerSize]}
      />
    );
  };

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

  // pending と anonymous（つないでいない）
  return (
    <View testID={testID}>
      <SubHeading>アカウント</SubHeading>
      <View style={styles.block}>
        <Text style={styles.body}>{ACCOUNT_TEXT.protectHeading}</Text>
        <Text style={styles.note}>{hasApple ? ACCOUNT_TEXT.protectBoth : ACCOUNT_TEXT.protectGoogleOnly}</Text>
        {providers.map((p) => providerButton(p, 'link'))}
      </View>
      {restoreBlock}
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
