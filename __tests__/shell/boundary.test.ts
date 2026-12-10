/**
 * UT-08: 受け取った値の表（SD3）を、行ごとに。投げず、決めた見え方になり、警告が 1 つ。
 * どの行でも S0 に移らず、操作を始めない（ここでは、そろえた値が「S0 にならない側」であることを見る）。
 */
import { readAccount, readOperation, readPending, readProviders, readReadStatus, readStorageKinds } from '../../src/shell/boundary';
import { decideRoute } from '../../src/shell/decideRoute';

describe('UT-08: readReadStatus（SD3 の行 1）', () => {
  it('ok と unreadable は、そのまま。警告なし', () => {
    expect(readReadStatus('ok')).toEqual({ value: 'ok', warnings: [] });
    expect(readReadStatus('unreadable')).toEqual({ value: 'unreadable', warnings: [] });
  });
  it.each([undefined, null, 'OK', 'ready', 1, true, {}, []])('知らない値 %p は unreadable。警告が 1 つ', (raw) => {
    const r = readReadStatus(raw);
    expect(r.value).toBe('unreadable');
    expect(r.warnings).toHaveLength(1);
    expect(r.warnings[0]).toMatchObject({ place: 'readStatus', field: 'readStatus' });
  });
});

describe('UT-08: readAccount（phase・goneReason・linkedEmail・cleanupPending）', () => {
  const ok = { readStatus: 'ok', cleanupPending: false };

  it('正しい形は、そのまま。警告なし', () => {
    const r = readAccount({ ...ok, phase: 'linked', linkedProvider: 'google', linkedEmail: 'a@example.com' });
    expect(r.value).toEqual({ readStatus: 'ok', phase: 'linked', linkedProvider: 'google', linkedEmail: 'a@example.com', cleanupPending: false });
    expect(r.warnings).toEqual([]);
  });

  it('account の phase が知らない値 → phase = unknown。警告が 1 つ。S0 にも S2 にも移らない（起動の最初なら unreadable）', () => {
    const r = readAccount({ ...ok, phase: 'archived' });
    expect(r.value.phase).toBe('unknown');
    expect(r.warnings).toEqual([{ place: 'readAccount', field: 'phase', value: 'archived' }]);
    const route = decideRoute({ ready: true, readStatus: r.value.readStatus, phase: r.value.phase, playing: false, previous: 'loading' });
    expect(route).toBe('unreadable');
    expect(decideRoute({ ready: true, readStatus: r.value.readStatus, phase: r.value.phase, playing: false, previous: 'home' })).toBe('home');
  });

  it('goneReason が知らない値 → なし。警告が 1 つ。S0 のまま（わけの 1 行・M12 以外の帯は出ない）', () => {
    const r = readAccount({ ...ok, phase: 'gone', goneReason: 'strange' });
    expect(r.value.goneReason).toBeUndefined();
    expect(r.value.phase).toBe('gone');
    expect(r.warnings).toEqual([{ place: 'readAccount', field: 'goneReason', value: 'strange' }]);
  });

  it('goneReason が正しい 4 つのどれかなら、そのまま。ないときは警告なし', () => {
    for (const goneReason of ['other_device', 'inactive', 'merged', 'session_lost']) {
      expect(readAccount({ ...ok, phase: 'gone', goneReason })).toEqual({
        value: { readStatus: 'ok', phase: 'gone', goneReason, cleanupPending: false },
        warnings: [],
      });
    }
    expect(readAccount({ ...ok, phase: 'gone' }).warnings).toEqual([]);
  });

  it('U5: goneReason が logged_out なら、そのまま読む（知らない値として退けない）。警告なし。ほかの 4 つと並べても、知らない値は、なしのまま', () => {
    expect(readAccount({ ...ok, phase: 'not_started', goneReason: 'logged_out' })).toEqual({
      value: { readStatus: 'ok', phase: 'not_started', goneReason: 'logged_out', cleanupPending: false },
      warnings: [],
    });
    expect(readAccount({ ...ok, phase: 'not_started', goneReason: 'signed_out' }).value.goneReason).toBeUndefined();
  });

  it('linkedEmail がない・空 → なし（警告なし）。文字でない値 → なし。警告が 1 つ（値は型の名前だけで、アドレスは入らない）', () => {
    for (const linkedEmail of ['', '   ']) {
      const empty = readAccount({ ...ok, phase: 'linked', linkedEmail });
      expect(empty.value.linkedEmail).toBeUndefined();
      expect(empty.warnings).toEqual([]);
    }
    expect(readAccount({ ...ok, phase: 'linked' }).value.linkedEmail).toBeUndefined();
    const r = readAccount({ ...ok, phase: 'linked', linkedEmail: 12345 });
    expect(r.value.linkedEmail).toBeUndefined();
    expect(r.warnings).toEqual([{ place: 'readAccount', field: 'linkedEmail', value: 'number' }]);
  });

  it('CT-05: cleanupPending：ない・真偽でない → 偽。警告が 1 つ。route は変わらない（S0 になるのは、これまでと同じ条件だけ）', () => {
    for (const cleanupPending of [undefined, 'yes', 1, null]) {
      const r = readAccount({ readStatus: 'ok', phase: 'gone', cleanupPending });
      expect(r.value.cleanupPending).toBe(false);
      expect(r.warnings).toEqual([expect.objectContaining({ place: 'readAccount', field: 'cleanupPending' })]);
    }
    expect(readAccount({ readStatus: 'ok', phase: 'gone', cleanupPending: true }).value.cleanupPending).toBe(true);
    expect(readAccount({ readStatus: 'ok', phase: 'gone', cleanupPending: true }).warnings).toEqual([]);
  });

  it('readStatus が付いていない・知らない値 → unreadable（phase は使わない側）。警告が 1 つ', () => {
    const r = readAccount({ phase: 'not_started', cleanupPending: false });
    expect(r.value.readStatus).toBe('unreadable');
    expect(r.warnings).toEqual([expect.objectContaining({ field: 'readStatus' })]);
    expect(decideRoute({ ready: true, readStatus: r.value.readStatus, phase: r.value.phase, playing: false, previous: 'loading' })).toBe('unreadable');
  });

  it('オブジェクトでない値・null が来ても、投げず、unreadable・unknown に倒す', () => {
    for (const raw of [undefined, null, 'x', 5, []]) {
      const r = readAccount(raw);
      expect(r.value).toMatchObject({ readStatus: 'unreadable', phase: 'unknown', cleanupPending: false });
      expect(r.warnings.length).toBeGreaterThan(0);
    }
  });

  it('警告の値は 40 文字で切る。アドレスや ID の形の文字は、警告の場所・名前に入らない', () => {
    const r = readAccount({ ...ok, phase: 'x'.repeat(100) });
    expect(r.warnings[0].value).toBe(`${'x'.repeat(40)}…`);
    const email = readAccount({ ...ok, phase: 'linked', linkedEmail: { a: 'someone@example.com' } });
    expect(JSON.stringify(email.warnings)).not.toContain('example.com');
  });
});

describe('UT-08: readOperation（SD3 の行 4〜6）', () => {
  it('正しい形は、そのまま。警告なし', () => {
    expect(readOperation({ kind: 'link', status: 'failed', error: { kind: 'already_linked' }, notice: 'none' })).toEqual({
      value: { kind: 'link', status: 'failed', errorKind: 'already_linked', notice: 'none' },
      warnings: [],
    });
  });

  it('AccountError の kind が知らない値 → errorKind = unknown（その操作の「そのほか」の文）。警告が 1 つ', () => {
    const r = readOperation({ kind: 'start', status: 'failed', error: { kind: 'brand_new_error' } });
    expect(r.value.errorKind).toBe('unknown');
    expect(r.warnings).toEqual([{ place: 'readOperation', field: 'errorKind', value: 'brand_new_error' }]);
  });

  it('operation の kind が知らない値で running → kind = unknown・status = running（busy として扱う）。警告が 1 つ', () => {
    const r = readOperation({ kind: 'teleport', status: 'running' });
    expect(r.value).toMatchObject({ kind: 'unknown', status: 'running' });
    expect(r.warnings).toEqual([{ place: 'readOperation', field: 'kind', value: 'teleport' }]);
  });

  it('operation の status が知らない値 → 走っていないとして扱う（idle）。警告が 1 つ', () => {
    const r = readOperation({ kind: 'link', status: 'paused' });
    expect(r.value.status).toBe('idle');
    expect(r.warnings).toEqual([{ place: 'readOperation', field: 'status', value: 'paused' }]);
  });

  it('operation がない（undefined・null）→ 走っていない。警告なし。オブジェクトでない値 → 警告が 1 つ', () => {
    expect(readOperation(undefined)).toEqual({ value: { kind: 'unknown', status: 'idle', notice: 'none' }, warnings: [] });
    expect(readOperation(null).warnings).toEqual([]);
    expect(readOperation('x').warnings).toHaveLength(1);
  });

  it('U5: 操作の種類 logout・switch と、知らせ same_account は、そのまま読む（警告なし）', () => {
    expect(readOperation({ kind: 'logout', status: 'succeeded' })).toEqual({ value: { kind: 'logout', status: 'succeeded', notice: 'none' }, warnings: [] });
    expect(readOperation({ kind: 'switch', status: 'succeeded', notice: 'same_account' })).toEqual({
      value: { kind: 'switch', status: 'succeeded', notice: 'same_account' },
      warnings: [],
    });
    expect(readOperation({ kind: 'switch', status: 'failed', error: { kind: 'not_linked' } }).value).toMatchObject({ kind: 'switch', errorKind: 'not_linked' });
  });

  it('notice が知らない値 → none。警告が 1 つ', () => {
    const r = readOperation({ kind: 'restore_merge', status: 'succeeded', notice: 'party' });
    expect(r.value.notice).toBe('none');
    expect(r.warnings).toHaveLength(1);
  });
});

describe('UT-08: readProviders（SD3 の行 7）', () => {
  it('知らない値は捨てる。警告が 1 つ（値ごと）', () => {
    const r = readProviders(['google', 'facebook'], 'ios');
    expect(r.value).toEqual(['google']);
    expect(r.warnings).toEqual([{ place: 'readProviders', field: 'provider', value: 'facebook' }]);
  });
  it('Android で apple が入っていても捨てる（警告なし）。iOS では残す。重なりは捨てる', () => {
    expect(readProviders(['apple', 'google'], 'android')).toEqual({ value: ['google'], warnings: [] });
    expect(readProviders(['apple', 'google', 'apple'], 'ios')).toEqual({ value: ['apple', 'google'], warnings: [] });
  });
  it('空・配列でない → 空（サインインのボタンを出さない）。配列でない値は警告が 1 つ', () => {
    expect(readProviders([], 'ios')).toEqual({ value: [], warnings: [] });
    expect(readProviders(undefined, 'ios')).toEqual({ value: [], warnings: [] });
    expect(readProviders('google', 'ios').warnings).toHaveLength(1);
  });
});

describe('UT-08: readPending（SD3 の行 8。C-A6 の blocked）', () => {
  it('正しい形は、そのまま', () => {
    expect(readPending({ count: 3, hasFailed: true, blocked: false })).toEqual({ value: { count: 3, hasFailed: true, blocked: false }, warnings: [] });
  });
  it.each([-1, 1.5, NaN, '3', null, undefined])('count が %p → 0。警告が 1 つ（S9a の件数の文を出さない）', (count) => {
    const r = readPending({ count, hasFailed: false, blocked: false });
    expect(r.value.count).toBe(0);
    expect(r.warnings).toEqual([expect.objectContaining({ field: 'count' })]);
  });
  it('hasFailed・blocked が真偽でない → 偽。警告が 1 つずつ。blocked だけが真なら、真', () => {
    const r = readPending({ count: 0, hasFailed: 'yes', blocked: 1 });
    expect(r.value).toEqual({ count: 0, hasFailed: false, blocked: false });
    expect(r.warnings).toHaveLength(2);
    expect(readPending({ count: 0, hasFailed: false, blocked: true }).value.blocked).toBe(true);
  });
  it('blocked が付いていない古い形 → 偽。警告が 1 つ。オブジェクトでない値も、投げない', () => {
    expect(readPending({ count: 2, hasFailed: false }).value.blocked).toBe(false);
    expect(readPending({ count: 2, hasFailed: false }).warnings).toHaveLength(1);
    expect(readPending(undefined).value).toEqual({ count: 0, hasFailed: false, blocked: false });
  });
});

describe('UT-08: readStorageKinds（読めなかった印の付いた種類。C-A3）', () => {
  it('種類の順は、state・session・records・upgrade。重なりは 1 つにする。保存のキーの文字は受けない', () => {
    const r = readStorageKinds({
      kinds: [
        { kind: 'upgrade', nulls: 1 },
        { kind: 'state', nulls: 2 },
        { kind: 'state', nulls: 2 },
        { kind: 'records', nulls: 1 },
      ],
    });
    expect(r.value).toEqual([
      { kind: 'state', nulls: 2 },
      { kind: 'records', nulls: 1 },
      { kind: 'upgrade', nulls: 1 },
    ]);
    expect(r.warnings).toEqual([]);
  });
  it('null の数（nulls）：0 は「この起動で初めて」、1 以上は「開き直しても読めなかった」。重なりは大きいほう。整数でない・負・ないときは 0 で警告 1 つ', () => {
    expect(readStorageKinds({ kinds: [{ kind: 'state', nulls: 0 }] }).value).toEqual([{ kind: 'state', nulls: 0 }]);
    expect(readStorageKinds({ kinds: [{ kind: 'state', nulls: 0 }, { kind: 'state', nulls: 3 }] }).value).toEqual([{ kind: 'state', nulls: 3 }]);
    for (const bad of [-1, 1.5, NaN, '2', null, undefined]) {
      const r = readStorageKinds({ kinds: [{ kind: 'session', nulls: bad }] });
      expect(r.value).toEqual([{ kind: 'session', nulls: 0 }]);
      expect(r.warnings).toEqual([expect.objectContaining({ place: 'readStorageKinds', field: 'nulls' })]);
    }
  });
  it('知らない種類（保存のキーの文字を含む）は捨て、警告が 1 つ。空・形が違うときは空', () => {
    const r = readStorageKinds({ kinds: [{ kind: 'nekoui.account.v1', nulls: 1 }] });
    expect(r.value).toEqual([]);
    expect(r.warnings).toHaveLength(1);
    expect(readStorageKinds({ kinds: [] })).toEqual({ value: [], warnings: [] });
    expect(readStorageKinds(undefined).value).toEqual([]);
  });
});
