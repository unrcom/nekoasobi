/**
 * 遊んだ回数と、「0.3.1 でカメラを使っていた人」の印（U1「設定の土台」。BR5.1・BR5.2・BR4.5）。
 * 純粋：保存・ログ・時計・乱数・通信に触れず、投げない。端末に 1 つ（アカウントの操作は触れない。BR5.5）。
 *
 * 入り口（U4 が使う物）：
 *   defaultCameraInvitation        初めの値（回数 0・印 unmarked ＝まだ決めていない）
 *   readInvitation                 保存の「invitation」を読む（読み手が使う）
 *   toStoredInvitation             保存の形（playCount・legacyMark）にする
 * 回数を 1 足す・印を付ける操作は、rules.ts の check / apply（addPlayCount・setLegacyMark。BR5.3・BR5.4）。
 * 足す時・付ける時・見分け方は、U4 が決める（U1 は決めない）。
 */
import { LEGACY_MARKS, PLAY_COUNT_MAX } from './constants';
import { isFiniteNumber, snapToStep } from './snap';
import type { CameraInvitationState, LegacyMark } from './types';

export function defaultCameraInvitation(): CameraInvitationState {
  return { playCount: 0, legacyCameraUserMark: 'unmarked' };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function has(obj: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, key);
}

function isLegacyMark(value: unknown): value is LegacyMark {
  return typeof value === 'string' && (LEGACY_MARKS as readonly string[]).includes(value);
}

/**
 * 保存の「invitation」（項目の中身。ない物は undefined）を読む（BR5.1・BR5.2・BR4.5）。
 *   項目がない（undefined）→ 初めの値。直したに数えない
 *   まとまりでない → 初めの値にして、直した所（invitation）に数える
 *   回数 → 0〜99,999 の整数に合わせる（数でないときは 0）。合わせたら invitation.playCount に数える
 *   印 → 知らない値は unmarked にして invitation.legacyMark に数える
 *   まとまりの中に、回数・印の片方がないとき → その 1 つだけ初めの値。直したに数えない（新しい項目がないこと。BR4.5）
 */
export function readInvitation(raw: unknown, repaired: string[]): CameraInvitationState {
  const d = defaultCameraInvitation();
  if (raw === undefined) return d;
  if (!isRecord(raw)) {
    repaired.push('invitation');
    return d;
  }
  let playCount = d.playCount;
  if (has(raw, 'playCount')) {
    const value = raw.playCount;
    if (isFiniteNumber(value)) {
      playCount = snapToStep(value, 0, PLAY_COUNT_MAX, 1);
      if (playCount !== value) repaired.push('invitation.playCount');
    } else {
      repaired.push('invitation.playCount');
    }
  }
  let legacyCameraUserMark = d.legacyCameraUserMark;
  if (has(raw, 'legacyMark')) {
    const value = raw.legacyMark;
    if (isLegacyMark(value)) legacyCameraUserMark = value;
    else repaired.push('invitation.legacyMark');
  }
  return { playCount, legacyCameraUserMark };
}

/** 保存の形（`entities.md` の置き場と名前：playCount・legacyMark） */
export function toStoredInvitation(state: CameraInvitationState): Record<string, unknown> {
  return { playCount: state.playCount, legacyMark: state.legacyCameraUserMark };
}
