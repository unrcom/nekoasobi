/**
 * UT-10 の表の部分：操作の結果の文を決める表（SD5。機能の仕様の 5.2 ＋ M42）。
 * 操作ごと・まちがいの種類ごとに、出す文・色・読み上げ・次の振る舞いを見る。時計に触れない（2 時間進めても頼みが増えない部分は、Step 15 の画面側のテスト）。
 */
import { readOperation, type OperationRead } from '../../src/shell/boundary';
import { MESSAGES, messageFor, type MessageDecision } from '../../src/shell/operationMessages';

const failed = (kind: OperationRead['kind'], errorKind: NonNullable<OperationRead['errorKind']>): OperationRead => ({
  kind,
  status: 'failed',
  errorKind,
  notice: 'none',
});
const ok = (kind: OperationRead['kind'], notice: OperationRead['notice'] = 'none'): OperationRead => ({ kind, status: 'succeeded', notice });

const err = (message: keyof typeof MESSAGES): MessageDecision => ({ message, tone: 'error', effect: 'stay' });

describe('UT-10: 結果の表（SD5）', () => {
  it('start：できたら S2 へ。rate_limited は M2、network は M8、そのほかは M8', () => {
    expect(messageFor(ok('start'))).toEqual({ tone: 'none', effect: 'to_home' });
    expect(messageFor(failed('start', 'rate_limited'))).toEqual(err('M2'));
    expect(messageFor(failed('start', 'network'))).toEqual(err('M8'));
    for (const e of ['server_error', 'invalid_request', 'not_authenticated'] as const) expect(messageFor(failed('start', e))).toEqual(err('M8'));
  });

  it('restore_welcome：できたら S2 へ。network は M8、not_linked は M5、rate_limited は M42、そのほかは M9', () => {
    expect(messageFor(ok('restore_welcome'))).toEqual({ tone: 'none', effect: 'to_home' });
    expect(messageFor(failed('restore_welcome', 'network'))).toEqual(err('M8'));
    expect(messageFor(failed('restore_welcome', 'not_linked'))).toEqual(err('M5'));
    expect(messageFor(failed('restore_welcome', 'rate_limited'))).toEqual(err('M42'));
    expect(messageFor(failed('restore_welcome', 'server_error'))).toEqual(err('M9'));
  });

  // 0.3.1（B-02）：email_exists は、サインインする 3 つの操作で M63。「はじめる」と「消す」には出ない
  it('email_exists：restore_welcome・link・restore_merge は M63。start・delete は、今までのそのほかの文', () => {
    for (const kind of ['restore_welcome', 'link', 'restore_merge'] as const) expect(messageFor(failed(kind, 'email_exists'))).toEqual(err('M63'));
    expect(messageFor(failed('start', 'email_exists'))).toEqual(err('M8'));
    expect(messageFor(failed('delete', 'email_exists'))).toEqual(err('M25'));
  });

  it('M42 は M2・M8・M9 とは別の文。「はじめる」のとき rate_limited の M2 とも違う', () => {
    const texts = [MESSAGES.M2, MESSAGES.M8, MESSAGES.M9, MESSAGES.M42];
    expect(new Set(texts).size).toBe(4);
    // 0.3.1（OQ6）：「前の記録を戻せません」をやめた言い方
    expect(MESSAGES.M42).toBe('いまはサインインできません。1 時間ほどたってから、もう一度お試しください');
  });

  // 0.3.1（OQ6・B-02）：M7 をやめた（S9 は `link` を通らない）ので、already_linked は「そのほか」の M10。email_exists は M63
  it('link：できたらつないだ図に。network は M8、email_exists は M63、already_linked・そのほかは M10', () => {
    expect(messageFor(ok('link'))).toEqual({ tone: 'none', effect: 'show_linked' });
    expect(messageFor(failed('link', 'network'))).toEqual(err('M8'));
    expect(messageFor(failed('link', 'email_exists'))).toEqual(err('M63'));
    expect(messageFor(failed('link', 'already_linked'))).toEqual(err('M10'));
    expect(messageFor(failed('link', 'server_error'))).toEqual(err('M10'));
  });

  it('restore_merge：restored は M29、linked_no_records は M6（どちらもつないだ図に）。network は M8、incomplete は M9、そのほかは M9', () => {
    expect(messageFor(ok('restore_merge', 'restored'))).toEqual({ message: 'M29', tone: 'info', effect: 'show_linked' });
    expect(messageFor(ok('restore_merge', 'linked_no_records'))).toEqual({ message: 'M6', tone: 'info', effect: 'show_linked' });
    expect(messageFor(ok('restore_merge'))).toEqual({ tone: 'none', effect: 'show_linked' });
    expect(messageFor(failed('restore_merge', 'network'))).toEqual(err('M8'));
    expect(messageFor(failed('restore_merge', 'incomplete'))).toEqual(err('M9'));
    expect(messageFor(failed('restore_merge', 'server_error'))).toEqual(err('M9'));
  });

  it('delete：できたら S0 へ（設定を初めの値に）。network は M8、apple_reauth_required は M37（案内。まちがいの色にしない）、incomplete は M38、apple_revoke_failed・そのほかは M25', () => {
    expect(messageFor(ok('delete'))).toEqual({ tone: 'none', effect: 'to_welcome_reset' });
    expect(messageFor(failed('delete', 'network'))).toEqual(err('M8'));
    expect(messageFor(failed('delete', 'apple_reauth_required'))).toEqual({ message: 'M37', tone: 'info', effect: 'stay' });
    expect(messageFor(failed('delete', 'incomplete'))).toEqual(err('M38'));
    expect(messageFor(failed('delete', 'apple_revoke_failed'))).toEqual(err('M25'));
    expect(messageFor(failed('delete', 'server_error'))).toEqual(err('M25'));
    expect(messageFor(failed('delete', 'not_authenticated'))).toEqual(err('M25'));
  });

  it('delete：Apple にサインインし直したあとの not_authenticated は M39', () => {
    expect(messageFor(failed('delete', 'not_authenticated'), { afterAppleReauth: true })).toEqual(err('M39'));
    // 「サインインし直したあと」でない操作では、変わらない
    expect(messageFor(failed('link', 'not_authenticated'), { afterAppleReauth: true })).toEqual(err('M10'));
  });

  // U5（0.4.0。BR4.3）：ログアウト・切り替えの行。文は `functional-spec.md` の「文」の案のとおり（番号は M65〜M69。M64 は S0 の 1 行・M70 はログアウトの待つ間）
  it('U5 logout：できたら文を出さず、道に任せる（route）。失敗は、まちがいの種類によらず M69。account_gone は文なし（route）', () => {
    expect(messageFor(ok('logout'))).toEqual({ tone: 'none', effect: 'route' });
    for (const e of ['network', 'server_error', 'invalid_request', 'not_authenticated', 'incomplete', 'busy'] as const) {
      expect(messageFor(failed('logout', e))).toMatchObject({ message: 'M69', tone: 'error', effect: 'stay' });
    }
    expect(messageFor(failed('logout', 'account_gone'))).toEqual({ tone: 'none', effect: 'route' });
    expect(messageFor(failed('logout', 'cancelled'))).toEqual({ tone: 'none', effect: 'keep' });
  });

  it('U5 switch：できたら M65・同じアカウント（same_account）は M66（どちらも S9 に残る。ふつうの色）。failed は、network が M8・rate_limited が M42・email_exists が M63・not_linked が M67・そのほかが M68', () => {
    expect(messageFor(ok('switch'))).toEqual({ message: 'M65', tone: 'info', effect: 'stay' });
    expect(messageFor(ok('switch', 'same_account'))).toEqual({ message: 'M66', tone: 'info', effect: 'stay' });
    expect(messageFor(failed('switch', 'network'))).toEqual(err('M8'));
    expect(messageFor(failed('switch', 'rate_limited'))).toEqual(err('M42'));
    expect(messageFor(failed('switch', 'email_exists'))).toEqual(err('M63'));
    expect(messageFor(failed('switch', 'not_linked'))).toEqual(err('M67'));
    for (const e of ['server_error', 'invalid_request', 'not_authenticated', 'incomplete'] as const) expect(messageFor(failed('switch', e))).toEqual(err('M68'));
    expect(messageFor(failed('switch', 'account_gone'))).toEqual({ tone: 'none', effect: 'route' });
    expect(messageFor(failed('switch', 'cancelled'))).toEqual({ tone: 'none', effect: 'keep' });
    expect(messageFor(failed('switch', 'busy'))).toEqual({ ...err('M68'), warn: 'busy' });
    expect(messageFor(failed('switch', 'unknown'))).toEqual({ ...err('M68'), warn: 'unknown_error' });
  });

  it('U5 文の案：M65〜M69 は、案のとおり。ほかの文と重ならない。Apple・Google の名前やアドレスを入れない', () => {
    expect(MESSAGES.M65).toBe('アカウントを切り替えました');
    expect(MESSAGES.M66).toBe('いま使っているアカウントです');
    expect(MESSAGES.M67).toBe('このアカウントは、まだ使われていません。切り替えられません');
    expect(MESSAGES.M68).toBe('切り替えられませんでした。もう一度お試しください');
    expect(MESSAGES.M69).toBe('ログアウトできませんでした。もう一度お試しください');
    expect(new Set(Object.values(MESSAGES)).size).toBe(Object.values(MESSAGES).length);
  });

  it('U5: boundary の readOperation を通した logout・switch・same_account の値で、同じ答えになる', () => {
    expect(messageFor(readOperation({ kind: 'logout', status: 'failed', error: { kind: 'server_error' } }).value)).toEqual(err('M69'));
    expect(messageFor(readOperation({ kind: 'switch', status: 'succeeded', notice: 'same_account' }).value)).toEqual({ message: 'M66', tone: 'info', effect: 'stay' });
  });

  it('account_gone は、どの操作でも文を出さない（route が決める。S0 のわけの 1 行は別）', () => {
    for (const kind of ['start', 'restore_welcome', 'link', 'restore_merge', 'delete'] as const) {
      expect(messageFor(failed(kind, 'account_gone'))).toEqual({ tone: 'none', effect: 'route' });
    }
  });

  it('cancelled は、どの操作でも、出している文を変えない', () => {
    for (const kind of ['start', 'restore_welcome', 'link', 'restore_merge', 'delete'] as const) {
      expect(messageFor(failed(kind, 'cancelled'))).toEqual({ tone: 'none', effect: 'keep' });
    }
  });

  it('止まったプロジェクトは network と同じ（U6 が network で返す）。S0 へは移さない（effect が stay）', () => {
    for (const kind of ['start', 'restore_welcome', 'link', 'restore_merge', 'delete'] as const) {
      const d = messageFor(failed(kind, 'network'));
      expect(d.message).toBe('M8');
      expect(d.effect).toBe('stay');
    }
  });

  it('知らない種類のまちがい・busy は、その操作の「そのほか」の文。警告の印を返す', () => {
    expect(messageFor(failed('start', 'unknown'))).toEqual({ ...err('M8'), warn: 'unknown_error' });
    expect(messageFor(failed('restore_welcome', 'unknown'))).toEqual({ ...err('M9'), warn: 'unknown_error' });
    expect(messageFor(failed('link', 'busy'))).toEqual({ ...err('M10'), warn: 'busy' });
    expect(messageFor(failed('restore_merge', 'busy'))).toEqual({ ...err('M9'), warn: 'busy' });
    expect(messageFor(failed('delete', 'busy'))).toEqual({ ...err('M25'), warn: 'busy' });
  });

  it('failed なのにまちがいがない・知らない種類の操作は、投げず、その操作の「そのほか」か、文なし。警告の印を返す', () => {
    expect(messageFor({ kind: 'start', status: 'failed', notice: 'none' })).toEqual({ ...err('M8'), warn: 'no_error' });
    expect(messageFor({ kind: 'unknown', status: 'failed', errorKind: 'network', notice: 'none' })).toEqual({
      tone: 'none',
      effect: 'stay',
      warn: 'unknown_operation',
    });
  });

  it('running・idle は、文を出さず、何も変えない', () => {
    expect(messageFor({ kind: 'start', status: 'running', notice: 'none' })).toEqual({ tone: 'none', effect: 'stay' });
    expect(messageFor({ kind: 'link', status: 'idle', notice: 'none' })).toEqual({ tone: 'none', effect: 'stay' });
  });

  it('boundary の readOperation を通した値で、同じ答えになる（知らない種類のまちがい → そのほかの文）', () => {
    const read = readOperation({ kind: 'link', status: 'failed', error: { kind: 'brand_new_error' } });
    expect(messageFor(read.value)).toEqual({ ...err('M10'), warn: 'unknown_error' });
  });

  it('時計を使わず、同じ入力には同じ答え（自動で頼み直す印がない）。入力を書きかえない', () => {
    const op = failed('start', 'rate_limited');
    const copy = JSON.stringify(op);
    expect(messageFor(op)).toEqual(messageFor(op));
    expect(JSON.stringify(op)).toBe(copy);
  });

  it('文の本文に、アドレス・ID・数字の上限が入っていない（M43 以外。M2・M42 の「1 時間」だけが数字）', () => {
    for (const text of Object.values(MESSAGES)) {
      expect(text).not.toMatch(/@|https?:|\d{3,}/);
    }
  });
});
