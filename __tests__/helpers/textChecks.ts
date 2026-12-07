/**
 * 読み上げ・文字の大きさのテスト（Step 20。AC3.6.3・AC4.1.1・AC4.2.2・AC4.2.3・AC4.5.x）の助け。
 * 見せられるのは、画面の部品が持つ「値」だけ：見える文字・読み上げに渡る文字（`accessibilityLabel`・`accessibilityValue`）・役割・
 * 切れる持ち物（`numberOfLines`・決めた高さ・はみ出しを隠す指定）・押せる範囲の大きさの指定。
 * 本物の VoiceOver・TalkBack の読み方、文字を最大にしたときの実際の折り返しと高さは、ここでは確かめられない（実機が要る）。
 */
import { screen } from '@testing-library/react-native';
import type { TestInstance as ReactTestInstance } from 'test-renderer';
import { StyleSheet } from 'react-native';

import { MIN_TOUCH } from '../../src/ui/theme';

type Node = ReactTestInstance | string;

/** 見える文字：子の文字を、順につなぐ（入れ子の `Text` も） */
export function visibleText(node: Node): string {
  if (typeof node === 'string') return node;
  const children = node.children as Node[];
  return children.map((child) => visibleText(child)).join('');
}

/**
 * 読み上げに渡る文字。`accessibilityLabel` があればそれ、なければ見える文字（部品が読み上げる文字を持たないとき、OS は中の文字を読む）。
 * 読み上げの値（`accessibilityValue.text`）があれば、あとに足す（スライダーなどが、名前のあとに値を読む）
 */
export function spokenText(node: ReactTestInstance): string {
  const { accessibilityLabel, accessibilityValue } = node.props as { accessibilityLabel?: unknown; accessibilityValue?: { text?: string } };
  const base = typeof accessibilityLabel === 'string' ? accessibilityLabel : visibleText(node);
  const value = accessibilityValue?.text;
  return value ? `${base} ${value}` : base;
}

/** 空白（全角・半角・改行）の違いをならして比べる（`toHaveTextContent` と同じ） */
export const squash = (text: string) => text.replace(/\s+/g, ' ').trim();

/**
 * 文（`Text`）を読み上げが受け持つときの文字：自分から外へたどって、最初に読み上げの文字（`accessibilityLabel`）を持つ部品がそれを決める。
 * どれも持たなければ、見える文字（OS は中の文字を読む）。まちがいの文は、`ErrorMessage` が「エラー：」を頭に付けた文字を持つ
 */
export function spokenFor(node: ReactTestInstance): string {
  for (let cur: ReactTestInstance | null = node; cur; cur = cur.parent) {
    const label = (cur.props as { accessibilityLabel?: unknown }).accessibilityLabel;
    if (typeof label === 'string') return label;
  }
  return visibleText(node);
}

/** 自分から外へたどって、最初に見つかった役割（`accessibilityRole`）。なければ undefined */
export function roleOf(node: ReactTestInstance): string | undefined {
  for (let cur: ReactTestInstance | null = node; cur; cur = cur.parent) {
    const role = (cur.props as { accessibilityRole?: unknown }).accessibilityRole;
    if (typeof role === 'string') return role;
  }
  return undefined;
}

const ancestorsOf = (node: ReactTestInstance): ReactTestInstance[] => {
  const chain: ReactTestInstance[] = [];
  for (let cur: ReactTestInstance | null = node; cur; cur = cur.parent) chain.push(cur);
  return chain;
};

/**
 * 文字が切れる持ち物。自分と、その外側の部品（根まで）について、見つけたものの名前の一覧を返す（空が「見つからない」）。
 *  - `numberOfLines`・`ellipsizeMode`（自分とその子の `Text`）：行数で切る
 *  - 決めた高さ `height`・`maxHeight`（数）：中身がはみ出す。`minHeight` は、足りないときに広がるので、含めない
 *  - `overflow: 'hidden'` と、決めた高さ・幅の組み合わせ
 * スクロールの部品（ScrollView・FlatList）の中身は、はみ出してもずらして読めるので、高さの決めがあっても数えない
 */
export function cropRisks(node: ReactTestInstance): string[] {
  const risks: string[] = [];
  const scan = (inst: ReactTestInstance, label: string) => {
    const props = inst.props as { numberOfLines?: unknown; ellipsizeMode?: unknown; style?: unknown };
    if (props.numberOfLines !== undefined) risks.push(`${label}: numberOfLines=${String(props.numberOfLines)}`);
    if (props.ellipsizeMode !== undefined) risks.push(`${label}: ellipsizeMode=${String(props.ellipsizeMode)}`);
    const style = StyleSheet.flatten(props.style as never) as Record<string, unknown> | undefined;
    if (style) {
      if (typeof style.height === 'number') risks.push(`${label}: height=${style.height}`);
      if (typeof style.maxHeight === 'number') risks.push(`${label}: maxHeight=${style.maxHeight}`);
      if (style.overflow === 'hidden' && (typeof style.height === 'number' || typeof style.width === 'number')) risks.push(`${label}: overflow hidden + 決めた大きさ`);
    }
  };
  // 自分と、その中の Text
  const stack: ReactTestInstance[] = [node];
  while (stack.length > 0) {
    const cur = stack.pop()!;
    scan(cur, `${String(cur.type)}#${String((cur.props as { testID?: string }).testID ?? '')}`);
    for (const child of cur.children) if (typeof child !== 'string') stack.push(child);
  }
  // 外側の部品（根まで）。スクロールの部品に着いたら、そこから外は数えない
  for (const outer of ancestorsOf(node).slice(1)) {
    const type = String(outer.type);
    if (/ScrollView|FlatList|RCTScrollView/.test(type)) break;
    const props = outer.props as { style?: unknown };
    const style = StyleSheet.flatten(props.style as never) as Record<string, unknown> | undefined;
    if (!style) continue;
    const label = `外側 ${type}#${String((outer.props as { testID?: string }).testID ?? '')}`;
    if (typeof style.height === 'number') risks.push(`${label}: height=${style.height}`);
    if (typeof style.maxHeight === 'number') risks.push(`${label}: maxHeight=${style.maxHeight}`);
  }
  return risks;
}

/** 押せる範囲の指定（`minHeight`・`minWidth`・`height`・`width` の大きい方。指定がなければ 0）。44 pt 以上かの確かめに使う */
export function touchSize(node: ReactTestInstance): { height: number; width: number } {
  const style = (StyleSheet.flatten((node.props as { style?: unknown }).style as never) ?? {}) as Record<string, unknown>;
  const num = (v: unknown) => (typeof v === 'number' ? v : 0);
  return { height: Math.max(num(style.minHeight), num(style.height)), width: Math.max(num(style.minWidth), num(style.width)) };
}

/**
 * 画面に出ている文（`Text`）の確かめ：同じ文字の `Text` の全部で、(1) 読み上げに渡る文字が、見える文字と同じ（まちがいの文は、`ErrorMessage` が頭に付ける「エラー：」だけ違う）、
 * (2) 文字が切れる持ち物がない。最初の 1 つを返す。画面にその文がなければ、落ちる
 */
export function expectSentence(sentence: string, options: { error?: boolean } = {}): ReactTestInstance {
  const found = screen.getAllByText(sentence) as ReactTestInstance[];
  for (const el of found) {
    expect({ sentence, spoken: squash(spokenFor(el)) }).toEqual({ sentence, spoken: squash(options.error ? `エラー：${sentence}` : sentence) });
    expect({ sentence, risks: cropRisks(el) }).toEqual({ sentence, risks: [] });
  }
  return found[0];
}

/** ボタンとして読まれる（役割 `button`）。押せる範囲が 44 pt 以上（高さ・幅とも）か */
export function isTouchButton(node: ReactTestInstance): { button: boolean; tall: boolean; wide: boolean } {
  const { height, width } = touchSize(node);
  return { button: (node.props as { accessibilityRole?: string }).accessibilityRole === 'button', tall: height >= MIN_TOUCH, wide: width >= MIN_TOUCH };
}
