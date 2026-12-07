/**
 * U6 確かめられない「消している」メモ（`unverifiedNote`）の決め（LC1 の一部。SD8・NFR5.19・NFR5.14）。純粋な部品：通信・保存・時計・ログに触れず、ほかの部品を呼ばない。
 * 保存の形は `types.ts` の `UnverifiedNote`（状態 `nekoui.account.v1` の中に、`operationNote` とは別に 1 つ）。置き場・書き込みは AccountService の `commit` の列。
 *
 * **決める道は 3 つだけ**（SD8。ほかの道・回数・日数では消えない）：
 * - (a) `fromUserId` のアカウントについての、決まった「ない」の返事（`gone`）を受けた → BR7.5 の後片付けを続け、メモを消す
 * - (b) `fromUserId` の、使えるセッションを、もう一度得た（飼い主が、S0 の「前に使っていたアカウントで入る」で、同じアカウントに入った）→ アカウントはあるとみて、メモを消し、置いていた記録を送る
 * - (c) `accountKind` が anonymous で、`startedAt` から 2 年（`policy.ts` の 1 か所の定数）を過ぎた → 置いていた記録（`fromUserId` の分だけ）を捨て、メモを消す（`expired_hold`）
 *
 * **新しいアカウント（A2）の返事では決めない**（R-09 の (a)・(b)）：返事が「どのアカウントについてか」（`subjectUserId`）が `fromUserId` と同じときだけ、(a)・(b) になる。
 * `check_linked` の `not_linked` は、決まった「ない」に入れない（種類が同じでも、別の ID でサインインしたかもしれないため。端末は ID を保存しない。NFR3.3）。
 */
import { INACTIVE_PERIOD_MS } from './policy';
import type { OperationNote, UnverifiedNote } from './types';

/** 返事・セッションの持ち主が、メモのアカウントか（メモを決めてよいのは、これが true のときだけ） */
export function isSubject(note: UnverifiedNote, subjectUserId: string | undefined): boolean {
  return subjectUserId !== undefined && subjectUserId === note.fromUserId;
}

/** (c) 置いていた記録を手放す期間（2 年）が過ぎたか。つないでいたアカウント（linked）は、期間では決めない（サーバーに残っている。NFR5.14） */
export function holdExpired(note: UnverifiedNote, nowMs: number): boolean {
  return note.accountKind === 'anonymous' && nowMs - note.startedAt >= INACTIVE_PERIOD_MS;
}

/**
 * (a) 決まった「ない」を受けたとき、BR7.5 の後片付けを、SD7 の「消せた」の印から続けるための `operationNote`。
 * `unverifiedNote` は、後片付けの手順 6 で（`operationNote` と一緒に）消す
 */
export function asConfirmedDeleteNote(note: UnverifiedNote, launchId: string): OperationNote {
  return { kind: 'delete', state: 'unsettled', startedAt: note.startedAt, fromUserId: note.fromUserId, launchId, serverConfirmed: true };
}
