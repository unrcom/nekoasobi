/**
 * 記録の保存・一覧・メモ（FR5.3, FR6.1, FR6.2）。
 * 行ごとのアクセス制限（supabase/migrations/0001_records.sql）で自分の行だけが返るが、
 * 念のため user_id でも絞る。
 */
import type { SupabaseClient } from '@supabase/supabase-js';

import { normalizeMemo, type HitCounts, type NewRecord, type PlayRecord } from '../domain/records';
import { isNetworkError } from './supabase';

export type RecordErrorKind = 'network' | 'server';

export class RecordError extends Error {
  constructor(
    readonly kind: RecordErrorKind,
    readonly operation: string,
    cause?: unknown,
  ) {
    super(`${operation} failed (${kind})`);
    this.name = 'RecordError';
    (this as { cause?: unknown }).cause = cause;
  }
}

type RecordRow = {
  id: string;
  user_id: string;
  played_at: string;
  duration_ms: number;
  /** 0002_cat_human_duration.sql で追加。前の版の記録（migration 前に作られた行）には無い場合がある。 */
  cat_duration_ms?: number | null;
  human_duration_ms?: number | null;
  /** 0003_tap_hit_counts.sql で追加。前の版の記録には無い場合がある（FR5.4）。 */
  tap_count?: number | null;
  hit_counts?: HitCounts | null;
  memo: string | null;
  client_id: string;
};

const COLUMNS = 'id, user_id, played_at, duration_ms, cat_duration_ms, human_duration_ms, tap_count, hit_counts, memo, client_id';

function toRecord(row: RecordRow): PlayRecord {
  // cat_duration_ms・human_duration_ms が無い（null・undefined）行は、前の版（v0.1 以前）の記録（FR9.1）。
  const isLegacyRecord = row.cat_duration_ms == null && row.human_duration_ms == null;
  return {
    id: row.id,
    playedAt: row.played_at,
    durationMs: row.duration_ms,
    catDurationMs: row.cat_duration_ms ?? 0,
    humanDurationMs: row.human_duration_ms ?? 0,
    isLegacyRecord,
    tapCount: row.tap_count ?? 0,
    hitCounts: row.hit_counts ?? {},
    memo: row.memo,
    clientId: row.client_id,
  };
}

export type RecordRepository = {
  /** 1回の遊びを1件保存する。同じ clientId を二度送っても1件のまま。 */
  save(userId: string, record: NewRecord): Promise<void>;
  /** 自分の記録を新しい順に返す。 */
  list(userId: string): Promise<PlayRecord[]>;
  updateMemo(userId: string, recordId: string, memo: string): Promise<PlayRecord>;
};

export function createRecordRepository(client: SupabaseClient): RecordRepository {
  async function call<T>(
    operation: string,
    action: () => PromiseLike<{ data: T; error: unknown }>,
  ): Promise<T> {
    let result: { data: T; error: unknown };
    try {
      result = await action();
    } catch (thrown) {
      throw new RecordError(isNetworkError(thrown) ? 'network' : 'server', operation, thrown);
    }
    if (result.error) {
      const kind = isNetworkError(result.error) ? 'network' : 'server';
      console.warn(`[records] ${operation} failed`, result.error);
      throw new RecordError(kind, operation, result.error);
    }
    return result.data;
  }

  return {
    async save(userId, record) {
      if (!Number.isInteger(record.durationMs) || record.durationMs < 0) {
        throw new RangeError(`invalid durationMs: ${record.durationMs}`);
      }
      // v0.2 のアプリは、カメラを使わない遊び・カメラを断られた遊びでも、この2列を
      // 必ず送る（使っていない・断られたときは 0）。NULL のままなのは、v0.1 以前の
      // アプリが送った行（この2列を知らない）だけになる（前版判定の前提。FR9.1）。
      const cameraColumns = {
        cat_duration_ms: record.catDurationMs ?? 0,
        human_duration_ms: record.humanDurationMs ?? 0,
      };
      // タップ・ヒットの記録は、渡されたときだけ送る（FR5.4：新しい項目を持たない記録も送れる）。
      const tapHitColumns =
        record.tapCount !== undefined || record.hitCounts !== undefined
          ? { tap_count: record.tapCount ?? 0, hit_counts: record.hitCounts ?? {} }
          : {};
      await call('save', () =>
        client.from('records').upsert(
          {
            user_id: userId,
            client_id: record.clientId,
            played_at: record.playedAt,
            duration_ms: record.durationMs,
            ...cameraColumns,
            ...tapHitColumns,
          },
          { onConflict: 'user_id,client_id', ignoreDuplicates: true },
        ),
      );
    },

    async list(userId) {
      const rows = await call<RecordRow[] | null>('list', () =>
        client
          .from('records')
          .select(COLUMNS)
          .eq('user_id', userId)
          .order('played_at', { ascending: false }),
      );
      return (rows ?? []).map(toRecord);
    },

    async updateMemo(userId, recordId, memo) {
      const value = normalizeMemo(memo);
      const row = await call<RecordRow | null>('updateMemo', () =>
        client
          .from('records')
          .update({ memo: value })
          .eq('id', recordId)
          .eq('user_id', userId)
          .select(COLUMNS)
          .single(),
      );
      if (!row) throw new RecordError('server', 'updateMemo');
      return toRecord(row);
    },
  };
}
