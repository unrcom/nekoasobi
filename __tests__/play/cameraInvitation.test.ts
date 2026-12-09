/**
 * U4 カメラの案内の決め（`src/play/cameraInvitation.ts`。純粋）。名前の頭の `V4U4-BR<番号>:` は、どの決まりの試験かを示す。
 * 案内を出す式の 4 行・回数 9・10・11 の境目・印の決め（5 つの phase・読み込み中・読めなかった・許可の 4 つの値と読めない）・回数を足すか。
 */
import {
  decideInvitation,
  decideLegacyMark,
  INVITE_COUNTDOWN_SECONDS,
  INVITE_FROM_PLAY_COUNT,
  NO_INVITE_COUNTDOWN_SECONDS,
  shouldCountPlay,
  type InvitationInput,
} from '../../src/play/cameraInvitation';
import { PLAY_COUNT_MAX } from '../../src/settings';

type Mark = 'unmarked' | 'legacy' | 'new';

function input(cameraOn: boolean, mark: Mark, playCount: number): InvitationInput {
  return {
    playPreferences: { playCapMinutes: 5, absentEndSeconds: 30, boredSeconds: 10, soundOn: true, background: 'dark', cameraOn },
    cameraInvitation: { playCount, legacyCameraUserMark: mark },
  };
}

describe('V4U4-BR1.1: 案内を出す式（設定・印・回数の 4 行）', () => {
  it('V4U4-BR1.4: 設定のカメラが ON なら、印・回数にかかわらず出さない（使う）', () => {
    for (const mark of ['unmarked', 'legacy', 'new'] as const) {
      for (const count of [0, 9, 10, 99999]) {
        expect(decideInvitation(input(true, mark, count))).toEqual({ invite: false, useCamera: true, countdownSeconds: NO_INVITE_COUNTDOWN_SECONDS });
      }
    }
  });

  it('V4U4-BR1.1: OFF・印「そう」は、回数にかかわらず出す（使わない・10 秒）', () => {
    for (const count of [0, 1, 9, 10, 99999]) {
      expect(decideInvitation(input(false, 'legacy', count))).toEqual({ invite: true, useCamera: false, countdownSeconds: INVITE_COUNTDOWN_SECONDS });
    }
  });

  it('V4U4-BR1.1: OFF・印「そうでない」「まだ決めていない」は、回数が 10 以上のとき出す', () => {
    for (const mark of ['new', 'unmarked'] as const) {
      expect(decideInvitation(input(false, mark, 10))).toEqual({ invite: true, useCamera: false, countdownSeconds: INVITE_COUNTDOWN_SECONDS });
      expect(decideInvitation(input(false, mark, 99999)).invite).toBe(true);
    }
  });

  it('V4U4-BR1.2: OFF・印「そうでない」「まだ決めていない」は、回数が 9 以下なら出さない（使わない・5 秒）', () => {
    for (const mark of ['new', 'unmarked'] as const) {
      for (const count of [0, 1, 9]) {
        expect(decideInvitation(input(false, mark, count))).toEqual({ invite: false, useCamera: false, countdownSeconds: NO_INVITE_COUNTDOWN_SECONDS });
      }
    }
  });

  it('V4U4-BR1.1: 境目：9 回遊んだ人の 10 回目（回数 9）は出さず、10 回遊んだ人の 11 回目（回数 10）で出る', () => {
    expect(INVITE_FROM_PLAY_COUNT).toBe(10);
    expect(decideInvitation(input(false, 'new', 9)).invite).toBe(false);
    expect(decideInvitation(input(false, 'new', 10)).invite).toBe(true);
    expect(decideInvitation(input(false, 'new', 11)).invite).toBe(true);
  });

  it('V4U4-BR1.3: 断ったことを覚えない：同じ設定からは、何度呼んでも同じ答え（保存も変えない）', () => {
    const settings = input(false, 'new', 12);
    const before = JSON.stringify(settings);
    const first = decideInvitation(settings);
    for (let i = 0; i < 5; i += 1) expect(decideInvitation(settings)).toEqual(first);
    expect(JSON.stringify(settings)).toBe(before);
  });

  it('V4U4-BR2.1: 「この遊びでカメラを使うか」の答えは、設定のカメラと同じ（設定が勝つ）', () => {
    for (const mark of ['unmarked', 'legacy', 'new'] as const) {
      for (const count of [0, 10]) {
        expect(decideInvitation(input(true, mark, count)).useCamera).toBe(true);
        expect(decideInvitation(input(false, mark, count)).useCamera).toBe(false);
      }
    }
  });

  it('V4U4-BR5.5: 秒数は 10 と 5（名前のある定数）', () => {
    expect(INVITE_COUNTDOWN_SECONDS).toBe(10);
    expect(NO_INVITE_COUNTDOWN_SECONDS).toBe(5);
  });

  it('V4U4-BR1.1: 壊れた入力（項目がない・数でない回数）でも投げず、いちばん安全な答え（使わない・回数 0）に倒す', () => {
    expect(decideInvitation({} as unknown as InvitationInput)).toEqual({ invite: false, useCamera: false, countdownSeconds: NO_INVITE_COUNTDOWN_SECONDS });
    const nan = input(false, 'new', Number.NaN);
    expect(decideInvitation(nan).invite).toBe(false);
  });
});

describe('V4U4-BR4.2: 印の決め（decideLegacyMark）', () => {
  const ok = (phase: unknown, permission: unknown) => decideLegacyMark({ readStatus: 'ok', phase, permission });

  it('V4U4-BR4.2: アカウントがない（not_started）は、許可の状態にかかわらず「そうでない」', () => {
    for (const permission of ['authorized', 'denied', 'restricted', 'not-determined', 'unreadable']) {
      expect(ok('not_started', permission)).toBe('markNew');
    }
  });

  it('V4U4-BR4.2: すでにアカウントがある 4 つの phase：許可ずみだけ「そう」（印と ON）', () => {
    for (const phase of ['pending', 'anonymous', 'linked', 'gone']) {
      expect(ok(phase, 'authorized')).toBe('markLegacy');
    }
  });

  it('V4U4-BR4.2: すでにアカウントがあり、許可を断った・制限・まだ聞いていないは「そうでない」（新しく入れた人と同じ扱い）', () => {
    for (const phase of ['pending', 'anonymous', 'linked', 'gone']) {
      for (const permission of ['denied', 'restricted', 'not-determined']) {
        expect(ok(phase, permission)).toBe('markNew');
      }
    }
  });

  it('V4U4-BR4.2: 許可の状態を読めなかった・知らない値のときは見送る（「まだ聞いていない」と混ぜない）', () => {
    for (const phase of ['pending', 'anonymous', 'linked', 'gone']) {
      for (const permission of ['unreadable', 'weird', undefined, null, 3]) {
        expect(ok(phase, permission)).toBe('leave');
      }
    }
  });

  it('V4U4-BR4.1: アカウントの状態が確かに読めていないとき（読めなかった・読み込み中・知らない値）は決めない', () => {
    for (const readStatus of ['unreadable', undefined, null, 'loading', 'weird']) {
      for (const phase of ['not_started', 'anonymous', 'gone', 'unknown']) {
        expect(decideLegacyMark({ readStatus, phase, permission: 'authorized' })).toBe('leave');
      }
    }
  });

  it('V4U4-BR4.1: 起動の初めの値（読めなかった・知らない）と、知らない phase は見送る（アカウントがないと読み違えない）', () => {
    expect(decideLegacyMark({ readStatus: 'unreadable', phase: 'unknown', permission: 'unreadable' })).toBe('leave');
    expect(ok('unknown', 'authorized')).toBe('leave');
    expect(ok('weird', 'authorized')).toBe('leave');
    expect(ok(undefined, 'authorized')).toBe('leave');
  });

  it('V4U4-BR4.2: 同じ入力からは、いつも同じ答え。壊れた入力でも投げない', () => {
    expect(ok('anonymous', 'authorized')).toBe(ok('anonymous', 'authorized'));
    expect(decideLegacyMark(undefined as never)).toBe('leave');
  });
});

describe('V4U4-BR3.3: 回数を足すか（shouldCountPlay）', () => {
  it('V4U4-BR3.1: 印が「そうでない」「まだ決めていない」で、上限より小さいときは足す', () => {
    expect(shouldCountPlay(input(false, 'new', 0))).toBe(true);
    expect(shouldCountPlay(input(false, 'unmarked', 9))).toBe(true);
    expect(shouldCountPlay(input(true, 'new', 5))).toBe(true);
  });

  it('V4U4-BR3.3: 印が「そう」の端末では、足さない（回数・設定のカメラにかかわらず）', () => {
    expect(shouldCountPlay(input(false, 'legacy', 0))).toBe(false);
    expect(shouldCountPlay(input(true, 'legacy', 0))).toBe(false);
  });

  it('V4U4-BR3.1: 上限（99,999）では足さない。上限の 1 つ前は足す', () => {
    expect(PLAY_COUNT_MAX).toBe(99999);
    expect(shouldCountPlay(input(false, 'new', PLAY_COUNT_MAX - 1))).toBe(true);
    expect(shouldCountPlay(input(false, 'new', PLAY_COUNT_MAX))).toBe(false);
  });
});
