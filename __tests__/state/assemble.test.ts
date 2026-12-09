/**
 * 組み立ての約束 C-S1・C-S2（`src/state/assemble.ts`・`currentAuthKey.ts`）：CT-09・CT-11。
 * 作る関数は、偽物（作った数・渡された物を数える）に差しかえる。本物の保存・通信・端末の部品には触れない。
 */
import type { AccountSystem, AccountSystemDeps } from '../../src/account';
import type { PaddedStore, SettingsStore } from '../../src/settings';
import { buildFromPadded, createAppServices, type AssembleDeps } from '../../src/state/assemble';
import { buildCurrentAuthKey } from '../../src/state/currentAuthKey';
import { createFakeAccount, createFakeLegacyUpgrade, createFakeRecords } from '../helpers/u7/fakeAccount';
import { createFakeSettingsStore } from '../helpers/u7/fakeSettingsStore';
import { createFakeNetInfo, createFakePageOpener, createRecordingLogSink } from '../helpers/u7/fakePorts';
import { TEST_CATALOG } from '../helpers/settingsHarness';

function rig(...args: [unknown?]) {
  const supabaseUrl = args.length > 0 ? args[0] : 'https://abc.supabase.co'; // undefined を渡したときも、そのまま渡す
  const made = { padded: [] as PaddedStore[], settingsGot: [] as (PaddedStore | undefined)[], accountDeps: [] as AccountSystemDeps[] };
  const settings = createFakeSettingsStore();
  const keys = { getAllKeys: async () => ['sb-old-auth-token', 'sb-abc-auth-token'] };
  const deps: AssembleDeps = {
    platform: 'ios',
    catalog: TEST_CATALOG,
    storage: { getItem: async () => null, setItem: async () => undefined, removeItem: async () => undefined },
    keys,
    supabaseUrl,
    account: {} as AssembleDeps['account'],
    debugFlags: { load: async () => ({ cameraDebugOn: false }), save: async () => undefined },
    net: createFakeNetInfo(),
    cameraPermission: () => 'unreadable',
    page: { openPage: createFakePageOpener().open, isOnline: async () => true },
    log: createRecordingLogSink(),
    versionLabel: 'v0.3.0 (13)',
    factories: {
      createPaddedStore: () => {
        const p = { id: made.padded.length + 1 } as unknown as PaddedStore;
        made.padded.push(p);
        return p;
      },
      createSettingsStore: (_s, _c, options): SettingsStore => {
        made.settingsGot.push(options.padded);
        return settings;
      },
      createAccountSystem: (d): AccountSystem => {
        made.accountDeps.push(d);
        return { account: createFakeAccount().core, records: createFakeRecords().service, legacyUpgrade: createFakeLegacyUpgrade().service };
      },
    },
  };
  return { deps, made, keys, settings };
}

describe('CT-09: （C-S1）包みは 1 つだけ', () => {
  it('包みを作った数が 1。U3 の設定の保存と U6 のアカウントの組み立てが、同じ物を受ける', () => {
    const { deps, made } = rig();
    const services = createAppServices(deps);
    expect(made.padded).toHaveLength(1);
    expect(made.settingsGot).toEqual([made.padded[0]]);
    expect(made.accountDeps[0].padded).toBe(made.padded[0]);
    expect(services.padded).toBe(made.padded[0]);
  });

  it('U6 の組み立てに、U3 の設定の保存（upgradeFromV2 を持つ物）が渡る。組み立てる回数は 1 回', () => {
    const { deps, made, settings } = rig();
    createAppServices(deps);
    expect(made.accountDeps).toHaveLength(1);
    expect(made.accountDeps[0].settings).toBe(settings);
  });

  it('padded なしの組み立ては、断られる：型で（@ts-expect-error）も、実行時でも', () => {
    const { deps } = rig();
    // @ts-expect-error 包みは必須の引数。渡し忘れは、型で止まる
    const missingType = () => buildFromPadded(deps);
    expect(missingType).toThrow();
    expect(() => buildFromPadded(undefined as unknown as PaddedStore, deps)).toThrow('padded is required');
  });

  it('`ensureMarkKey` は、ここでは呼ばない（起動の順が呼ぶ。CT-10 は controller のテスト）', () => {
    const { deps } = rig();
    let called = 0;
    deps.factories.createPaddedStore = () => ({ ensureMarkKey: async () => void (called += 1) }) as unknown as PaddedStore;
    createAppServices(deps);
    expect(called).toBe(0);
  });
});

describe('CT-11: （C-S2）currentAuthKey と keys', () => {
  it('偽の住所 https://abc.supabase.co から sb-abc-auth-token ができ、U6 に渡る。keys は、そのまま U6 に渡る', () => {
    const { deps, made, keys } = rig('https://abc.supabase.co');
    createAppServices(deps);
    expect(made.accountDeps[0].currentAuthKey).toBe('sb-abc-auth-token');
    expect(made.accountDeps[0].keys).toBe(keys);
  });

  it('buildCurrentAuthKey：名前の最初の部分だけ。大文字・ポート・パスがあっても。実際の住所はテストに置かない', () => {
    expect(buildCurrentAuthKey('https://xyz123.supabase.co/')).toBe('sb-xyz123-auth-token');
    expect(buildCurrentAuthKey('  https://proj.example.test:8443/rest/v1  ')).toBe('sb-proj-auth-token');
  });

  it('住所がない・読めない・https でない形では、作らず（undefined）、アプリは起動で倒れない。警告は組み立てのログに出さない（値を出さないため）', () => {
    for (const bad of [undefined, null, '', 'abc', 'http://abc.supabase.co', 'ftp://x', 5, {}]) {
      expect(buildCurrentAuthKey(bad)).toBeUndefined();
      const { deps, made } = rig(bad);
      expect(() => createAppServices(deps)).not.toThrow();
      expect(made.accountDeps[0]).not.toHaveProperty('currentAuthKey');
    }
  });

  it('住所の値は、組み立ての結果（AppServices）にも、ログの出し口にも残らない', () => {
    const { deps } = rig('https://secret-project.supabase.co');
    const services = createAppServices(deps);
    expect(JSON.stringify(Object.keys(services))).not.toContain('secret-project');
    expect((deps.log as ReturnType<typeof createRecordingLogSink>).reports).toEqual([]);
  });
});
