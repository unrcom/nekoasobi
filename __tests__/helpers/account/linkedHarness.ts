/**
 * U5（ログアウト・切り替え）のテストの助け：つないだ人（linked）の端末を、`accountHarness` の上に作る道具。
 * 偽物は、`accountHarness` のもの（窓口・保存・タイマー）。本物の `AccountService`・`RecordSync` を動かす。
 */
import { ACCOUNT_KEY } from '../../../src/account/policy';
import type { DeviceAccount, Provider } from '../../../src/account/types';
import { NOW, USER_A, createAccountHarness } from './accountHarness';
import type { AccountHarness } from './accountHarness';
import { record } from './recordHarness';

export const okReply = (data: unknown = {}) => ({ type: 'json' as const, status: 200, body: { ok: true, data } });
export const errReply = (kind: string, status = 200) => ({ type: 'json' as const, status, body: { ok: false, error: { kind } } });
export const SENT = { type: 'result' as const, status: 201 };
export const NO_REPLY = { type: 'no_reply' as const };
export const SERVER_ERROR = { type: 'result' as const, status: 500 };
export const ACCOUNT_GONE_ROW = { type: 'result' as const, status: 409, code: '23503' };

export const savedState = (h: AccountHarness): DeviceAccount => JSON.parse(h.storage.disk.file(ACCOUNT_KEY) as string) as DeviceAccount;

/** 開いたときの確かめを終える（記録も読む） */
export async function openAccount(h: AccountHarness): Promise<void> {
  await h.records.init();
  await h.account.checkOnOpen();
  await h.account.settled();
}

/** 記録を、送れない形で端末に置く（置いたあと、送りは「できた」に戻す） */
export async function keepRecords(h: AccountHarness, ...ids: string[]): Promise<void> {
  h.table.onInsert = () => NO_REPLY;
  for (const id of ids) await h.records.saveRecord(record(id));
  h.table.onInsert = () => SENT;
}

/** つないだ人（A。既定は Google）の端末。切り替え先のアカウントは、`idTokenUserId`（B）で、つながっているものとして答える */
export async function linkedAccount(options: { provider?: Provider; platform?: 'ios' | 'android' } = {}): Promise<AccountHarness> {
  const provider = options.provider ?? 'google';
  const h = createAccountHarness({ time: NOW, platform: options.platform });
  h.auth.linkedProvider = provider;
  h.auth.linkedEmail = 'a@example.com';
  await h.putSession({ userId: USER_A });
  await h.putState({ phase: 'linked', userId: USER_A, linkedProvider: provider, lastServerContactAt: NOW });
  h.ops.reply = (op) => (op === 'check_linked' ? okReply({ linked: true }) : okReply());
  await openAccount(h);
  return h;
}

/** 偽の窓口の呼び出しの数（ログアウト・切り替えが、サーバーや認証を呼んだかを見る） */
export const callsOf = (h: AccountHarness) => ({
  ops: h.ops.calls.length,
  idToken: h.auth.idTokenCalls.length,
  signIns: h.auth.signIns,
  providers: h.providers.calls.length,
});
