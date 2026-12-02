/**
 * 読み上げの 1 つの仕組み（PD4・TS5・SD11。UT-27）。待つ間の文と結果の文は、すべてここを通る。
 *   (1) 同じ「操作の番号 seq ＋ 文の ID」の組は、1 回だけ読む（読んだ組を持つ）
 *   (2) アプリが前面（active）でないときは、読まずにため、active になったときに読む（1 つの操作につき 1 つ。あとの結果が来たら、前のためた文は捨てる）
 *   (3) 描き直しでは読まない（組が同じなら読まない）
 * 覚えは「今の操作」と「1 つ前の操作」だけ。`accessibilityLiveRegion` と同じ文に重ねない（Android で 2 度読まれるため）。
 * 読み上げの関数が投げても、結果は変わらない（読み上げが出ないだけ。`onError` を 1 回呼ぶ）。
 * 聞き耳（AppState）は、アプリに 1 つ（AppStateProvider が作る）。部品ごとに作らない（UT-23）。
 */
import React, { createContext, useContext } from 'react';
import { AccessibilityInfo } from 'react-native';

export type Announcer = {
  /** 読む。同じ組は 1 回だけ。active でなければ、ためる */
  say(seq: number, messageId: string, text: string): void;
  /**
   * 押すたびに読む文（Stepper の「押せないわけ」）。組の覚えには入れない。押した本人は前面にいるので、前面でないときは読まずに捨てる。
   * 読み上げの関数が投げても、投げない。
   */
  sayEach(text: string): void;
  /** アプリの前面・後ろが変わったことを伝える（AppStateProvider の聞き耳が呼ぶ。active になると、ためた文を読む） */
  setActive(active: boolean): void;
  /** 覚えている操作の番号の数（今と 1 つ前だけ。UT-23：2 組より増えない） */
  remembered(): number;
};

export type AnnouncerDeps = {
  speak(text: string): void;
  /** 今、前面か（初めの値） */
  initialActive?: boolean;
  /** 読み上げの関数が投げたとき 1 回呼ぶ（警告用。呼ばなくてもよい） */
  onError?(error: unknown): void;
};

export function createAnnouncer(deps: AnnouncerDeps): Announcer {
  let active = deps.initialActive ?? true;
  /** 操作の番号 → その操作で読んだ（か、ためた）文の ID の集合。新しい 2 つの番号だけ持つ */
  const seen = new Map<number, Set<string>>();
  let pending: { seq: number; id: string; text: string } | undefined;

  const speak = (text: string) => {
    try {
      deps.speak(text);
    } catch (error) {
      try {
        deps.onError?.(error);
      } catch {
        // 警告の出し口が投げても、結果は変えない
      }
    }
  };

  const prune = () => {
    const seqs = [...seen.keys()].sort((a, b) => a - b);
    while (seqs.length > 2) seen.delete(seqs.shift() as number);
  };

  return {
    say(seq, messageId, text) {
      let ids = seen.get(seq);
      if (ids?.has(messageId)) return;
      if (!ids) {
        ids = new Set();
        seen.set(seq, ids);
        prune();
      }
      ids.add(messageId);
      if (!active) {
        pending = { seq, id: messageId, text }; // あとの結果が来たら、前のためた文は捨てる
        return;
      }
      pending = undefined;
      speak(text);
    },
    sayEach(text) {
      if (active) speak(text);
    },
    setActive(next) {
      active = next;
      if (next && pending) {
        const { text } = pending;
        pending = undefined;
        speak(text);
      }
    },
    remembered: () => seen.size,
  };
}

/** 初めの値は、いつも前面とみなし、端末の読み上げに渡す（テストや、AppStateProvider の外の部品用）。本物は AppStateProvider が差しかえる */
const fallback: Announcer = createAnnouncer({
  speak: (text) => AccessibilityInfo.announceForAccessibility(text),
});

export const AnnouncerContext = createContext<Announcer>(fallback);

export function useAnnounce(): Announcer['say'] {
  const announcer = useContext(AnnouncerContext);
  return announcer.say;
}

/** 押すたびに読む文用（`Announcer.sayEach`）。組の覚えは使わない */
export function useAnnounceEach(): Announcer['sayEach'] {
  return useContext(AnnouncerContext).sayEach;
}

export function AnnouncerProvider({ announcer, children }: { announcer: Announcer; children: React.ReactNode }) {
  return React.createElement(AnnouncerContext.Provider, { value: announcer }, children);
}
