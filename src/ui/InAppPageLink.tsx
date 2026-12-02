/**
 * W1 アプリの中のページへのリンク（プライバシーポリシー・サポート。WF9・PD7。NFR3.5）。
 * 押したらすぐ押せなくする（開いている間は押せない）。押したときに、通信の有無を 1 回だけ確かめ（3 秒で打ち切る）、
 * つながっていなければ M23 を出して開かない。つながっていれば、ページを開く関数で、アプリの中のブラウザを開く。閉じたら、押したリンクにフォーカスを戻す。
 * 住所は `pageUrls.ts` の表から引く（`https://` だけ）。引けなかったら、開かず M23 と警告 `page_open_failed`。
 * 通信の有無・ページを開く関数は、ports（組み立てが渡す）。ここに端末の部品（NetInfo・expo-web-browser）の import は置かない。
 * 時計（`setTimeout`）を使うのは、通信の有無を待つ 3 秒だけ。答えが来たら外す。
 */
import React, { useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { LogSink } from '../shell/logSink';
import { useAnnounceEach } from './announcer';
import { ErrorMessage } from './controls';
import { useFocusOn, usePressOnce } from './hooks';
import { pageUrl, type PageName } from './pageUrls';
import { colors, fontSize, MIN_TOUCH } from './theme';

/** M23 */
export const PAGE_UNAVAILABLE_TEXT = '通信がつながっていないので、ページを開けません';
/** 通信の有無の答えを待つ長さ（ミリ秒）。過ぎたら「つながっていない」とみる */
export const ONLINE_CHECK_TIMEOUT_MS = 3000;

export type PagePorts = {
  /** ページを開く。閉じたとき（iOS）か、開けたとき（Android）に終わる。投げることがある */
  openPage(url: string): Promise<void>;
  /** 今つながっているか（押したときに 1 回） */
  isOnline(): Promise<boolean>;
};

export type InAppPageLinkProps = {
  label: string;
  page: PageName;
  ports: PagePorts;
  log?: LogSink;
  /** テストが差しかえる住所の表（初めは `PAGE_URLS`） */
  table?: Readonly<Record<string, string>>;
  testID: string;
};

async function onlineWithin(isOnline: () => Promise<boolean>): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      isOnline().catch(() => false),
      new Promise<boolean>((resolve) => {
        timer = setTimeout(() => resolve(false), ONLINE_CHECK_TIMEOUT_MS);
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

export function InAppPageLink({ label, page, ports, log, table, testID }: InAppPageLinkProps) {
  const sayEach = useAnnounceEach();
  const linkRef = useRef<unknown>(null);
  const [unavailable, setUnavailable] = useState(false);
  const [closed, setClosed] = useState(0);
  useFocusOn(linkRef, closed);

  const { press, pressing } = usePressOnce(async () => {
    const show = () => {
      setUnavailable(true);
      sayEach(PAGE_UNAVAILABLE_TEXT);
    };
    const url = pageUrl(page, table);
    if (url === undefined) {
      log?.report('page_open_failed', { place: String(page), kind: 'bad_url' });
      show();
      return;
    }
    if (!(await onlineWithin(ports.isOnline))) {
      show();
      return;
    }
    setUnavailable(false);
    try {
      await ports.openPage(url);
    } catch {
      log?.report('page_open_failed', { place: page, kind: 'open' });
      show();
    } finally {
      setClosed((n) => n + 1); // 閉じたら、押したリンクにフォーカスを戻す
    }
  });

  return (
    <View>
      <Pressable
        ref={linkRef as never}
        accessibilityRole="link"
        accessibilityLabel={label}
        accessibilityHint={pressing ? '押せません' : undefined}
        accessibilityState={{ disabled: pressing, busy: pressing }}
        disabled={pressing}
        onPress={() => press()}
        hitSlop={8}
        testID={testID}
        style={styles.link}
      >
        <Text style={[styles.text, pressing && styles.textDisabled]}>{`${label} >`}</Text>
      </Pressable>
      {unavailable ? <ErrorMessage message={PAGE_UNAVAILABLE_TEXT} testID={`${testID}-unavailable`} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  /** 文字だけのリンクも、押せる範囲は 44 pt */
  link: { minHeight: MIN_TOUCH, justifyContent: 'center' },
  text: { fontSize: fontSize.body, color: colors.primary, textDecorationLine: 'underline' },
  textDisabled: { color: colors.disabledText },
});
