/**
 * U6 ログインの値の置き場（LC6。SD1・SD3・TS1・NFR3.5・NFR5.10・NFR5.18）。認証用クライアントの `storage` の中身（窓口の約束は 3 つ）。
 *
 * - 値（セッションの JSON の文字）は AES-GCM で暗号にして、**保存の包み（U3 の共有の包み）を通して**、1 つのキーに置く
 *   （`{"v":1,"iv":…,"ct":…}`。1,100 文字にそろえる。1,024 文字をまたぐ縮み方で「ない」と読まれる道を、ここにも作らない）。
 *   暗号の鍵（256 ビット）は鍵置き場に置く。鍵を先に置き、置けなければ、暗号の値は書かない
 * - `read()` は、次の 3 つに分けて返す：`session`（読めた）・`none`（暗号の値がない／鍵がない／解けない・壊れている。理由を付ける。
 *   後ろの 2 つは、暗号の値を消す）・`unavailable`（鍵置き場・保存の読みが失敗した。**消さない**。同じ起動の 2 回目の読みが null でも、
 *   包みの印のもとで `unavailable` のまま）。**例外の種類で「鍵が戻らない」と決めない**：`expo-secure-store` は、戻らない鍵のうち
 *   確かな形（無効になった・復号できない・鍵がない）を、`null` で返す。ほかの例外は、名前で分けられないので、いつも `unavailable`
 *   （本人の決め Q-C の A。逃げ道は置かない）
 * - `clear(reason)` は、暗号の値と鍵の両方を消す。**更新の窓口が決めた「消してよい間」にだけ**受け付ける（SD2）。鍵を消せなくても、
 *   暗号の値が消えていれば足りる
 * - どれも投げず、結果で返す。ログに出すのは、結果の種類と理由の種類だけ
 * - `loginRestore()`：最後の `read()` の結果（C-A7）。`session` は `decrypted`、鍵がない・壊れていて捨てた形は `discarded`、値がなければ `none`。
 *   `unavailable` は、前の値のまま
 * 時計・乱数・通信・ログの出し口の文字には触れない（ログは、渡された出し口だけ）。`AsyncStorage` を直接 import しない。
 */
import type { PaddedStore } from '../settings/paddedStore';
import type { AccountLogPort } from './logPort';
import type { CipherPort, KeyStorePort } from './ports';
import { SESSION_CIPHER_KEY, SESSION_KEY } from './policy';
import type { LoginRestore } from './types';

export type SessionReadResult =
  | { status: 'session'; value: string }
  | { status: 'none'; reason: 'no_value' | 'absent_key' | 'corrupt' }
  | { status: 'unavailable'; reason: 'keystore' | 'storage' };

export type SessionWriteResult = { ok: true } | { ok: false; cause: string };
export type SessionClearResult = { ok: true } | { ok: false; reason: 'not_allowed' | 'storage_failed' };

export type SessionStorage = {
  read(): Promise<SessionReadResult>;
  write(value: string): Promise<SessionWriteResult>;
  /** 「消してよい間」の外では、何も消さず `not_allowed` を返す */
  clear(reason: string): Promise<SessionClearResult>;
  /** 「消してよい間」を開けて、`fn` を走らせる（終わったら、失敗しても閉じる）。重なってもよい（数える） */
  allowClear<T>(fn: () => Promise<T>): Promise<T>;
  loginRestore(): LoginRestore;
};

export type SessionStorageOptions = {
  padded: PaddedStore;
  keyStore: KeyStorePort;
  cipher: CipherPort;
  log: AccountLogPort;
};

type Envelope = { v: 1; iv: string; ct: string };

function parseEnvelope(text: string): Envelope | undefined {
  try {
    const raw = JSON.parse(text) as Partial<Envelope> | null;
    if (raw && raw.v === 1 && typeof raw.iv === 'string' && typeof raw.ct === 'string') return raw as Envelope;
  } catch {
    // 壊れている
  }
  return undefined;
}

export function createSessionStorage(options: SessionStorageOptions): SessionStorage {
  const { padded, keyStore, cipher, log } = options;
  let restore: LoginRestore = 'none';
  let clearWindows = 0;

  /** 暗号の値を消す（読みで、鍵がない・壊れていると決めたとき。窓の外でもよい：保存自身の後片付け）。失敗しても結果は変えない */
  const discard = async (): Promise<void> => {
    const removed = await padded.remove(SESSION_KEY);
    if (removed.status !== 'ok') log.emit('session_unavailable', { reason: 'discard_failed', cause: removed.status });
  };

  return {
    async read() {
      const stored = await padded.read(SESSION_KEY);
      if (stored.status === 'failed') {
        log.emitWhileFailing('session_unavailable', 'storage', { reason: 'storage', cause: stored.reason });
        return { status: 'unavailable', reason: 'storage' };
      }
      if (stored.value === null) {
        log.clearFailing('session_unavailable');
        restore = 'none';
        return { status: 'none', reason: 'no_value' };
      }
      const envelope = parseEnvelope(stored.value);
      if (!envelope) {
        await discard();
        restore = 'discarded';
        return { status: 'none', reason: 'corrupt' };
      }
      let key: string | null;
      try {
        key = await keyStore.get(SESSION_CIPHER_KEY);
      } catch {
        // 鍵置き場を読むこと自体が失敗した：消さない（例外の種類では、戻らない鍵と決めない。Q-C の A）
        log.emitWhileFailing('session_unavailable', 'keystore', { reason: 'keystore' });
        return { status: 'unavailable', reason: 'keystore' };
      }
      if (key === null) {
        // 鍵がない（控えから暗号の値だけが戻った形・部品が、戻らない鍵を null で返した形）：解けない値を残さない
        await discard();
        log.clearFailing('session_unavailable');
        restore = 'discarded';
        return { status: 'none', reason: 'absent_key' };
      }
      try {
        const value = await cipher.decrypt(key, { iv: envelope.iv, ct: envelope.ct });
        log.clearFailing('session_unavailable');
        restore = 'decrypted';
        return { status: 'session', value };
      } catch {
        // AES-GCM の確かめの失敗（書きかえられた・壊れた値・違う鍵）
        await discard();
        log.clearFailing('session_unavailable');
        restore = 'discarded';
        return { status: 'none', reason: 'corrupt' };
      }
    },

    async write(value) {
      let key: string | null;
      try {
        key = await keyStore.get(SESSION_CIPHER_KEY);
        if (key === null) {
          // 鍵を先に置く。置けなければ、暗号の値は書かない
          key = await cipher.generateKey();
          await keyStore.set(SESSION_CIPHER_KEY, key);
        }
      } catch (e) {
        log.emit('session_unavailable', { reason: 'key_write_failed', cause: e instanceof Error ? e.name : typeof e });
        return { ok: false, cause: 'keystore' };
      }
      let sealed;
      try {
        sealed = await cipher.encrypt(key, value);
      } catch (e) {
        log.emit('session_unavailable', { reason: 'encrypt_failed', cause: e instanceof Error ? e.name : typeof e });
        return { ok: false, cause: 'encrypt' };
      }
      const envelope: Envelope = { v: 1, iv: sealed.iv, ct: sealed.ct };
      const written = await padded.write(SESSION_KEY, JSON.stringify(envelope));
      if (written.status !== 'ok') {
        return { ok: false, cause: written.status === 'failed' ? written.cause : written.reason };
      }
      return { ok: true };
    },

    async clear(reason) {
      if (clearWindows === 0) {
        log.emit('session_unavailable', { reason: 'clear_ignored', kind: reason });
        return { ok: false, reason: 'not_allowed' };
      }
      const removed = await padded.remove(SESSION_KEY);
      if (removed.status !== 'ok') return { ok: false, reason: 'storage_failed' };
      try {
        await keyStore.delete(SESSION_CIPHER_KEY); // 鍵を消せなくても、暗号の値が消えていれば足りる（警告だけ）
      } catch {
        log.emit('session_unavailable', { reason: 'key_delete_failed' });
      }
      restore = 'none';
      return { ok: true };
    },

    async allowClear(fn) {
      clearWindows += 1;
      try {
        return await fn();
      } finally {
        clearWindows -= 1;
      }
    },

    loginRestore: () => restore,
  };
}
