/**
 * U6 型の約束（GA の条件 3・XT-10）。U7・U8 が `import type` して使う型を、テストの中で代入して確かめる。
 * 名前や形が変わると、このファイルの型の確かめ（`npm run typecheck`）が落ちる。`@ts-expect-error` の行は、
 * 「その代入はできない」ことを確かめている（できてしまうと、expect-error が未使用になって落ちる）。
 */
import type { AccountService, AccountView, AcknowledgeResult, StorageHealth } from '../../src/account/accountTypes';
import type {
  PendingStatus,
  RecordState,
  RecordSync,
  RecordSyncEvent,
  RecordSyncForPlay,
} from '../../src/account/recordSyncTypes';
import type { AccountNotice, AccountOperationKind, GoneReason, LoginRestore, StorageKind } from '../../src/account/types';

/** U8 が使う口は、この 4 つだけ（C-B6。0.3.1 の B-10 で、仮の記録の `saveDraft` を足した） */
type PlayPort = Pick<RecordSync, 'saveRecord' | 'saveDraft' | 'recordState' | 'subscribe'>;

describe('U6 types contract', () => {
  it('U6-XT-10: the narrow port U8 uses is assignable from the full RecordSync, and has exactly four members', () => {
    const play: RecordSyncForPlay = {
      async saveRecord(record) {
        return { clientId: record.clientId, outcome: 'kept' };
      },
      async saveDraft() {
        // 仮の記録（B-10）
      },
      recordState: () => 'unknown',
      subscribe: () => () => undefined,
    };
    const narrow: PlayPort = play;
    expect(Object.keys(narrow).sort()).toEqual(['recordState', 'saveDraft', 'saveRecord', 'subscribe']);

    // 4 つのメンバーの名前が変わったら、この代入が型の誤りになる
    const names: Array<keyof PlayPort> = ['saveRecord', 'saveDraft', 'recordState', 'subscribe'];
    expect(names).toHaveLength(4);
    // @ts-expect-error U8 の口に、U6 の中の約束（持ち主を入れる）は入っていない
    const notThere: PlayPort['assignOwner'] = undefined;
    expect(notThere).toBeUndefined();
  });

  it('U6-XT-10: recordState has the six values of C-B1/C-B5, and PendingStatus carries blocked (C-A6)', () => {
    const states: RecordState[] = ['sent', 'kept', 'failed', 'discarded', 'unsaved', 'unknown'];
    expect(new Set(states).size).toBe(6);
    // @ts-expect-error 知らない値は代入できない
    const bad: RecordState = 'queued';
    expect(bad).toBe('queued');

    const status: PendingStatus = { count: 0, hasFailed: false, blocked: false };
    expect(Object.keys(status).sort()).toEqual(['blocked', 'count', 'hasFailed']);
    // @ts-expect-error blocked を省くことはできない（C-A6）
    const missing: PendingStatus = { count: 0, hasFailed: false };
    expect(missing.count).toBe(0);
  });

  it('U6-XT-10: every account notification carries readStatus (C-A1) and cleanupPending (C-A5)', () => {
    const view: AccountView = { phase: 'not_started', readStatus: 'ok', cleanupPending: false };
    expect(view.readStatus).toBe('ok');
    const unreadable: AccountView = { phase: 'not_started', readStatus: 'unreadable', cleanupPending: true };
    expect(unreadable.readStatus).toBe('unreadable');
    // @ts-expect-error readStatus を省いた知らせは作れない（C-A1）
    const noRead: AccountView = { phase: 'not_started', cleanupPending: false };
    expect(noRead.phase).toBe('not_started');
    // @ts-expect-error linkedEmail は保存の形（DeviceAccount）に置かない（SD6）。AccountView だけが持つ
    const stored: import('../../src/account/types').DeviceAccount = { phase: 'linked', linkedEmail: 'a@example.com' };
    expect(stored.phase).toBe('linked');
  });

  it('U6-XT-10: acknowledgeLoss takes exactly the four kinds (C-A4) and refuses anything else by type and by result', () => {
    const kinds: StorageKind[] = ['state', 'session', 'records', 'upgrade'];
    expect(new Set(kinds).size).toBe(4);
    // @ts-expect-error 保存のキーの文字は受けない（GR14-a）
    const key: StorageKind = 'nekoui.account.v1';
    expect(key).toBe('nekoui.account.v1');

    const refused: AcknowledgeResult = { ok: false, reason: 'unknown_kind' };
    expect(refused.ok).toBe(false);
  });

  it('U6-XT-10: the AccountService type exposes the C-A1…C-A7 members', () => {
    const health: StorageHealth = { kinds: [{ kind: 'records', nulls: 2 }] };
    const restore: LoginRestore[] = ['none', 'decrypted', 'discarded'];
    expect(restore).toHaveLength(3);
    expect(health.kinds[0].kind).toBe('records');

    const members: Array<keyof AccountService> = [
      'state',
      'subscribe',
      'reread',
      'availableProviders',
      'start',
      'link',
      'restoreFromWelcome',
      'restoreIntoLinked',
      'deleteAccount',
      'checkOnOpen',
      'checkOnForeground',
      'onDeviceDeleted',
      'storageHealth',
      'acknowledgeLoss',
      'loginRestore',
    ];
    expect(new Set(members).size).toBe(15);
  });

  it('U5-型: logout・switchAccount が AccountService の口にある。わけに logged_out・操作の種類に logout・switch・知らせに same_account がある。知らない値は代入できない', () => {
    const members: Array<keyof AccountService> = ['logout', 'switchAccount'];
    expect(members).toHaveLength(2);
    const reasons: GoneReason[] = ['other_device', 'inactive', 'merged', 'session_lost', 'logged_out'];
    expect(new Set(reasons).size).toBe(5);
    const kinds: AccountOperationKind[] = ['start', 'link', 'restore_welcome', 'restore_merge', 'delete', 'logout', 'switch'];
    expect(new Set(kinds).size).toBe(7);
    const notices: AccountNotice[] = ['none', 'linked_no_records', 'restored', 'unfinished_delete', 'same_account'];
    expect(new Set(notices).size).toBe(5);
    // @ts-expect-error 知らない値は代入できない
    const badReason: GoneReason = 'signed_out';
    expect(badReason).toBe('signed_out');
    // @ts-expect-error ログアウトの口は、引数を取らない（確認の画面は、画面の側）
    const noArgs: Parameters<AccountService['logout']> = ['google'];
    expect(noArgs).toHaveLength(1);
  });

  it('U5-型: RecordSync の持ち主の口は、持ち主を指す形（全員を空にする・「ただし、この持ち主は除く」の形を、型で作れない）', () => {
    const port: Pick<RecordSync, 'clearOwner' | 'discardAll'> = {
      async clearOwner(userId) {
        expect(typeof userId).toBe('string');
      },
      async discardAll(reason, userId) {
        expect([reason, userId]).toBeDefined();
      },
    };
    // 型の確かめだけ（呼ばない）：次の 3 つの呼び出しは、型の誤りになる
    const typeOnly = () => {
      // @ts-expect-error 持ち主を指さない呼び出しは作れない（BR3.6）
      void port.clearOwner();
      // @ts-expect-error 対象のアカウントを指さない「消す」は作れない（NFR4.6）
      void port.discardAll('device_deleted');
      // @ts-expect-error `{ except }` の形は、もうない
      void port.clearOwner({ except: 'user-a' });
    };
    expect(typeof typeOnly).toBe('function');
    expect(Object.keys(port).sort()).toEqual(['clearOwner', 'discardAll']);
  });

  it('U6-XT-10: the RecordSync notification carries the status and may name one record (C-B2)', () => {
    const event: RecordSyncEvent = { status: { count: 1, hasFailed: false, blocked: false } };
    const withRecord: RecordSyncEvent = { clientId: 'c1', state: 'sent', status: event.status };
    expect(withRecord.state).toBe('sent');
  });
});
