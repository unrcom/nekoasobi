/**
 * U6 AccountService のテストの助け（LC10）：保存（U3 の iOS の写し）・ログインの値の置き場（本物。鍵置き場・暗号は偽物）・
 * RecordSync（本物。通信は偽物）の上に、AccountService を組み立てる。更新の窓口（SessionGate）・Auth・U5 の操作は、返事を作れる偽物。
 * 本物のサーバー・本物の supabase-js には触れない（SessionGate の本物の動きは `supabaseClient.test.ts`）。
 */
import { createIosLikeStorage } from '../iosLikeStorage';
import type { IosLikeStorage } from '../iosLikeStorage';
import type { AndroidLikeStorage } from './androidLikeStorage';
import { createFakeKeyStore, createNodeCipher } from './fakes';
import type { FakeKeyStore } from './fakes';
import { sessionJson } from './fakeNet';
import { createFakeTable } from './recordHarness';
import type { FakeTable } from './recordHarness';
import { createPaddedStore } from '../../../src/settings/paddedStore';
import { createAccountLogPort } from '../../../src/account/logPort';
import { createAccountService } from '../../../src/account/accountService';
import type { AccountCore } from '../../../src/account/accountService';
import { createRecordSync } from '../../../src/account/recordSync';
import type { RecordSyncService } from '../../../src/account/recordSync';
import { createSessionStorage } from '../../../src/account/sessionStorage';
import type { SessionStorage } from '../../../src/account/sessionStorage';
import type { EnsureResult, SessionGate } from '../../../src/account/sessionGate';
import type { AnonymousSignInResult, AuthPort, LinkRead, OpsPort, ProviderSignInResult, ProvidersPort, TimerPort } from '../../../src/account/ports';
import type { AuthReply, OpsReply } from '../../../src/account/replyMapper';
import { ACCOUNT_KEY } from '../../../src/account/policy';
import type { DeviceAccount, Provider } from '../../../src/account/types';

export const NOW = 1_800_000_000_000;
export const DAY = 24 * 60 * 60 * 1000;
export const USER_A = 'user-a';
/** まとめた先・戻した先のアカウント（既定の `idTokenUserId`） */
export const USER_B = 'user-b';
/** 試しのしるし・印・nonce（保存・ログ・結果に一度も出ないことを見る。UT-23） */
export const SECRET_ID_TOKEN = 'SECRET-ID-TOKEN-7f3a';
export const SECRET_AUTH_CODE = 'SECRET-AUTH-CODE-91bc';

/** 起動ごとに違う印（本物は乱数）。ハーネスをいくつ作っても重ならない（前の起動のメモを、今の起動と取りちがえない） */
let idCounter = 0;

export type FakeGate = SessionGate & {
  /** 次の `ensureFresh` の結果。`useStoredSession` が true なら、保存のセッションの期限から決める（既定） */
  next?: EnsureResult;
  calls: number[];
};

export type FakeAuth = AuthPort & {
  signIns: number;
  signInResult: () => Promise<AnonymousSignInResult> | AnonymousSignInResult;
  linksResult: () => Promise<LinkRead> | LinkRead;
  reads: number;
  /** ID のしるしでのサインイン・つなぐの呼び出し（しるし・nonce は、渡された形を見るため） */
  idTokenCalls: Array<{ op: 'sign_in' | 'link'; provider: string; idToken: string; nonce?: string }>;
  /** ID のしるしでサインインしたときの結果（既定：`idTokenUserId` のセッションを置いて ok） */
  idTokenSignInResult?: () => Promise<AnonymousSignInResult> | AnonymousSignInResult;
  idTokenUserId: string;
  linkResult?: () => Promise<{ reply: AuthReply }> | { reply: AuthReply };
  /** Auth のつながりが返す、つないだ相手とアドレス（既定：つながっていない＝匿名） */
  linkedProvider?: Provider;
  linkedEmail?: string;
};

export type FakeProviders = ProvidersPort & {
  calls: Provider[];
  /** 次のサインインの結果（なければ、そのつどの試しのしるしの `ok`）。Apple は nonce・印付き */
  result?: (provider: Provider) => Promise<ProviderSignInResult> | ProviderSignInResult;
};

/**
 * 偽のタイマー（U5。ログアウトの前の送りを待つ上限 `FLUSH_WAIT_LIMIT_MS` を、偽の時計で進める）。`after` は、頼まれた長さを `scheduled` に残し、
 * `fireAll()` が、止められていない頼みを全部呼ぶ。止めた（`cancel`）頼みは呼ばれない
 */
export type FakeTimer = TimerPort & {
  scheduled: number[];
  cancelled: number;
  fireAll(): void;
};

export function createFakeTimer(): FakeTimer {
  const pending: Array<{ fn: () => void; live: boolean }> = [];
  const timer: FakeTimer = {
    scheduled: [],
    cancelled: 0,
    after(ms, fn) {
      timer.scheduled.push(ms);
      const entry = { fn, live: true };
      pending.push(entry);
      return () => {
        if (!entry.live) return;
        entry.live = false;
        timer.cancelled += 1;
      };
    },
    fireAll() {
      for (const entry of pending.splice(0)) {
        if (!entry.live) continue;
        entry.live = false;
        entry.fn();
      }
    },
  };
  return timer;
}

export type FakeOps = OpsPort & {
  calls: Array<{ op: string; accessToken?: string; body?: unknown }>;
  reply: (op: string, accessToken?: string) => OpsReply;
};

export type AccountHarness = {
  storage: IosLikeStorage;
  keyStore: FakeKeyStore;
  session: SessionStorage;
  account: AccountCore;
  records: RecordSyncService;
  table: FakeTable;
  gate: FakeGate;
  auth: FakeAuth;
  ops: FakeOps;
  providers: FakeProviders;
  /** AccountService に渡した偽のタイマー（待ちの上限。U5） */
  timer: FakeTimer;
  clock: { t: number; now(): number };
  lines: string[];
  padded: ReturnType<typeof createPaddedStore>;
  views: Array<ReturnType<AccountCore['state']>>;
  /** 保存のセッションを置く（残り `expiresInSec` 秒） */
  putSession(options?: { expiresInSec?: number; userId?: string }): Promise<void>;
  /** 保存の状態を置く（起動の前の端末の様子） */
  putState(state: DeviceAccount): Promise<void>;
};

export type HarnessOptions = {
  storage?: IosLikeStorage;
  /** Android の写しの保存を使う（読みの失敗が、同じ起動の中で直る形。`storage` は使わない）。起こし直しても、同じものを渡す */
  android?: AndroidLikeStorage;
  keyStore?: FakeKeyStore;
  platform?: 'ios' | 'android';
  time?: number;
};

/** 起こし直しても、同じ鍵置き場・暗号を使う（暗号の値が、解ける） */
const sharedCipher = createNodeCipher();

export function createAccountHarness(options: HarnessOptions = {}): AccountHarness {
  // Android の写しは、同じ口（getItem・setItem・removeItem）。iOS 専用の道具（disk・faults）は、android のテストでは使わない
  const storage = (options.android as unknown as IosLikeStorage | undefined) ?? options.storage ?? createIosLikeStorage();
  const keyStore = options.keyStore ?? createFakeKeyStore();
  const lines: string[] = [];
  const clock = { t: options.time ?? NOW, now: () => clock.t };
  const log = createAccountLogPort((l) => lines.push(l), () => clock.t);
  const padded = createPaddedStore(storage, { log });
  const session = createSessionStorage({ padded, keyStore, cipher: sharedCipher, log });
  const table = createFakeTable();
  // サーバーの今の決まりを真似る（U5・BR3.11）：送る時のログインの持ち主は、端末に保存したセッションの持ち主
  table.authUid = async () => {
    const read = await session.read();
    return read.status === 'session' ? (JSON.parse(read.value) as { user: { id: string } }).user.id : undefined;
  };

  let account!: AccountCore;
  const records = createRecordSync({
    padded,
    session: { getUsable: (f) => account.sessionProvider.getUsable(f), diagnose: () => account.sessionProvider.diagnose() },
    table,
    net: { isOnline: async () => true },
    clock,
    timer: { after: () => () => undefined },
    log,
  });

  const gate: FakeGate = {
    calls: [],
    async ensureFresh(minRemaining) {
      gate.calls.push(minRemaining ?? -1);
      if (gate.next) return gate.next;
      const read = await session.read();
      if (read.status === 'unavailable') return { type: 'transient' };
      if (read.status === 'none') return { type: 'no_session' };
      const stored = JSON.parse(read.value) as { access_token: string; expires_at: number; user: { id: string } };
      if (stored.expires_at * 1000 - clock.t > (minRemaining ?? 120_000)) {
        return { type: 'fresh', accessToken: stored.access_token, userId: stored.user.id, expiresAt: stored.expires_at };
      }
      return { type: 'transient' };
    },
    async runWithFresh(fn, minRemaining) {
      const ensured = await gate.ensureFresh(minRemaining);
      if (ensured.type !== 'fresh') return ensured;
      return { type: 'used', value: await fn() };
    },
    async accessToken() {
      return 'token';
    },
  };

  const auth: FakeAuth = {
    signIns: 0,
    reads: 0,
    signInResult: async () => {
      await session.write(sessionJson(clock.t, 3600, { userId: 'user-new' }));
      return { reply: { type: 'ok' }, userId: 'user-new', sessionSaved: true };
    },
    // 既定：保存のセッションの持ち主（本物の Auth と同じに、いま端末にあるログインの持ち主を返す）
    linksResult: async () => {
      const read = await session.read();
      if (read.status !== 'session') return { reply: { type: 'no_reply' } };
      return {
        reply: { type: 'ok' },
        userId: (JSON.parse(read.value) as { user: { id: string } }).user.id,
        ...(auth.linkedProvider ? { provider: auth.linkedProvider, email: auth.linkedEmail } : {}),
      };
    },
    idTokenCalls: [],
    idTokenUserId: USER_B,
    async signInAnonymously() {
      auth.signIns += 1;
      return auth.signInResult();
    },
    async signInWithIdToken(provider, idToken, nonce) {
      auth.idTokenCalls.push({ op: 'sign_in', provider, idToken, nonce });
      if (auth.idTokenSignInResult) return auth.idTokenSignInResult();
      await session.write(sessionJson(clock.t, 3600, { userId: auth.idTokenUserId }));
      return { reply: { type: 'ok' }, userId: auth.idTokenUserId, sessionSaved: true };
    },
    async linkWithIdToken(provider, idToken, nonce) {
      auth.idTokenCalls.push({ op: 'link', provider, idToken, nonce });
      return auth.linkResult ? auth.linkResult() : { reply: { type: 'ok' } };
    },
    async readLinks() {
      auth.reads += 1;
      return auth.linksResult();
    },
  };

  const ops: FakeOps = {
    calls: [],
    reply: () => ({ type: 'json', status: 200, body: { ok: true, data: {} } }),
    async call(op, body, opts) {
      ops.calls.push({ op, accessToken: opts?.accessToken, body });
      return ops.reply(op, opts?.accessToken);
    },
  };

  let nonceCounter = 0;
  const providers: FakeProviders = {
    calls: [],
    async signIn(provider) {
      providers.calls.push(provider);
      if (providers.result) return providers.result(provider);
      nonceCounter += 1;
      return {
        type: 'ok',
        credential:
          provider === 'apple'
            ? { provider, idToken: SECRET_ID_TOKEN, nonce: `NONCE-${nonceCounter}`, authorizationCode: SECRET_AUTH_CODE }
            : { provider, idToken: SECRET_ID_TOKEN, nonce: `NONCE-${nonceCounter}` }, // Google も nonce を付ける（1.0.0・U2 の BR1.1）
      };
    },
  };

  const timer = createFakeTimer();
  account = createAccountService({
    padded,
    sessionStorage: session,
    gate,
    auth,
    ops,
    providers,
    records,
    clock,
    timer,
    ids: { uuid: () => `launch-${(idCounter += 1)}` },
    log,
    platform: options.platform ?? 'ios',
  });

  const views: AccountHarness['views'] = [];
  account.subscribe((v) => views.push(v));

  return {
    storage,
    keyStore,
    session,
    account,
    records,
    table,
    gate,
    auth,
    ops,
    providers,
    timer,
    clock,
    lines,
    padded,
    views,
    async putSession(o = {}) {
      await session.write(sessionJson(clock.t, o.expiresInSec ?? 3600, { userId: o.userId ?? USER_A }));
    },
    async putState(state) {
      await storage.setItem(ACCOUNT_KEY, JSON.stringify(state).padEnd(1100, ' '));
    },
  };
}

/**
 * 保存を起こし直して、新しい AccountService（起動し直し）を作る。**この時点の保存と鍵置き場を写し取る**（元のハーネスが、そのあと保存や鍵を変えても、写しは変わらない。
 * 「途中で止めて開き直す」を、止めたい場所で写し取って作るため）
 */
export function reopen(h: AccountHarness, configure?: (storage: IosLikeStorage) => void, options: Omit<HarnessOptions, 'storage' | 'keyStore'> = {}): AccountHarness {
  const storage = h.storage.restart();
  configure?.(storage);
  const keyStore = createFakeKeyStore();
  for (const [key, value] of h.keyStore.values) keyStore.values.set(key, value);
  return createAccountHarness({ storage, keyStore, time: h.clock.t, ...options });
}
