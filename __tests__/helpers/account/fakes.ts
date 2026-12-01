/**
 * U6 のテストの助け：鍵置き場・暗号の偽物（LC10。`src/account/ports.ts`）。呼んだ順と回数の記録・失敗を作れる。
 * 暗号の偽物は、Node の `crypto` の AES-256-GCM で書く（本物の `expo-crypto` は native なので、Jest では動かない）。
 * 書きかえた・壊れた値・違う鍵は、本物と同じに、解けずに投げる（AES-GCM の確かめ）。
 */
import { createCipheriv, createDecipheriv, randomBytes } from 'crypto';
import type { CipherPort, KeyStorePort, SealedBox } from '../../../src/account/ports';

export type FakeKeyStore = KeyStorePort & {
  calls: Array<{ op: 'get' | 'set' | 'delete'; key: string }>;
  values: Map<string, string>;
  /** 次から、この操作が投げる（`error` を指定すると、その例外を投げる） */
  failGet(error?: unknown): void;
  failSet(error?: unknown): void;
  failDelete(error?: unknown): void;
  /** 失敗をやめる */
  heal(): void;
};

export function createFakeKeyStore(): FakeKeyStore {
  const values = new Map<string, string>();
  const calls: FakeKeyStore['calls'] = [];
  let getError: unknown;
  let setError: unknown;
  let deleteError: unknown;
  const has = (e: unknown) => e !== undefined;
  return {
    calls,
    values,
    failGet: (error = new Error('keystore get failed')) => {
      getError = error;
    },
    failSet: (error = new Error('keystore set failed')) => {
      setError = error;
    },
    failDelete: (error = new Error('keystore delete failed')) => {
      deleteError = error;
    },
    heal: () => {
      getError = undefined;
      setError = undefined;
      deleteError = undefined;
    },
    async get(key) {
      calls.push({ op: 'get', key });
      if (has(getError)) throw getError;
      return values.get(key) ?? null;
    },
    async set(key, value) {
      calls.push({ op: 'set', key });
      if (has(setError)) throw setError;
      values.set(key, value);
    },
    async delete(key) {
      calls.push({ op: 'delete', key });
      if (has(deleteError)) throw deleteError;
      values.delete(key);
    },
  };
}

export type FakeCipher = CipherPort & {
  /** 作った初めの値（iv）の記録（使い回さないことの確かめ用） */
  ivs: string[];
  generated: number;
  failEncrypt(): void;
  failDecrypt(): void;
  heal(): void;
};

export function createNodeCipher(): FakeCipher {
  let encryptFails = false;
  let decryptFails = false;
  const ivs: string[] = [];
  const self: FakeCipher = {
    ivs,
    generated: 0,
    failEncrypt: () => {
      encryptFails = true;
    },
    failDecrypt: () => {
      decryptFails = true;
    },
    heal: () => {
      encryptFails = false;
      decryptFails = false;
    },
    async generateKey() {
      self.generated += 1;
      return randomBytes(32).toString('base64');
    },
    async encrypt(keyBase64, plaintext): Promise<SealedBox> {
      if (encryptFails) throw new Error('encrypt failed');
      const iv = randomBytes(12);
      const cipher = createCipheriv('aes-256-gcm', Buffer.from(keyBase64, 'base64'), iv);
      const body = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
      const tag = cipher.getAuthTag();
      ivs.push(iv.toString('base64'));
      return { iv: iv.toString('base64'), ct: Buffer.concat([body, tag]).toString('base64') };
    },
    async decrypt(keyBase64, box) {
      if (decryptFails) throw new Error('decrypt failed');
      const all = Buffer.from(box.ct, 'base64');
      const decipher = createDecipheriv('aes-256-gcm', Buffer.from(keyBase64, 'base64'), Buffer.from(box.iv, 'base64'));
      decipher.setAuthTag(all.subarray(all.length - 16));
      return Buffer.concat([decipher.update(all.subarray(0, all.length - 16)), decipher.final()]).toString('utf8');
    },
  };
  return self;
}
