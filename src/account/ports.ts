/**
 * U6 ポート（LC9。`logical-components.md` の 2 章）：外の部品との境目の型。テストでは偽物を渡す（TS8）。
 * この版（Step 12）で足したのは、鍵置き場（KeyStore）と暗号（Cipher）。そのほか（時計・乱数・通信・クライアント・
 * サインインの部品）は、それを使う手順で足す。型だけを置く（実行時のコードはない）。
 */

/**
 * 鍵置き場（`expo-secure-store` の窓口。鍵だけを置く）。
 * - `get`：鍵がなければ **null**。読むこと自体が失敗したら**投げる**（null と例外を分けて返す。SD1）
 * - `set`・`delete`：失敗したら投げる
 * iOS は「最初に鍵を開けたあと・この端末だけ」（`AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY`）で置く（SD3。本物の窓口の中）。
 */
export type KeyStorePort = {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  delete(key: string): Promise<void>;
};

/** 時計（端末の時刻。ミリ秒）。U6 のコードは `Date` を直接使わず、渡された時計だけを使う */
export type ClockPort = { now(): number };

/** タイマー。`after` は、止める関数を返す（止めたあとは、`fn` が呼ばれない） */
export type TimerPort = { after(ms: number, fn: () => void): () => void };

/** `fetch` の形（Supabase のクライアントに渡す包みの、入れ物と出口） */
export type FetchLike = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

/** 暗号にした値（AES-GCM）。`iv` は 12 バイトの初めの値、`ct` は暗号文と確かめの印。どちらも base64 */
export type SealedBox = { iv: string; ct: string };

/**
 * 暗号（AES-GCM。`expo-crypto` の `aesEncryptAsync`・`aesDecryptAsync` の窓口）。
 * - `generateKey`：安全な乱数で、256 ビットの鍵を作る（base64）
 * - `encrypt`：1 回ごとに新しい 12 バイトの初めの値を作って暗号にする（使い回さない）
 * - `decrypt`：書きかえられた・壊れた値・違う鍵は、解けずに**投げる**（AES-GCM の確かめの失敗）
 */
export type CipherPort = {
  generateKey(): Promise<string>;
  encrypt(keyBase64: string, plaintext: string): Promise<SealedBox>;
  decrypt(keyBase64: string, box: SealedBox): Promise<string>;
};
