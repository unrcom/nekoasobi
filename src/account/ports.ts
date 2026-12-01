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

/** 通信の有無（`@react-native-community/netinfo` の窓口）。つながっていると言っても、決めるのは頼みの結果（TS9） */
export type NetPort = { isOnline(): Promise<boolean> };

/** RecordSync に渡す、使えるセッションの窓口（SD2・SD11）。RecordSync は AccountService を import しない（組み立てが渡す） */
export type UsableSession =
  | { type: 'fresh'; accessToken: string; userId: string }
  | { type: 'no_session' | 'gone' | 'ambiguous' | 'transient' };
export type SessionProvider = {
  /** `force` が true のとき、期限にかかわらず新しくしてから返す（`not_authenticated` のあとの 1 回） */
  getUsable(force?: boolean): Promise<UsableSession>;
  /** `not_authenticated` が 2 回続いたあとに、`ambiguous` の確かめを AccountService にさせて、結果を返す */
  diagnose(): Promise<'gone' | 'unusable' | 'transient'>;
};

/** 記録の表に送る 1 行（列の許可の一覧だけ。`policy.ts` の `RECORD_COLUMNS`。NFR1.1） */
export type RecordRow = {
  client_id: string;
  played_at: string;
  duration_ms: number;
  elapsed_ms: number | null;
  camera_used: boolean | null;
  cat_duration_ms: number | null;
  human_duration_ms: number | null;
  tap_count?: number;
  hit_counts?: Readonly<Record<string, number>>;
  capped_at_minutes?: number;
};

/** 記録の表の窓口（データ用クライアントの上。偽物を渡す）。返事は、`replyMapper` が読む形（本文・メッセージを持たない） */
export type RecordTablePort = {
  insert(row: RecordRow): Promise<import('./replyMapper').TableReply>;
  /** 新しい順の 1 ページ（`offset` から `limit` 件まで） */
  listPage(offset: number, limit: number): Promise<{ reply: import('./replyMapper').TableReply; records: import('../domain/records').PlayRecord[] }>;
  updateMemo(clientId: string, memo: string | null): Promise<import('./replyMapper').TableReply>;
};

/** 乱数（`expo-crypto` の窓口）。launchId などの印を作る。`Math.random` は使わない（TS3） */
export type IdPort = { uuid(): string };

/** 匿名のサインインの結果（本物は、認証用クライアントの `signInAnonymously`。セッションは、クライアントが、ログインの値の置き場に書く） */
export type AnonymousSignInResult = {
  reply: import('./replyMapper').AuthReply;
  userId?: string;
  /** セッションを端末に置けたか。置けなければ、サーバーにはアカウントができて、端末が持てない形（pending に倒す。SD1） */
  sessionSaved?: boolean;
};

/** Auth のつながり（Apple・Google）と、S9 に出すアドレスを読む結果。**`fresh` を確かめたあと（セッションを見せる間）に呼ぶ** */
export type LinkRead = {
  reply: import('./replyMapper').AuthReply;
  userId?: string;
  provider?: import('./types').Provider;
  email?: string;
};

/** Auth の窓口（認証用クライアントの上。偽物を渡す）。返事は、`replyMapper` が読む形（メッセージを持たない） */
export type AuthPort = {
  signInAnonymously(): Promise<AnonymousSignInResult>;
  readLinks(): Promise<LinkRead>;
};

/** U5 の操作の窓口（データ用クライアントの rpc の上。偽物を渡す）。`accessToken` を指定すると、その鍵で頼む（`ambiguous` の確かめ用） */
export type OpsPort = {
  call(op: import('./replyMapper').OpsName, body?: unknown, options?: { accessToken?: string }): Promise<import('./replyMapper').OpsReply>;
};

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
