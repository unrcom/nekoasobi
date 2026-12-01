/**
 * U6 返事の読み替え（`src/account/replyMapper.ts`。LC4・SD9）：UT-13。純粋な関数なので、偽物は要らない。
 * Auth の細かい番号は、auth-js 2.118.0 の error-codes を読んだもの。本物のサーバーが返す番号は未確認（Build and Test）。
 */
import { mapAuth, mapOps, mapTable } from '../../src/account/replyMapper';
import type { OpsName, OpsReply } from '../../src/account/replyMapper';

const SECRET = 'SECRET-body-message-token-user@example.com';

const okJson = (data: unknown = {}): OpsReply => ({ type: 'json', status: 200, body: { ok: true, data } });
const errJson = (kind: string): OpsReply => ({ type: 'json', status: 200, body: { ok: false, error: { kind, message: SECRET } } });

describe('U6 UT-13 mapOps（U5 の操作の返事）', () => {
  it.each(['report_activity', 'check_linked', 'register_apple_credential', 'merge_into_linked', 'delete_account'] as OpsName[])(
    'U6-UT-13: %s：できた返事は ok で、中身を渡す',
    (op) => {
      expect(mapOps(op, okJson({ linked: true }))).toEqual({ type: 'ok', data: { linked: true } });
    },
  );

  it.each([
    ['already_linked', 'already_linked'],
    ['not_linked', 'not_linked'],
    ['apple_reauth_required', 'apple_reauth_required'],
    ['apple_revoke_failed', 'apple_revoke_failed'],
    ['incomplete', 'incomplete'],
    ['invalid_request', 'invalid_request'],
    ['not_authenticated', 'not_authenticated'],
    ['rate_limited', 'rate_limited'],
    ['server_error', 'server_error'],
  ])('U6-UT-13: ふつうの操作：%s は、同じ種類のまちがいになる', (sent, kind) => {
    expect(mapOps('merge_into_linked', errJson(sent))).toEqual({ type: 'kind', kind });
  });

  it('U6-UT-13: account_gone は、どの操作でも gone（決まった「アカウントがない」）', () => {
    for (const op of ['report_activity', 'register_apple_credential', 'merge_into_linked', 'delete_account'] as OpsName[]) {
      expect(mapOps(op, errJson('account_gone'))).toEqual({ type: 'gone' });
    }
  });

  it('U6-UT-13: 返事がない・本文が JSON でない（止まったプロジェクト）は、network（ふつう）／transient（消す頼み）', () => {
    expect(mapOps('check_linked', { type: 'no_reply' })).toEqual({ type: 'kind', kind: 'network' });
    expect(mapOps('check_linked', { type: 'opaque', status: 503 })).toEqual({ type: 'kind', kind: 'network' });
    expect(mapOps('delete_account', { type: 'no_reply' })).toEqual({ type: 'transient' });
    expect(mapOps('delete_account', { type: 'opaque', status: 502 })).toEqual({ type: 'transient' });
  });

  it('U6-UT-13: 消す頼み（NFR5.18）：server_error・rate_limited・知らない返事は transient。not_authenticated は ambiguous。incomplete と apple_* は同じ種類', () => {
    expect(mapOps('delete_account', errJson('server_error'))).toEqual({ type: 'transient' });
    expect(mapOps('delete_account', errJson('rate_limited'))).toEqual({ type: 'transient' });
    expect(mapOps('delete_account', errJson('something_new'))).toEqual({
      type: 'transient',
      warn: { source: 'ops', status: 200 },
    });
    expect(mapOps('delete_account', errJson('not_authenticated'))).toEqual({ type: 'ambiguous' });
    expect(mapOps('delete_account', errJson('incomplete'))).toEqual({ type: 'kind', kind: 'incomplete' });
    expect(mapOps('delete_account', errJson('apple_reauth_required'))).toEqual({ type: 'kind', kind: 'apple_reauth_required' });
  });

  it('U6-UT-13: 消す頼みの already_deleted は、ok の中身（後片付けに進む。gone にしない）', () => {
    expect(mapOps('delete_account', okJson({ apple_revoked: false, already_deleted: true }))).toEqual({
      type: 'ok',
      data: { apple_revoked: false, already_deleted: true },
    });
  });

  it('U6-UT-13: check_linked の rate_limited は、rate_limited のまま（呼び手が Auth に進まない）。Auth にはサインインさせない種類', () => {
    expect(mapOps('check_linked', errJson('rate_limited'))).toEqual({ type: 'kind', kind: 'rate_limited' });
  });

  it('U6-UT-13: 知らない返事（形が読めない・知らない種類）は server_error。警告に、出どころと番号だけを付ける', () => {
    expect(mapOps('report_activity', { type: 'json', status: 200, body: { weird: SECRET } })).toEqual({
      type: 'kind',
      kind: 'server_error',
      warn: { source: 'ops', status: 200 },
    });
    expect(mapOps('report_activity', errJson('brand_new_kind'))).toEqual({
      type: 'kind',
      kind: 'server_error',
      warn: { source: 'ops', status: 200 },
    });
    expect(mapOps('report_activity', { type: 'json', status: 200, body: null })).toMatchObject({ type: 'kind', kind: 'server_error' });
  });

  it('U6-UT-13: 結果とログに、返事の本文・メッセージがない（どの返事を通しても）', () => {
    const replies: OpsReply[] = [errJson('server_error'), errJson('not_authenticated'), errJson('x'), okJson({ y: 1 }), { type: 'json', status: 500, body: SECRET }];
    for (const reply of replies) {
      expect(JSON.stringify(mapOps('delete_account', reply))).not.toContain(SECRET);
      expect(JSON.stringify(mapOps('check_linked', reply))).not.toContain(SECRET);
    }
  });
});

describe('U6 UT-13 mapTable（記録の表）', () => {
  it('U6-UT-13: 足した（2xx・本文なし）は ok。上限で消された記録の送り直しも、2xx なので ok（sent）', () => {
    expect(mapTable('insert', { type: 'result', status: 201 })).toEqual({ type: 'ok' });
    expect(mapTable('insert', { type: 'result', status: 204 })).toEqual({ type: 'ok' });
  });

  it('U6-UT-13: 同じ (user_id, client_id) がもうある（409・23505）は ok（送れたとして扱う。BR3.4）', () => {
    expect(mapTable('insert', { type: 'result', status: 409, code: '23505' })).toEqual({ type: 'ok' });
    expect(mapTable('insert', { type: 'result', status: 400, code: '23505' })).toEqual({ type: 'ok' });
  });

  it('U6-UT-13: メモの書きかえで、書きかわる行が 0 件は、ok_no_effect（まちがいにしない）。1 件以上なら、ふつうの ok', () => {
    expect(mapTable('update_memo', { type: 'result', status: 200, rowCount: 0 })).toEqual({ type: 'ok', effect: 'none' });
    expect(mapTable('update_memo', { type: 'result', status: 200, rowCount: 1 })).toEqual({ type: 'ok' });
  });

  it('U6-UT-13: 持ち主のアカウントがない（参照が切れている。23503）は gone', () => {
    expect(mapTable('insert', { type: 'result', status: 409, code: '23503' })).toEqual({ type: 'gone' });
  });

  it('U6-UT-13: セッションがない・切れている（401）は not_authenticated。権限・値の範囲（403・400・22xxx・42501・23514）は invalid_request。5xx は server_error', () => {
    expect(mapTable('insert', { type: 'result', status: 401 })).toEqual({ type: 'kind', kind: 'not_authenticated' });
    expect(mapTable('insert', { type: 'result', status: 400, code: 'PGRST301' })).toEqual({ type: 'kind', kind: 'not_authenticated' });
    expect(mapTable('insert', { type: 'result', status: 403, code: '42501' })).toEqual({ type: 'kind', kind: 'invalid_request' });
    expect(mapTable('insert', { type: 'result', status: 400, code: '23514' })).toEqual({ type: 'kind', kind: 'invalid_request' });
    expect(mapTable('insert', { type: 'result', status: 400, code: '22003' })).toEqual({ type: 'kind', kind: 'invalid_request' });
    expect(mapTable('list', { type: 'result', status: 500 })).toEqual({ type: 'kind', kind: 'server_error' });
  });

  it('U6-UT-13: 返事がない・本文が JSON でない（止まったプロジェクト）は network。知らない番号は server_error（警告つき）', () => {
    expect(mapTable('insert', { type: 'no_reply' })).toEqual({ type: 'kind', kind: 'network' });
    expect(mapTable('insert', { type: 'opaque', status: 503 })).toEqual({ type: 'kind', kind: 'network' });
    expect(mapTable('insert', { type: 'result', status: 418 })).toEqual({
      type: 'kind',
      kind: 'server_error',
      warn: { source: 'table', status: 418 },
    });
  });

  it('U6-UT-13: gone になる表の返事は、持ち主のアカウントがない 1 つだけ（401・403・500 は gone にならない。記録を捨てない）', () => {
    for (const status of [400, 401, 403, 404, 409, 429, 500, 503]) {
      expect(mapTable('insert', { type: 'result', status }).type).not.toBe('gone');
    }
  });
});

describe('U6 UT-13 mapAuth（Auth）', () => {
  it('U6-UT-13: 匿名のサインインが、上限で断られた（429・over_request_rate_limit）は rate_limited', () => {
    expect(mapAuth('anonymous_sign_in', { type: 'error', status: 429, code: 'over_request_rate_limit' })).toEqual({ type: 'kind', kind: 'rate_limited' });
    expect(mapAuth('anonymous_sign_in', { type: 'error', status: 429 })).toEqual({ type: 'kind', kind: 'rate_limited' });
  });

  it('U6-UT-13: 今のアカウントにつなぐ：その ID がほかにつながっている（identity_already_exists）は already_linked', () => {
    expect(mapAuth('link_identity', { type: 'error', status: 422, code: 'identity_already_exists' })).toEqual({ type: 'kind', kind: 'already_linked' });
  });

  it('U6-UT-13: ID のしるしでサインイン：作るのを断られた（signup_disabled・user_not_found）は not_linked [assumption：番号は未確認]', () => {
    expect(mapAuth('id_token_sign_in', { type: 'error', status: 422, code: 'signup_disabled' })).toEqual({ type: 'kind', kind: 'not_linked' });
    expect(mapAuth('id_token_sign_in', { type: 'error', status: 400, code: 'user_not_found' })).toEqual({ type: 'kind', kind: 'not_linked' });
    // サインイン以外では not_linked にならない
    expect(mapAuth('link_identity', { type: 'error', status: 422, code: 'signup_disabled' })).not.toEqual({ type: 'kind', kind: 'not_linked' });
  });

  it('U6-UT-13: 更新・読みで user_not_found は gone（決まった「アカウントがない」）。サインインの user_not_found は gone にならない', () => {
    expect(mapAuth('refresh', { type: 'error', status: 403, code: 'user_not_found' })).toEqual({ type: 'gone' });
    expect(mapAuth('get_user', { type: 'error', status: 403, code: 'user_not_found' })).toEqual({ type: 'gone' });
    expect(mapAuth('id_token_sign_in', { type: 'error', status: 403, code: 'user_not_found' }).type).not.toBe('gone');
  });

  it('U6-UT-13: セッションを新しくする（更新）：しるし・セッションが正しくない系は ambiguous。サーバーの一時のまちがい・rate_limited・知らない返事は transient（network と同じ）', () => {
    for (const code of ['refresh_token_not_found', 'refresh_token_already_used', 'session_not_found', 'bad_jwt']) {
      expect(mapAuth('refresh', { type: 'error', status: 400, code })).toEqual({ type: 'ambiguous' });
    }
    expect(mapAuth('refresh', { type: 'error', status: 503 })).toEqual({ type: 'transient' });
    expect(mapAuth('refresh', { type: 'error', status: 500, code: 'unexpected_failure' })).toEqual({ type: 'transient' });
    expect(mapAuth('refresh', { type: 'error', status: 429 })).toEqual({ type: 'transient' });
    expect(mapAuth('refresh', { type: 'error', status: 418 })).toEqual({ type: 'transient', warn: { source: 'auth', status: 418 } });
    expect(mapAuth('refresh', { type: 'no_reply' })).toEqual({ type: 'transient' });
    expect(mapAuth('refresh', { type: 'opaque', status: 502 })).toEqual({ type: 'transient' });
  });

  it('U6-UT-13: 更新以外では、本人を確かめられない系は not_authenticated。返事がない・時間切れは network', () => {
    expect(mapAuth('get_user', { type: 'error', status: 401, code: 'bad_jwt' })).toEqual({ type: 'kind', kind: 'not_authenticated' });
    expect(mapAuth('id_token_sign_in', { type: 'error', status: 400, code: 'invalid_credentials' })).toEqual({ type: 'kind', kind: 'not_authenticated' });
    expect(mapAuth('anonymous_sign_in', { type: 'no_reply' })).toEqual({ type: 'kind', kind: 'network' });
    expect(mapAuth('anonymous_sign_in', { type: 'opaque', status: 503 })).toEqual({ type: 'kind', kind: 'network' }); // 止まったプロジェクト（NFR5.13）
  });

  it('U6-UT-13: アプリの不具合（形の誤り・使えない設定）は invalid_request。ふつうの 5xx は server_error。知らない 4xx は警告つきの server_error', () => {
    expect(mapAuth('anonymous_sign_in', { type: 'error', status: 422, code: 'anonymous_provider_disabled' })).toEqual({ type: 'kind', kind: 'invalid_request' });
    expect(mapAuth('link_identity', { type: 'error', status: 422, code: 'manual_linking_disabled' })).toEqual({ type: 'kind', kind: 'invalid_request' });
    expect(mapAuth('id_token_sign_in', { type: 'error', status: 500 })).toEqual({ type: 'kind', kind: 'server_error' });
    expect(mapAuth('id_token_sign_in', { type: 'error', status: 418 })).toEqual({
      type: 'kind',
      kind: 'server_error',
      warn: { source: 'auth', status: 418 },
    });
  });

  it('U6-UT-13: 結果に、Auth のメッセージ・本文がない（種類と番号だけ）', () => {
    const raw = { type: 'error', status: 400, code: 'invalid_credentials', message: SECRET } as unknown as Parameters<typeof mapAuth>[1];
    expect(JSON.stringify(mapAuth('get_user', raw))).not.toContain(SECRET);
  });
});

describe('U6 UT-13 「アカウントがない」の一覧は 1 か所', () => {
  it('U6-UT-13: gone になるのは、U5 の account_gone・Auth の user_not_found（更新・読み）・表の 23503 だけ。ほかの返事は gone にならない', () => {
    const goneCases = [
      mapOps('merge_into_linked', errJson('account_gone')),
      mapAuth('refresh', { type: 'error', status: 403, code: 'user_not_found' }),
      mapTable('insert', { type: 'result', status: 409, code: '23503' }),
    ];
    expect(goneCases.every((m) => m.type === 'gone')).toBe(true);
    const notGone = [
      mapOps('report_activity', errJson('not_authenticated')),
      mapOps('delete_account', errJson('server_error')),
      mapAuth('refresh', { type: 'error', status: 400, code: 'refresh_token_not_found' }),
      mapAuth('refresh', { type: 'error', status: 500 }),
      mapTable('insert', { type: 'result', status: 401 }),
      mapTable('insert', { type: 'opaque', status: 503 }),
    ];
    expect(notGone.some((m) => m.type === 'gone')).toBe(false);
  });
});
