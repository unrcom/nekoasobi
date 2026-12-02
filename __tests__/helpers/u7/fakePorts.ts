/**
 * U7 のテストの助け：通信の有無（NetInfo）・ページを開く関数・AppState・読み上げ・ログの出し口の偽物（LC11）。
 * 本物の端末の部品には触れない。呼んだ数・順を記録する。
 */
import type { LogEvent, LogFields, LogSink } from '../../../src/shell/logSink';

/** U6 の `createNetInfoPort()` と同じ形（`isOnline` と、つながったときの知らせ）の偽物 */
export type FakeNetInfo = {
  isOnline(): Promise<boolean>;
  subscribe(onRestored: () => void): () => void;
  /** オンラインかを決める。オフ → オンに変えると、聞き手に知らせる（本物と同じ。オフのままの知らせは出さない） */
  setOnline(online: boolean): void;
  listenerCount(): number;
  /** 聞き手を登録した数（累計。「聞き耳は 1 つ」の確かめ） */
  subscribeCalls(): number;
};

export function createFakeNetInfo(initialOnline = true): FakeNetInfo {
  let online = initialOnline;
  let subscribed = 0;
  const listeners = new Set<() => void>();
  return {
    async isOnline() {
      return online;
    },
    subscribe(onRestored) {
      subscribed += 1;
      listeners.add(onRestored);
      return () => void listeners.delete(onRestored);
    },
    setOnline(next) {
      const wasOnline = online;
      online = next;
      if (!wasOnline && next) for (const l of [...listeners]) l();
    },
    listenerCount: () => listeners.size,
    subscribeCalls: () => subscribed,
  };
}

/** ページを開く関数（`expo-web-browser` の `openBrowserAsync` に当たる）の偽物。開いた住所を記録する */
export type FakePageOpener = {
  open(url: string): Promise<void>;
  opened: string[];
  failNext(error?: Error): void;
  holdNext(): { finish(): void };
};

export function createFakePageOpener(): FakePageOpener {
  const opened: string[] = [];
  let failure: Error | undefined;
  let hold: Promise<void> | undefined;
  return {
    opened,
    async open(url) {
      opened.push(url);
      if (failure) {
        const error = failure;
        failure = undefined;
        throw error;
      }
      if (hold) {
        const wait = hold;
        hold = undefined;
        await wait;
      }
    },
    failNext(error = new Error('open failed')) {
      failure = error;
    },
    holdNext() {
      let release: () => void = () => undefined;
      hold = new Promise<void>((resolve) => {
        release = resolve;
      });
      return { finish: () => release() };
    },
  };
}

export type AppStateValue = 'active' | 'background' | 'inactive';

/**
 * AppState の偽物。`addEventListener('change', 受け手)` の受け手を取り出し、`emit` で送る（NFR3.2 の確かめ）。
 * 本物の `AppState` に差し込むには、テストの側で `jest.spyOn(AppState, 'addEventListener').mockImplementation(fake.addEventListener)`
 * （戻すのは `mockRestore`）。差し込めることは、`__tests__/helpers/u7/probe.test.tsx` で確かめた。
 */
export type FakeAppState = {
  currentState: AppStateValue;
  emit(state: AppStateValue): void;
  listenerCount(): number;
  /** 受け手を足した数（累計） */
  addCalls(): number;
  addEventListener(type: string, listener: (state: AppStateValue) => void): { remove(): void };
};

export function createFakeAppState(initial: AppStateValue = 'active'): FakeAppState {
  const listeners = new Set<(state: AppStateValue) => void>();
  let adds = 0;
  const fake: FakeAppState = {
    currentState: initial,
    emit(state) {
      fake.currentState = state;
      for (const l of [...listeners]) l(state);
    },
    listenerCount: () => listeners.size,
    addCalls: () => adds,
    addEventListener(_type, listener) {
      adds += 1;
      listeners.add(listener);
      return { remove: () => void listeners.delete(listener) };
    },
  };
  return fake;
}

/** 読み上げ（`AccessibilityInfo.announceForAccessibility` に当たる）の偽物。読み上げた文を順に記録する */
export type FakeAnnounce = {
  announce(message: string): void;
  messages: string[];
};

export function createFakeAnnounce(): FakeAnnounce {
  const messages: string[] = [];
  return { messages, announce: (message) => void messages.push(message) };
}

/** ログの出し口の偽物。出された出来事と、clear された名前を記録する（1 回だけの覚えは持たない。出し口の確かめは UT-16） */
export type RecordingLogSink = LogSink & {
  reports: { event: LogEvent; fields?: LogFields }[];
  cleared: LogEvent[];
  /** その出来事が出た数 */
  count(event: LogEvent): number;
};

export function createRecordingLogSink(): RecordingLogSink {
  const reports: RecordingLogSink['reports'] = [];
  const cleared: LogEvent[] = [];
  return {
    reports,
    cleared,
    report(event, fields) {
      reports.push({ event, fields });
    },
    clear(event) {
      cleared.push(event);
    },
    count: (event) => reports.filter((r) => r.event === event).length,
  };
}
