/**
 * U6 Supabase の上の本物の窓口 3 つ（LC9。Step 26）：Auth（`AuthPort`）・U5 の操作（`OpsPort`）・記録の表（`RecordTablePort`）。
 * **返事の本文・メッセージ・ヘッダーは、結果に持ち出さない**（種類と HTTP の番号・`code` だけ。NFR11.2）。投げない（失敗は `no_reply` などで返す）。
 * **本物のサーバーでは未確認**（Build and Test の D3・D6）。型が通ることと、偽の `fetch` での動き（`assembly.test.ts`）だけを確かめた。
 *
 * - Auth：認証用クライアントの `auth`（匿名のサインイン・ID のしるしでのサインイン・つなぐ・つながりを読む）。セッションを使う呼び出し（つなぐ・つながりを読む）は、
 *   呼ぶ側が、SessionGate の `runWithFresh`（セッションを見せる間）の中で行う（SD2 の守り 4）。サインインは、見せなくても通る（置き場の `setItem` は、いつも通る）
 * - U5 の操作：入口の関数（`/functions/v1/account-ops`）に、`POST { op, ...引数 }`。鍵は、`options.accessToken`（確かめ用）か、SessionGate の直近の `fresh` の鍵。
 *   **`check_linked` だけは、セッションなしで頼む**（S0 で戻すとき、まだログインがない。U5 の SD4）ので、公開の鍵で送る
 * - 記録の表：データ用クライアントの `from('records')`。`user_id` は、記録の持ち主を行に入れて送る（U5・BR3.11。食い違えば、サーバーの決め `with check (auth.uid() = user_id)` が断る）。許可の一覧の外の項目は送らない（NFR1.1）
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import type { PlayRecord } from '../domain/records';
import type { SupabaseConfig } from '../data/supabase';
import type {
  AnonymousSignInResult,
  AuthPort,
  FetchLike,
  LinkRead,
  OpsPort,
  RecordRow,
  RecordTablePort,
} from './ports';
import type { AuthReply, OpsReply, TableReply } from './replyMapper';
import type { SessionGate } from './sessionGate';
import type { SessionStorage } from './sessionStorage';
import type { Provider } from './types';

type AuthError = { status?: number; code?: string } | null | undefined;

const authReplyOf = (error: AuthError): AuthReply => (error ? { type: 'error', status: error.status, code: error.code } : { type: 'ok' });

const NO_REPLY_AUTH: AuthReply = { type: 'no_reply' };

export function createAuthPort(deps: { client: SupabaseClient; sessionStorage: SessionStorage }): AuthPort {
  const { client, sessionStorage } = deps;

  /** サインインのあと、端末が持てたか（保存のセッションを読んで確かめる。持てなければ、サーバーにはアカウントができて、端末が持てない形） */
  const saved = async (): Promise<boolean> => (await sessionStorage.read()).status === 'session';

  return {
    async signInAnonymously(): Promise<AnonymousSignInResult> {
      try {
        const { data, error } = await client.auth.signInAnonymously();
        if (error) return { reply: authReplyOf(error) };
        return { reply: { type: 'ok' }, userId: data.user?.id, sessionSaved: await saved() };
      } catch {
        return { reply: NO_REPLY_AUTH };
      }
    },

    async signInWithIdToken(provider, idToken, nonce): Promise<AnonymousSignInResult> {
      try {
        const { data, error } = await client.auth.signInWithIdToken({ provider, token: idToken, ...(nonce !== undefined ? { nonce } : {}) });
        if (error) return { reply: authReplyOf(error) };
        return { reply: { type: 'ok' }, userId: data.user?.id, sessionSaved: await saved() };
      } catch {
        return { reply: NO_REPLY_AUTH };
      }
    },

    async linkWithIdToken(provider, idToken, nonce) {
      try {
        const { error } = await client.auth.linkIdentity({ provider, token: idToken, ...(nonce !== undefined ? { nonce } : {}) });
        return { reply: authReplyOf(error) };
      } catch {
        return { reply: NO_REPLY_AUTH };
      }
    },

    async readLinks(): Promise<LinkRead> {
      try {
        const { data, error } = await client.auth.getUser();
        if (error || !data.user) return { reply: error ? authReplyOf(error) : { type: 'error', status: 401 } };
        const identity = (data.user.identities ?? []).find((i) => i.provider === 'apple' || i.provider === 'google');
        const identityEmail = (identity?.identity_data as { email?: unknown } | undefined)?.email;
        const email = data.user.email ?? (typeof identityEmail === 'string' ? identityEmail : undefined);
        return {
          reply: { type: 'ok' },
          userId: data.user.id,
          provider: identity?.provider as Provider | undefined,
          email: identity ? email : undefined,
        };
      } catch {
        return { reply: NO_REPLY_AUTH };
      }
    },
  };
}

/** U5 の入口の関数の名前（`supabase/config.toml` の `[functions.account-ops]`） */
const OPS_PATH = '/functions/v1/account-ops';

export function createOpsPort(deps: { config: SupabaseConfig; fetch: FetchLike; gate: Pick<SessionGate, 'accessToken'> }): OpsPort {
  const { config, gate } = deps;
  return {
    async call(op, body, options): Promise<OpsReply> {
      // 鍵：セッションなしで頼むのは check_linked だけ。ほかは、確かめ用に渡された鍵か、SessionGate の直近の鍵
      const token = op === 'check_linked' ? config.anonKey : (options?.accessToken ?? (await gate.accessToken()));
      if (!token) return { type: 'json', status: 401, body: { ok: false, error: { kind: 'not_authenticated' } } }; // 使える鍵がなければ、頼まない
      let response: Response;
      try {
        response = await deps.fetch(`${config.url.replace(/\/+$/, '')}${OPS_PATH}`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', apikey: config.anonKey, authorization: `Bearer ${token}` },
          body: JSON.stringify({ op, ...(typeof body === 'object' && body !== null ? body : {}) }),
        });
      } catch {
        return { type: 'no_reply' }; // つながらない・30 秒の打ち切り
      }
      try {
        return { type: 'json', status: response.status, body: await response.json() };
      } catch {
        return { type: 'opaque', status: response.status }; // 本文が JSON でない（止まったプロジェクトの形。[assumption]）
      }
    },
  };
}

const COLUMNS =
  'id, played_at, duration_ms, cat_duration_ms, human_duration_ms, tap_count, hit_counts, capped_at_minutes, elapsed_ms, camera_used, memo, client_id';

type TableRowOnServer = {
  id: string;
  played_at: string;
  duration_ms: number;
  cat_duration_ms: number | null;
  human_duration_ms: number | null;
  tap_count: number | null;
  hit_counts: Record<string, number> | null;
  capped_at_minutes: number | null;
  elapsed_ms: number | null;
  camera_used: boolean | null;
  memo: string | null;
  client_id: string;
};

/** サーバーの行を、画面の記録にする（前の版の記録：`cat_duration_ms`・`human_duration_ms` が null の行は、前版の印。FR9.1） */
function toPlayRecord(row: TableRowOnServer): PlayRecord {
  const isLegacyRecord = row.cat_duration_ms == null && row.human_duration_ms == null;
  return {
    id: row.id,
    playedAt: row.played_at,
    durationMs: row.duration_ms,
    elapsedMs: row.elapsed_ms ?? null,
    cameraUsed: row.camera_used ?? null,
    catDurationMs: row.cat_duration_ms ?? 0,
    humanDurationMs: row.human_duration_ms ?? 0,
    isLegacyRecord,
    tapCount: row.tap_count ?? 0,
    hitCounts: row.hit_counts ?? {},
    cappedAtMinutes: row.capped_at_minutes ?? null,
    memo: row.memo,
    clientId: row.client_id,
  };
}

/** 表の返事：番号と、Postgres・PostgREST の `code` だけ（本文・メッセージは持たない）。番号が 0 のもの（つながらない・打ち切り・鍵がなく送らなかった）は、返事なし */
function tableReplyOf(response: { status?: number; error?: { code?: string } | null; count?: number | null }): TableReply {
  const status = response.status ?? 0;
  if (status === 0) return { type: 'no_reply' };
  return { type: 'result', status, ...(response.error?.code ? { code: response.error.code } : {}), ...(response.count != null ? { rowCount: response.count } : {}) };
}

export function createRecordTablePort(client: SupabaseClient): RecordTablePort {
  return {
    async insert(row: RecordRow) {
      try {
        return tableReplyOf(await client.from('records').insert(row)); // 本文を返さない（`return=minimal`）
      } catch {
        return { type: 'no_reply' };
      }
    },

    async listPage(offset, limit) {
      try {
        const response = await client
          .from('records')
          .select(COLUMNS)
          .order('played_at', { ascending: false })
          .order('client_id', { ascending: false }) // 同じ時刻は、clientId の大きい順（ページの境目で、順が入れかわらない）
          .range(offset, offset + limit - 1);
        const reply = tableReplyOf(response);
        const rows = (response.data ?? []) as TableRowOnServer[];
        return { reply, records: reply.type === 'result' && !response.error ? rows.map(toPlayRecord) : [] };
      } catch {
        return { reply: { type: 'no_reply' } as TableReply, records: [] };
      }
    },

    async updateMemo(clientId, memo) {
      try {
        return tableReplyOf(await client.from('records').update({ memo }, { count: 'exact' }).eq('client_id', clientId));
      } catch {
        return { type: 'no_reply' };
      }
    },
  };
}
