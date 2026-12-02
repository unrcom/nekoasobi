/**
 * S5 の保存の文を決める純粋な関数（U8 の SD2・SD3・LC6）。時計・通信・ログに触れない。
 *
 *   saveKindOf(previous, stored, state) -> sent | kept | failed | discarded | unsaved | none
 *     previous が sent か discarded         → previous（終わりの状態は戻さない）
 *     state が U6 の 5 つの値のどれか        → state（**unsaved は kept にしない。返事の failed より先に読む**）
 *     stored（saveRecord の返事）がある      → stored（threw は failed）
 *     それ以外                              → none（返事がまだない。保存の文は出さない）
 *
 * U6 は、saveRecord の返事を返す前に `recordState` を更新する（C3）ので、`state` は返事と同じか新しい。`unknown` のとき（この記録を U6 が
 * 知らない・古くて消えた）だけ、返事を使う。
 */
import type { RecordState } from '../account/recordSyncTypes';
import type { SaveReply } from '../state/resultStore';

export type SaveKind = 'sent' | 'kept' | 'failed' | 'discarded' | 'unsaved' | 'none';

export function saveKindOf(previous: SaveKind, stored: SaveReply | undefined, state: RecordState): SaveKind {
  if (previous === 'sent' || previous === 'discarded') return previous;
  switch (state) {
    case 'sent':
    case 'kept':
    case 'failed':
    case 'discarded':
    case 'unsaved':
      return state;
    case 'unknown':
      break;
    default: {
      // U6 が値を足したときは、型の確かめがここで落ちる。実行時に知らない値が来たら、unknown と同じに読む
      const unreachable: never = state;
      void unreachable;
    }
  }
  if (stored === undefined) return 'none';
  return stored === 'threw' ? 'failed' : stored;
}
