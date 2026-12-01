/**
 * U6 U5 の操作の包み（LC9。SD9・BR6.x・BR7.x・NFR5.13）。`OpsPort`（データ用クライアントの rpc の上。偽物を渡す）に、次の 2 つを足す：
 * - 返事の読み替えを `mapOps` の 1 か所に通す（呼び手は `Mapped` の種類だけを見る。本文・メッセージは持たない）
 * - **返事がない（`no_reply`）ときだけ、1 回だけ送り直す**（1 回目が届いていたかもしれないので、U5 の操作が、同じ頼みを 2 回受けても同じ結果になる形
 *   〔`already_deleted`・`account_gone`〕であることに頼る。返事の中身があるまちがいは、送り直さない）。`report_activity` は、使うたびに次の機会があるので、送り直さない
 *
 * しるし・印・nonce は、引数として通るだけ。ログにも結果にも持たない（SD13）。投げない（ポートが投げても、返事なしとして読む）。
 */
import type { OpsPort } from './ports';
import { mapOps } from './replyMapper';
import type { Mapped, OpsName, OpsReply } from './replyMapper';
import type { Provider } from './types';

export type OpsClient = {
  reportActivity(): Promise<Mapped>;
  /** セッションなしで頼む（S0 で戻す）。`linked` を返す */
  checkLinked(provider: Provider, idToken: string, nonce?: string): Promise<Mapped>;
  registerAppleCredential(authorizationCode: string, idToken: string, nonce?: string): Promise<Mapped>;
  mergeIntoLinked(provider: Provider, idToken: string, nonce?: string): Promise<Mapped>;
  /** `already_deleted` も、`ok` の中身（SD7 の後片付けに進む。呼び手は、中身を見ない） */
  deleteAccount(appleAuthorizationCode?: string): Promise<Mapped>;
};

/** `check_linked` が `ok` のとき、つながっているか（`data.linked`）。中身が読めなければ false（安全な側：Auth にサインインしない） */
export function isLinked(mapped: Mapped): boolean {
  if (mapped.type !== 'ok') return false;
  const data = mapped.data as { linked?: unknown } | null | undefined;
  return typeof data === 'object' && data !== null && data.linked === true;
}

export function createOpsClient(port: OpsPort): OpsClient {
  const send = async (op: OpsName, body: unknown | undefined, retry: boolean): Promise<OpsReply> => {
    const once = async (): Promise<OpsReply> => {
      try {
        return await port.call(op, body);
      } catch {
        return { type: 'no_reply' };
      }
    };
    const first = await once();
    return retry && first.type === 'no_reply' ? once() : first;
  };

  return {
    async reportActivity() {
      return mapOps('report_activity', await send('report_activity', undefined, false));
    },
    async checkLinked(provider, idToken, nonce) {
      return mapOps('check_linked', await send('check_linked', { provider, id_token: idToken, nonce: nonce ?? null }, true));
    },
    async registerAppleCredential(authorizationCode, idToken, nonce) {
      return mapOps(
        'register_apple_credential',
        await send('register_apple_credential', { authorization_code: authorizationCode, id_token: idToken, nonce: nonce ?? null }, true),
      );
    },
    async mergeIntoLinked(provider, idToken, nonce) {
      return mapOps('merge_into_linked', await send('merge_into_linked', { provider, id_token: idToken, nonce: nonce ?? null }, true));
    },
    async deleteAccount(appleAuthorizationCode) {
      const body = appleAuthorizationCode === undefined ? {} : { apple_authorization_code: appleAuthorizationCode };
      return mapOps('delete_account', await send('delete_account', body, true));
    },
  };
}
