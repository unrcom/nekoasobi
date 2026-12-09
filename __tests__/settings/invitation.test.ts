import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';
import { LEGACY_MARKS, PLAY_COUNT_MAX } from '../../src/settings/constants';
import { defaultCameraInvitation, readInvitation, toStoredInvitation } from '../../src/settings/invitation';

const read = (raw: unknown) => {
  const repaired: string[] = [];
  const state = readInvitation(raw, repaired);
  return { state, repaired };
};

describe('V4 回数と印の初めの値・保存の形（invitation.ts。BR5.1・BR5.2）', () => {
  it('V4-BR5.1: 初めの回数は 0。決まりの範囲（0〜99,999 の整数）に入っている', () => {
    const d = defaultCameraInvitation();
    expect(d.playCount).toBe(0);
    expect(Number.isInteger(d.playCount)).toBe(true);
    expect(PLAY_COUNT_MAX).toBe(99999);
  });

  it('V4-BR5.2: 初めの印は「まだ決めていない」（unmarked）。印の値は 3 つだけ', () => {
    expect(defaultCameraInvitation().legacyCameraUserMark).toBe('unmarked');
    expect([...LEGACY_MARKS]).toEqual(['unmarked', 'legacy', 'new']);
  });

  it('V4-BR5.1: 呼ぶたびに新しい値を返す（前の結果を書きかえても、次は変わらない）', () => {
    const a = defaultCameraInvitation();
    a.playCount = 7;
    a.legacyCameraUserMark = 'new';
    expect(defaultCameraInvitation()).toEqual({ playCount: 0, legacyCameraUserMark: 'unmarked' });
  });

  it('V4-BR5.2: 保存の形は playCount・legacyMark の 2 つだけ（置き場と名前は entities.md のとおり）', () => {
    const stored = toStoredInvitation({ playCount: 12, legacyCameraUserMark: 'legacy' });
    expect(stored).toEqual({ playCount: 12, legacyMark: 'legacy' });
    expect(Object.keys(stored).sort()).toEqual(['legacyMark', 'playCount']);
  });
});

describe('V4 回数と印の読み（readInvitation。BR5.1・BR5.2・BR4.5）', () => {
  it('V4-BR5.1: 範囲の中の回数は、そのまま読む（0・1・500・上限の 99,999）。直した所はない', () => {
    for (const playCount of [0, 1, 500, 99999]) {
      const { state, repaired } = read({ playCount, legacyMark: 'unmarked' });
      expect(state.playCount).toBe(playCount);
      expect(repaired).toEqual([]);
    }
  });

  it('V4-BR5.1: 範囲の外・整数でない回数は、範囲に合わせる（-5 は 0・100,000 は 99,999・3.4 は 3）。直した所：invitation.playCount', () => {
    const cases: [number, number][] = [[-5, 0], [100000, 99999], [3.4, 3], [1e12, 99999]];
    for (const [raw, expected] of cases) {
      const { state, repaired } = read({ playCount: raw, legacyMark: 'unmarked' });
      expect(state.playCount).toBe(expected);
      expect(repaired).toEqual(['invitation.playCount']);
    }
  });

  it('V4-BR5.1: 数でない回数（文字・null・真偽・まとまり・無限）は 0 にして、直したに数える', () => {
    for (const playCount of ['9', null, true, {}, [], Number.POSITIVE_INFINITY, Number.NaN]) {
      const { state, repaired } = read({ playCount, legacyMark: 'new' });
      expect(state.playCount).toBe(0);
      expect(state.legacyCameraUserMark).toBe('new'); // 回数がおかしくても、印は読める
      expect(repaired).toEqual(['invitation.playCount']);
    }
  });

  it('V4-BR5.2: 3 つの印（unmarked・legacy・new）は、そのまま読める。直した所はない', () => {
    for (const mark of LEGACY_MARKS) {
      const { state, repaired } = read({ playCount: 3, legacyMark: mark });
      expect(state).toEqual({ playCount: 3, legacyCameraUserMark: mark });
      expect(repaired).toEqual([]);
    }
  });

  it('V4-BR5.2: 知らない印（別の文字・大文字・数・真偽・null）は unmarked にして、直したに数える（invitation.legacyMark）', () => {
    for (const legacyMark of ['maybe', 'Legacy', '', 1, true, null, {}]) {
      const { state, repaired } = read({ playCount: 4, legacyMark });
      expect(state).toEqual({ playCount: 4, legacyCameraUserMark: 'unmarked' });
      expect(repaired).toEqual(['invitation.legacyMark']);
    }
  });

  it('V4-BR5.2: 印の名前が Object の持ち物（__proto__・toString）の文字でも、知らない値として unmarked にする', () => {
    for (const legacyMark of ['__proto__', 'toString', 'constructor']) {
      expect(read({ playCount: 0, legacyMark }).state.legacyCameraUserMark).toBe('unmarked');
    }
    const fromJson = read(JSON.parse('{"__proto__":{"playCount":9},"playCount":2,"legacyMark":"legacy"}'));
    expect(fromJson.state).toEqual({ playCount: 2, legacyCameraUserMark: 'legacy' });
  });

  it('V4-BR4.5: 項目がない（0.3.1 までの保存）は、初めの値。直したに数えない', () => {
    expect(read(undefined)).toEqual({ state: { playCount: 0, legacyCameraUserMark: 'unmarked' }, repaired: [] });
  });

  it('V4-BR4.5: 項目はあるが、まとまりでない（文字・数・並び・null）なら、初めの値にして、直したに数える（invitation）', () => {
    for (const raw of ['x', 5, [], [1, 2], null, true]) {
      expect(read(raw)).toEqual({ state: { playCount: 0, legacyCameraUserMark: 'unmarked' }, repaired: ['invitation'] });
    }
  });

  it('V4-BR4.5: まとまりの中に、回数か印の片方がないときは、その 1 つだけ初めの値。直したに数えない（新しい項目がないこと）', () => {
    expect(read({ playCount: 8 })).toEqual({ state: { playCount: 8, legacyCameraUserMark: 'unmarked' }, repaired: [] });
    expect(read({ legacyMark: 'legacy' })).toEqual({ state: { playCount: 0, legacyCameraUserMark: 'legacy' }, repaired: [] });
    expect(read({})).toEqual({ state: { playCount: 0, legacyCameraUserMark: 'unmarked' }, repaired: [] });
  });

  it('V4-BR4.5: あるのにおかしい項目は、片方がなくても、あるほうだけ直したに数える', () => {
    expect(read({ playCount: 'x' }).repaired).toEqual(['invitation.playCount']);
    expect(read({ legacyMark: 7 }).repaired).toEqual(['invitation.legacyMark']);
  });

  it('V4-BR4.5: 知らない項目は捨てる（読んだ結果に、回数と印の 2 つ以外の項目が出ない）', () => {
    const { state, repaired } = read({ playCount: 2, legacyMark: 'new', userId: 'u1', video: 'x', extra: 1 });
    expect(Object.keys(state).sort()).toEqual(['legacyCameraUserMark', 'playCount']);
    expect(repaired).toEqual([]);
  });
});

describe('V4 回数と印は、端末の持ち物（invitation.ts。BR5.5・NFR5・NFR6）', () => {
  const SRC = join(__dirname, '..', '..', 'src', 'settings');

  it('V4-BR5.5: 回数と印の持つ物に、アカウントの項目（userId・email・account）がない', () => {
    const state = defaultCameraInvitation();
    expect(Object.keys(state).sort()).toEqual(['legacyCameraUserMark', 'playCount']);
    expect(JSON.stringify(toStoredInvitation(state))).not.toMatch(/user|email|account|auth|session/i);
  });

  it('V4-BR5.5: アカウントの部品（auth・account・supabase・通信）を、順番・回数と印の部品が import しない', () => {
    for (const file of ['invitation.ts', 'order.ts']) {
      const text = readFileSync(join(SRC, file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
      const specs = [...text.matchAll(/from\s+'([^']+)'/g)].map((m) => m[1]);
      expect(specs.length).toBeGreaterThan(0);
      for (const spec of specs) expect({ file, spec, hit: /auth|account|supabase|netinfo|fetch/i.test(spec) }).toMatchObject({ hit: false });
    }
    expect(readdirSync(SRC)).toEqual(expect.arrayContaining(['invitation.ts', 'order.ts']));
  });

  it('V4-BR5.5: 通信の窓口も、アカウントの状態も渡さずに、読みも初めの値も動く（端末の中だけ）', () => {
    expect(() => defaultCameraInvitation()).not.toThrow();
    expect(() => readInvitation({ playCount: 5, legacyMark: 'new' }, [])).not.toThrow();
    expect(readInvitation({ playCount: 5, legacyMark: 'new' }, [])).toEqual({ playCount: 5, legacyCameraUserMark: 'new' });
  });
});
