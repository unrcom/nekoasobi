/**
 * U8 のテストの助け：`RecordSyncForPlay` の偽物。**U6 の本物の型（`recordSyncTypes.ts`）から作る**ので、
 * `recordState` などを欠くと、型の確かめ（`tsc`・`U8-UT-08:`）が落ちる。
 *  - 返事の種類・返らない・投げる・知らない値・変わり目の知らせを、テストから決める
 */
import type { NewRecord } from '../../../src/domain/records';
import type { RecordState, RecordSyncEvent, RecordSyncForPlay } from '../../../src/account/recordSyncTypes';
import type { SaveOutcome, SaveResult } from '../../../src/account/types';

export type FakeRecordSync = RecordSyncForPlay & {
  /** 受けた記録（順に） */
  saved: NewRecord[];
  /** 受けた仮の記録（`saveDraft`。順に。B-10） */
  drafts: NewRecord[];
  /** 次の `saveDraft` の決め方。既定は `ok`。`'throw'` は同期で投げる・`'reject'` は約束が失敗 */
  nextDraft: 'ok' | 'throw' | 'reject';
  /** 次の `saveRecord` の返事の決め方。既定は `kept`。`'throw'` は同期で投げる・`'reject'` は約束が失敗・`'never'` は返らない・`'unknown'` は型にない値 */
  next: SaveOutcome | 'throw' | 'reject' | 'never' | 'unknown';
  /** clientId ごとの今の状態（`recordState` の答え。なければ `unknown`） */
  states: Map<string, RecordState>;
  /** 変わり目の知らせを送る */
  emit(event: RecordSyncEvent): void;
  listenerCount(): number;
  /** `saveRecord` が呼ばれたときの、その場の呼び出しの順の印（テストが並びを見るのに使う） */
  calls: string[];
};

export function createFakeRecordSync(): FakeRecordSync {
  const listeners = new Set<(event: RecordSyncEvent) => void>();
  const fake: FakeRecordSync = {
    saved: [],
    drafts: [],
    nextDraft: 'ok',
    next: 'kept',
    states: new Map(),
    calls: [],
    saveDraft(record) {
      fake.calls.push('saveDraft');
      fake.drafts.push(record);
      if (fake.nextDraft === 'throw') throw new Error('draft-threw');
      if (fake.nextDraft === 'reject') return Promise.reject(new Error('draft-rejected'));
      return Promise.resolve();
    },
    saveRecord(record) {
      fake.calls.push('saveRecord');
      fake.saved.push(record);
      const mode = fake.next;
      if (mode === 'throw') throw new Error('save-threw');
      if (mode === 'reject') return Promise.reject(new Error('save-rejected'));
      if (mode === 'never') return new Promise<SaveResult>(() => undefined);
      const outcome = (mode === 'unknown' ? 'weird' : mode) as SaveOutcome;
      if (!fake.states.has(record.clientId)) fake.states.set(record.clientId, outcome === 'sent' ? 'sent' : outcome === 'kept' ? 'kept' : outcome === 'discarded' ? 'discarded' : 'failed');
      return Promise.resolve({ clientId: record.clientId, outcome });
    },
    recordState: (clientId) => fake.states.get(clientId) ?? 'unknown',
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    emit(event) {
      if (event.clientId !== undefined && event.state !== undefined) fake.states.set(event.clientId, event.state);
      for (const l of [...listeners]) l(event);
    },
    listenerCount: () => listeners.size,
  };
  return fake;
}

/** 投げる LogSink（出し口が投げても、結果を変えないことを確かめる。SD6） */
import type { LogSink } from '../../../src/shell/logSink';
export function createThrowingLogSink(): LogSink & { attempts: number } {
  const sink = {
    attempts: 0,
    report() {
      sink.attempts += 1;
      throw new Error('log-threw');
    },
    clear() {
      sink.attempts += 1;
      throw new Error('log-threw');
    },
  };
  return sink;
}
