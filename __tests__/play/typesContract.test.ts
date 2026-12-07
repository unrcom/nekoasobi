/**
 * U8-UT-08: U6 の口の型（`RecordSyncForPlay`。C-B6）の確かめ。U8 が使う口は `saveRecord`・`recordState`・`subscribe` の 3 つだけ。
 * `recordState` を欠く偽物は、型の確かめ（`tsc`。下の `@ts-expect-error`）が落ちる。`@ts-expect-error` が「効かなかった」ときも、`tsc` が落ちる
 * （つまり、`recordState` を欠いても通る型になったら、この確かめが落ちて気づける）。
 * `RecordState` の 6 つの値（`unsaved` を含む）が、型から外れないことも見る。
 */
import type { RecordState, RecordSyncForPlay } from '../../src/account/recordSyncTypes';
import { createFakeRecordSync } from '../helpers/u8/fakeRecordSync';

const ALL_STATES: readonly RecordState[] = ['sent', 'kept', 'failed', 'discarded', 'unsaved', 'unknown'];

describe('U8-UT-08: RecordSyncForPlay の型', () => {
  it('U8-UT-08: recordState を欠く偽物は、型の確かめが落ちる（@ts-expect-error）。3 つの口がそろった偽物は通る', () => {
    // @ts-expect-error recordState がないので、RecordSyncForPlay に入らない
    const lacking: RecordSyncForPlay = { saveRecord: async (r) => ({ clientId: r.clientId, outcome: 'kept' }), saveDraft: async () => undefined, subscribe: () => () => undefined };
    expect(lacking).toBeDefined();
    const whole: RecordSyncForPlay = createFakeRecordSync();
    expect(typeof whole.saveRecord).toBe('function');
    expect(typeof whole.saveDraft).toBe('function');
    expect(typeof whole.recordState).toBe('function');
    expect(typeof whole.subscribe).toBe('function');
  });

  it('U8-UT-08: 偽物の recordState は、6 つの値を返せる（unsaved を含む）。覚えていない clientId は unknown', () => {
    const fake = createFakeRecordSync();
    ALL_STATES.forEach((state, i) => fake.states.set(`c${i}`, state));
    expect(ALL_STATES.map((_s, i) => fake.recordState(`c${i}`))).toEqual([...ALL_STATES]);
    expect(fake.recordState('never-saved')).toBe('unknown');
  });
});
