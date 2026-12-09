/**
 * U7 のテストの助け：偽物だけで `AppServices` と controller を作る（LC11）。本物の保存・通信・端末の部品には触れない。
 * 呼んだ順は、1 つの `order`（偽物どうしで共有）に集める（起動の順の確かめ。CT-10・CT-12）。
 */
import type { CameraPermissionStatus } from '../../../src/play/cameraInvitation';
import type { CameraPermissionReader } from '../../../src/play/cameraPermission';
import type { LogSink } from '../../../src/shell/logSink';
import { createAnnouncer } from '../../../src/ui/announcer';
import { createAppController, type AppController } from '../../../src/state/appController';
import type { AppServices } from '../../../src/state/assemble';
import type { PaddedStore } from '../../../src/settings';
import { TEST_CATALOG } from '../settingsHarness';
import { createFakeAccount, createFakeLegacyUpgrade, createFakeRecords, type FakeAccount, type FakeLegacyUpgrade, type FakeRecords } from './fakeAccount';
import { createFakeSettingsStore, type FakeSettingsStore } from './fakeSettingsStore';
import {
  createFakeAppState,
  createFakeNetInfo,
  createFakePageOpener,
  createRecordingLogSink,
  type FakeAppState,
  type FakeNetInfo,
  type FakePageOpener,
  type RecordingLogSink,
} from './fakePorts';

export type FakePadded = {
  padded: PaddedStore;
  /** `ensureMarkKey` を止める。`finish` で終わる（`failed` なら、`{ status: 'failed' }`） */
  holdMarkKey(): { finish(result?: 'ok' | 'failed'): void };
  calls: { ensureMarkKey: number };
};

export function createFakePadded(order: string[]): FakePadded {
  let hold: Promise<'ok' | 'failed'> | undefined;
  const calls = { ensureMarkKey: 0 };
  const padded = {
    async ensureMarkKey() {
      order.push('padded.ensureMarkKey');
      calls.ensureMarkKey += 1;
      const wait = hold;
      hold = undefined;
      const result = wait ? await wait : 'ok';
      return result === 'ok' ? { status: 'ok' as const, created: true } : { status: 'failed' as const, cause: 'fake' };
    },
    read: async () => ({ status: 'missing' }),
    write: async () => ({ status: 'ok' }),
    remove: async () => ({ status: 'ok' }),
    whenMarksSettled: async () => undefined,
    health: () => [],
    hasUnsavedMarks: () => false,
  } as unknown as PaddedStore;
  return {
    padded,
    calls,
    holdMarkKey() {
      let release: (r: 'ok' | 'failed') => void = () => undefined;
      hold = new Promise<'ok' | 'failed'>((resolve) => (release = resolve));
      return { finish: (r = 'ok') => release(r) };
    },
  };
}

/**
 * 端末（OS）のカメラの許可の状態の偽物（U4）。`status` を差しかえて使う。初めは `unreadable`（印を決める道が、何も書かない形）。
 * `throws` が true のときは、読む口が投げる。呼ばれた数を `calls` に数える。本物（実機）の値は、これでは確かめられない
 */
export type FakeCameraPermission = {
  status: CameraPermissionStatus;
  throws: boolean;
  calls: number;
  read: CameraPermissionReader;
};

export function createFakeCameraPermission(status: CameraPermissionStatus = 'unreadable'): FakeCameraPermission {
  const fake: FakeCameraPermission = {
    status,
    throws: false,
    calls: 0,
    read: () => {
      fake.calls += 1;
      if (fake.throws) throw new Error('fake permission read failed');
      return fake.status;
    },
  };
  return fake;
}

export type TestRig = {
  services: AppServices;
  /** U4：許可の状態の偽物（`status`・`throws` を差しかえる。`calls` は読まれた数） */
  cameraPermission: FakeCameraPermission;
  controller: AppController;
  order: string[];
  settings: FakeSettingsStore;
  account: FakeAccount;
  records: FakeRecords;
  legacy: FakeLegacyUpgrade;
  padded: FakePadded;
  net: FakeNetInfo;
  appState: FakeAppState;
  page: FakePageOpener;
  log: RecordingLogSink;
  spoken: string[];
  flags: { saved: { cameraDebugOn: boolean }[]; loaded: { cameraDebugOn: boolean } };
  /** 起動の順を最後まで進める。最初の状態の知らせ（ready）も送る */
  bootReady(view?: Parameters<FakeAccount['setView']>[0]): Promise<void>;
};

export function createRig(
  options: {
    platform?: 'ios' | 'android';
    viewOnBoot?: Parameters<FakeAccount['setView']>[0];
    /** ログの出し口を差しかえる（UT-16: 本物の `createLogSink` に、投げる行き先を渡す）。渡さなければ、記録する偽物 */
    logSink?: LogSink;
  } = {},
): TestRig {
  const order: string[] = [];
  const settings = createFakeSettingsStore();
  const account = createFakeAccount({ phase: 'anonymous' });
  const records = createFakeRecords();
  const legacy = createFakeLegacyUpgrade();
  const padded = createFakePadded(order);
  const net = createFakeNetInfo();
  const appState = createFakeAppState();
  const page = createFakePageOpener();
  const log = createRecordingLogSink();
  const cameraPermission = createFakeCameraPermission();
  const flags = { saved: [] as { cameraDebugOn: boolean }[], loaded: { cameraDebugOn: false } };

  // 呼んだ順を、1 つの order に集める（偽物の `order` を包む）
  const wrap = <T extends object>(target: T, prefix: string, names: string[]): T => {
    for (const name of names) {
      const original = (target as Record<string, unknown>)[name] as (...a: unknown[]) => unknown;
      (target as Record<string, unknown>)[name] = (...args: unknown[]) => {
        order.push(`${prefix}.${name}`);
        return original.apply(target, args);
      };
    }
    return target;
  };
  wrap(settings, 'settings', ['loadSettings', 'resetDeviceSettings']);
  wrap(account.core, 'account', ['checkOnOpen', 'onDeviceDeleted', 'checkOnForeground', 'onNetworkRestored', 'reread']);
  wrap(legacy.service, 'legacy', ['run']);
  wrap(records.service, 'records', ['startAutoRetry', 'retry']);

  const services: AppServices = {
    platform: options.platform ?? 'ios',
    catalog: TEST_CATALOG,
    padded: padded.padded,
    settings,
    account: account.core,
    records: records.service,
    legacyUpgrade: legacy.service,
    debugFlags: {
      load: async () => flags.loaded,
      save: async (next) => void flags.saved.push(next),
    },
    net,
    cameraPermission: cameraPermission.read,
    page: { openPage: page.open, isOnline: () => net.isOnline() },
    log: options.logSink ?? log,
    versionLabel: 'v0.3.0 (13)',
  };
  const spoken: string[] = [];
  const announcer = createAnnouncer({ speak: (t) => void spoken.push(t), initialActive: true });
  const controller = createAppController(services, announcer, {
    appState: { currentState: 'active', addEventListener: (_t, l) => appState.addEventListener('change', l as never) },
  });
  return {
    services,
    cameraPermission,
    controller,
    order,
    settings,
    account,
    records,
    legacy,
    padded,
    net,
    appState,
    page,
    log,
    spoken,
    flags,
    async bootReady(view) {
      await controller.boot();
      account.setView({ readStatus: 'ok', ...(options.viewOnBoot ?? {}), ...(view ?? {}) });
      await flush();
    },
  };
}

/** 約束の連なりを流す（偽物の await を何段か進める） */
export async function flush(times = 20): Promise<void> {
  for (let i = 0; i < times; i += 1) await Promise.resolve();
}
