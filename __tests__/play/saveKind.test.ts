import type { RecordState } from '../../src/account/recordSyncTypes';
import { saveKindOf, type SaveKind } from '../../src/play/saveKind';
import type { SaveReply } from '../../src/state/resultStore';

// U6 の RecordState の全部の値。U6 が値を足すと、この型の確かめが落ちる（U8-IT-04）。
const ALL_STATES: Record<RecordState, true> = { sent: true, kept: true, failed: true, discarded: true, unsaved: true, unknown: true };
const STATES = Object.keys(ALL_STATES) as RecordState[];

describe('saveKindOf（SD2・SD3）', () => {
  it('U8-UT-09: (1) kept のあと sent・(3) failed のあと sent → sent', () => {
    expect(saveKindOf(saveKindOf('none', 'kept', 'kept'), 'kept', 'sent')).toBe('sent');
    expect(saveKindOf('failed', 'failed', 'sent')).toBe('sent');
  });

  it('U8-UT-09: (2) kept のあと discarded・(4) failed のあと discarded → discarded', () => {
    expect(saveKindOf('kept', 'kept', 'discarded')).toBe('discarded');
    expect(saveKindOf('failed', 'failed', 'discarded')).toBe('discarded');
  });

  it('U8-UT-09: (2) unsaved は kept に倒さない。返事が failed でも、recordState の unsaved を先に読む（M62 にする）', () => {
    expect(saveKindOf('none', 'failed', 'unsaved')).toBe('unsaved');
    expect(saveKindOf('none', 'kept', 'unsaved')).toBe('unsaved');
    expect(saveKindOf('none', undefined, 'unsaved')).toBe('unsaved');
    expect(saveKindOf('none', 'threw', 'unsaved')).toBe('unsaved');
  });

  it('U8-UT-09: (8)(9) unsaved のあと、kept・sent・discarded・failed に変われる（unsaved は終わりの状態ではない）', () => {
    for (const next of ['kept', 'sent', 'discarded', 'failed'] as const) expect(saveKindOf('unsaved', 'failed', next)).toBe(next);
  });

  it('U8-UT-11: sent・discarded は終わりの状態。そのあと別の値が来ても戻さない', () => {
    for (const state of STATES) {
      expect(saveKindOf('discarded', 'sent', state)).toBe('discarded');
      expect(saveKindOf('sent', 'kept', state)).toBe('sent');
    }
  });

  it('U8-UT-09: (7) recordState が unknown のときは、saveRecord の返事を使う（threw は failed）。返事もなければ none', () => {
    const replies: [SaveReply, SaveKind][] = [
      ['sent', 'sent'],
      ['kept', 'kept'],
      ['failed', 'failed'],
      ['discarded', 'discarded'],
      ['threw', 'failed'],
    ];
    for (const [reply, expected] of replies) expect(saveKindOf('none', reply, 'unknown')).toBe(expected);
    expect(saveKindOf('none', undefined, 'unknown')).toBe('none');
  });

  it('U8-IT-04: U6 の recordState の全部の値を扱う。知らない値が実行時に来たら、unknown と同じに返事を使う', () => {
    for (const state of STATES) {
      const kind = saveKindOf('none', undefined, state);
      expect(kind).toBe(state === 'unknown' ? 'none' : state);
    }
    expect(saveKindOf('none', 'kept', 'weird' as never)).toBe('kept');
    expect(saveKindOf('none', undefined, 'weird' as never)).toBe('none');
  });
});
