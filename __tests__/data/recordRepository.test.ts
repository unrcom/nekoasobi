import { createRecordRepository, RecordError } from '../../src/data/recordRepository';
import { createFakeQuery, createFakeSupabase } from '../helpers/fakeSupabase';

const USER = 'user-1';

const rows = [
  {
    id: 'r2',
    user_id: USER,
    played_at: '2026-11-03T11:15:00.000Z',
    duration_ms: 750_000,
    cat_duration_ms: 700_000,
    human_duration_ms: 50_000,
    tap_count: null,
    hit_counts: null,
    capped_at_minutes: null,
    elapsed_ms: 760_000,
    camera_used: true,
    memo: 'ミケとトラ',
    client_id: 'c2',
  },
  // 前の版（v0.1 以前）の行。実際の PostgreSQL は、送らなかった列を undefined（キー省略）ではなく
  // 列の実際の値（0002・0005 は NULL を許す列なので null）で返す（R-03）。
  {
    id: 'r1',
    user_id: USER,
    played_at: '2026-11-02T10:02:00.000Z',
    duration_ms: 365_000,
    cat_duration_ms: null,
    human_duration_ms: null,
    tap_count: null,
    hit_counts: null,
    elapsed_ms: null,
    camera_used: null,
    memo: null,
    client_id: 'c1',
  },
];

beforeEach(() => {
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(() => jest.restoreAllMocks());

describe('recordRepository', () => {
  it('saves one record per session with an idempotent upsert (FR5.3)', async () => {
    const { client, from } = createFakeSupabase();
    const query = createFakeQuery({ data: null, error: null });
    from.mockReturnValue(query.builder);

    await createRecordRepository(client).save(USER, { clientId: 'c3', playedAt: '2026-11-03T12:00:00.000Z', durationMs: 300_000 });

    expect(from).toHaveBeenCalledWith('records');
    expect(query.calls).toEqual([
      {
        method: 'upsert',
        args: [
          {
            user_id: USER,
            client_id: 'c3',
            played_at: '2026-11-03T12:00:00.000Z',
            duration_ms: 300_000,
            // カメラを使わない遊びでも、cat_duration_ms・human_duration_ms は必ず 0 を送る（R-03）。
            // NULL のままになるのは v0.1 以前のアプリが送った行だけ（前版判定の前提）。
            cat_duration_ms: 0,
            human_duration_ms: 0,
            // 上限（FR2.3）に達して終わったのでなければ null
            capped_at_minutes: null,
            // ループバック2：elapsed_ms・camera_used も必ず送る。省略時は duration_ms と同じ値・false
            elapsed_ms: 300_000,
            camera_used: false,
          },
          { onConflict: 'user_id,client_id', ignoreDuplicates: true },
        ],
      },
    ]);
  });

  it('sends the start-to-end elapsed time and camera_used flag when given (FR4.1, FR9.1 ループバック2)', async () => {
    const { client, from } = createFakeSupabase();
    const query = createFakeQuery({ data: null, error: null });
    from.mockReturnValue(query.builder);

    await createRecordRepository(client).save(USER, {
      clientId: 'c6',
      playedAt: '2026-11-03T12:00:00.000Z',
      durationMs: 120_000,
      elapsedMs: 180_000,
      cameraUsed: true,
      catDurationMs: 100_000,
      humanDurationMs: 20_000,
    });

    expect(query.calls[0].args[0]).toMatchObject({ elapsed_ms: 180_000, camera_used: true });
  });

  it('sends the cap value when the session ended at the configured duration limit (FR2.3)', async () => {
    const { client, from } = createFakeSupabase();
    const query = createFakeQuery({ data: null, error: null });
    from.mockReturnValue(query.builder);

    await createRecordRepository(client).save(USER, {
      clientId: 'c5',
      playedAt: '2026-11-03T12:00:00.000Z',
      durationMs: 300_000,
      cappedAtMinutes: 5,
    });

    expect(query.calls[0].args[0]).toMatchObject({ capped_at_minutes: 5 });
  });

  it('lists only this user’s records, newest first (FR6.1)', async () => {
    const { client, from } = createFakeSupabase();
    const query = createFakeQuery({ data: rows, error: null });
    from.mockReturnValue(query.builder);

    const records = await createRecordRepository(client).list(USER);

    expect(records.map((r) => r.id)).toEqual(['r2', 'r1']);
    expect(records[0]).toEqual({
      id: 'r2',
      playedAt: rows[0].played_at,
      durationMs: 750_000,
      elapsedMs: 760_000,
      cameraUsed: true,
      catDurationMs: 700_000,
      humanDurationMs: 50_000,
      isLegacyRecord: false,
      tapCount: 0,
      hitCounts: {},
      cappedAtMinutes: null,
      memo: 'ミケとトラ',
      clientId: 'c2',
    });
    expect(query.calls).toContainEqual({ method: 'eq', args: ['user_id', USER] });
    expect(query.calls).toContainEqual({ method: 'order', args: ['played_at', { ascending: false }] });
  });

  it('sends the cat/human duration columns when the session used the camera (FR4.1)', async () => {
    const { client, from } = createFakeSupabase();
    const query = createFakeQuery({ data: null, error: null });
    from.mockReturnValue(query.builder);

    await createRecordRepository(client).save(USER, {
      clientId: 'c4',
      playedAt: '2026-11-03T12:00:00.000Z',
      durationMs: 300_000,
      catDurationMs: 250_000,
      humanDurationMs: 50_000,
    });

    expect(query.calls[0].method).toBe('upsert');
    expect(query.calls[0].args[0]).toMatchObject({ cat_duration_ms: 250_000, human_duration_ms: 50_000 });
  });

  it('marks a row with null cat/human duration columns as a legacy (pre-v0.2) record (FR9.1)', async () => {
    const { client, from } = createFakeSupabase();
    const query = createFakeQuery({ data: rows, error: null });
    from.mockReturnValue(query.builder);

    const records = await createRecordRepository(client).list(USER);
    const legacy = records.find((r) => r.id === 'r1');

    expect(legacy).toMatchObject({ isLegacyRecord: true, catDurationMs: 0, humanDurationMs: 0 });
  });

  // R-03：前の版の判定を、実際の PostgreSQL が返す3パターンで確かめる。
  describe('isLegacyRecord across the three real-world row shapes (R-03)', () => {
    const baseRow = {
      user_id: USER,
      played_at: '2026-11-05T09:00:00.000Z',
      tap_count: null,
      hit_counts: null,
      memo: null,
    };

    it('(1) a pre-migration row (existing row, columns NULL after the migration) is legacy', async () => {
      const { client, from } = createFakeSupabase();
      const row = { ...baseRow, id: 'pre-migration', duration_ms: 400_000, cat_duration_ms: null, human_duration_ms: null, client_id: 'c-pre' };
      from.mockReturnValue(createFakeQuery({ data: [row], error: null }).builder);

      const [record] = await createRecordRepository(client).list(USER);

      expect(record).toMatchObject({ isLegacyRecord: true, catDurationMs: 0, humanDurationMs: 0 });
    });

    it('(2) a row sent by the old v0.1 app after the migration (columns not sent, so NULL) is legacy', async () => {
      const { client, from } = createFakeSupabase();
      const row = { ...baseRow, id: 'post-migration-v01', duration_ms: 120_000, cat_duration_ms: null, human_duration_ms: null, client_id: 'c-v01' };
      from.mockReturnValue(createFakeQuery({ data: [row], error: null }).builder);

      const [record] = await createRecordRepository(client).list(USER);

      expect(record).toMatchObject({ isLegacyRecord: true, catDurationMs: 0, humanDurationMs: 0 });
    });

    it('(3) a v0.2 row whose camera permission was denied (columns sent as 0) is not legacy (counts toward the average)', async () => {
      const { client, from } = createFakeSupabase();
      // カメラを断られた v0.2 の行：cat/human は 0、elapsed_ms は実時間、camera_used は false（ループバック2）
      const row = {
        ...baseRow,
        id: 'v02-camera-denied',
        duration_ms: 90_000,
        cat_duration_ms: 0,
        human_duration_ms: 0,
        elapsed_ms: 90_000,
        camera_used: false,
        client_id: 'c-v02-denied',
      };
      from.mockReturnValue(createFakeQuery({ data: [row], error: null }).builder);

      const [record] = await createRecordRepository(client).list(USER);

      // 前の版ではない。カメラあり/なしは camera_used（false）で判定する（cat/human が 0 でも取り違えない）
      expect(record).toMatchObject({ isLegacyRecord: false, catDurationMs: 0, humanDurationMs: 0, cameraUsed: false, elapsedMs: 90_000 });
    });
  });

  it('updates the memo and returns the stored value (FR6.2)', async () => {
    const { client, from } = createFakeSupabase();
    const query = createFakeQuery({ data: { ...rows[1], memo: 'シロ' }, error: null });
    from.mockReturnValue(query.builder);

    const updated = await createRecordRepository(client).updateMemo(USER, 'r1', '  シロ  ');

    expect(updated.memo).toBe('シロ');
    expect(query.calls[0]).toEqual({ method: 'update', args: [{ memo: 'シロ' }] });
    expect(query.calls).toContainEqual({ method: 'eq', args: ['id', 'r1'] });
    expect(query.calls).toContainEqual({ method: 'eq', args: ['user_id', USER] });
  });

  it('turns a connection failure into a network RecordError', async () => {
    const { client, from } = createFakeSupabase();
    from.mockReturnValue(createFakeQuery({ data: null, error: { message: 'TypeError: Network request failed' } }).builder);
    await expect(createRecordRepository(client).list(USER)).rejects.toMatchObject({ name: 'RecordError', kind: 'network' });
  });

  it('turns other failures into a server RecordError and rejects bad durations', async () => {
    const { client, from } = createFakeSupabase();
    from.mockReturnValue(createFakeQuery({ data: null, error: { message: 'permission denied', code: '42501' } }).builder);
    const repo = createRecordRepository(client);
    await expect(repo.save(USER, { clientId: 'c', playedAt: rows[0].played_at, durationMs: 1 })).rejects.toBeInstanceOf(RecordError);
    await expect(repo.save(USER, { clientId: 'c', playedAt: rows[0].played_at, durationMs: -5 })).rejects.toThrow(RangeError);
  });
});
