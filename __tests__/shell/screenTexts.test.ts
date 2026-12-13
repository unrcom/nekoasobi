/**
 * 読めなかった画面の文（M44〜M53・M57〜M60。`src/shell/screenTexts.ts`）。本人の決め（メッセージ 50def044）が、文に入っているかを見る。
 *  - 開き直しの案内は「アプリを完全に終了してから（最近使ったアプリの一覧から消してから）」（iOS・Android のどちらでも通じる。ホーム画面に戻るだけでは読み直しが起きない）
 *  - 「手放して続ける」は、開き直しても読めないときのもの。悪いほうの場合で書く
 *  - M46 は「読めませんでした」の形（もう読めている場合に外れる「まだ読めません」・待つ案内は使わない）
 */
import { CAMERA_INVITATION_TEXT, GUIDE_TEXT, LOSS_BUTTON_TEXT, LOSS_TEXT, SCREEN_TEXT, WELCOME_TEXT, goneReasonLine, unreadableGuide } from '../../src/shell/screenTexts';
import { LOGOUT_TEXT, SETTINGS_TEXT } from '../../src/shell/settingsTexts';

describe('U5（0.4.0）: ログアウトの文・S0 の 1 行（M64。BR4.4）', () => {
  it('goneReasonLine：logged_out は M64 の 1 行。ほかのわけは、いまのまま。知らない値・なしは出さない', () => {
    expect(goneReasonLine('logged_out')).toBe(WELCOME_TEXT.M64);
    expect(WELCOME_TEXT.M64).toBe('ログアウトしました。記録は、この端末に残っています。同じアカウントで入り直すと、続きが見えます');
    expect(goneReasonLine('other_device')).toBe(WELCOME_TEXT.M26);
    expect(goneReasonLine('inactive')).toBe(WELCOME_TEXT.M27);
    expect(goneReasonLine('merged')).toBe(WELCOME_TEXT.M35);
    expect(goneReasonLine('session_lost')).toBe(WELCOME_TEXT.M36);
    expect(goneReasonLine(undefined)).toBeUndefined();
    expect(goneReasonLine('brand_new' as never)).toBeUndefined();
    expect(new Set([WELCOME_TEXT.M26, WELCOME_TEXT.M27, WELCOME_TEXT.M35, WELCOME_TEXT.M36, WELCOME_TEXT.M64]).size).toBe(5);
  });

  it('S9b の文：見出し・本文・2 つのボタン・待つ間（M70）・S9 のボタンの文が、案のとおり。アドレス・ID は入らない', () => {
    expect(LOGOUT_TEXT.title).toBe('ログアウトしますか？');
    expect(LOGOUT_TEXT.body).toBe(
      'この端末の記録は、残ります。記録は、このアカウントのものとして残り、次に入ったアカウントには渡りません。もう一度、このアカウントで入ると、記録が見えます。',
    );
    expect([LOGOUT_TEXT.confirm, LOGOUT_TEXT.cancel]).toEqual(['ログアウト', 'やめる']);
    expect(LOGOUT_TEXT.M70).toBe('ログアウトしています');
    expect(LOGOUT_TEXT.logoutButton).toBe('ログアウト');
    expect(Object.keys(LOGOUT_TEXT).sort()).toEqual(['body', 'cancel', 'confirm', 'logoutButton', 'M70', 'title'].sort());
    for (const text of Object.values(LOGOUT_TEXT)) expect(text).not.toMatch(/@|https?:|user-/);
  });
});

const KINDS = ['records', 'state', 'session', 'upgrade'] as const;

describe('読めなかった画面の文', () => {
  it('M57・M46：「アプリを完全に終了してから（最近使ったアプリの一覧から消してから）、開き直して」と分かる。ホーム画面に戻るだけ、とは書かない', () => {
    for (const text of [SCREEN_TEXT.M57, SCREEN_TEXT.M46]) {
      expect(text).toContain('アプリを完全に終了してから');
      expect(text).toContain('最近使ったアプリの一覧から消してから');
      expect(text).toContain('開き直して');
      expect(text).not.toMatch(/閉じて|ホーム/);
    }
  });

  it('M46：「読めませんでした」の形。「まだ読めません」「少し待って」は使わない（印が残る間は、待っても直らない）', () => {
    expect(SCREEN_TEXT.M46.startsWith('読み直しましたが、読めませんでした')).toBe(true);
    expect(SCREEN_TEXT.M46).not.toMatch(/まだ読めません|少し待/);
  });

  it('M44：「読めませんでした」の形のまま（どちらの場面でも正しい）', () => {
    expect(SCREEN_TEXT.M44).toBe('端末の保存を読めませんでした');
  });

  it('M57 と M58 は、同時に出さない。nulls が 1 以上（repeated）なら M58 だけ、0 なら M57 と M59', () => {
    expect(unreadableGuide(false).map((g) => g.id)).toEqual(['M57', 'M59']);
    expect(unreadableGuide(true).map((g) => g.id)).toEqual(['M58']);
    expect(unreadableGuide(true).map((g) => g.text).join('')).not.toContain(SCREEN_TEXT.M57);
  });

  it('手放して続ける一覧がない（印の付いた種類がない）ときは、M57 だけ（M58・M59 の「下の…を使います」は出さない）', () => {
    expect(unreadableGuide(false, false).map((g) => g.id)).toEqual(['M57']);
    expect(unreadableGuide(true, false).map((g) => g.id)).toEqual(['M57']);
  });

  it('M58：開き直しても読めなかったと分かる。「手放して続ける」を使う、と分かる。M59：それでも読めないときだけ、と分かる', () => {
    expect(SCREEN_TEXT.M58).toContain('開き直しても読めませんでした');
    expect(SCREEN_TEXT.M58).toContain('「手放して続ける」');
    expect(SCREEN_TEXT.M59).toContain('それでも読めないときだけ');
    expect(SCREEN_TEXT.M59).toContain('「手放して続ける」');
  });

  it('M47〜M50：4 つの種類ぶんがあり、番号が合う。悪いほうの場合で書く（失い・失われます・戻れなくなります・戻らないことがあります）', () => {
    expect(KINDS.map((k) => LOSS_TEXT[k].id)).toEqual(['M47', 'M48', 'M49', 'M50']);
    expect(LOSS_TEXT.records.text).toContain('戻らないことがあります');
    expect(LOSS_TEXT.state.text).toContain('いま読めていても、その状態を失い');
    expect(LOSS_TEXT.state.text).toContain('途中の操作の記録は失われます');
    expect(LOSS_TEXT.session.text).toContain('いま読めていても、ログインの情報を失い');
    expect(LOSS_TEXT.session.text).toContain('戻れなくなります');
    expect(LOSS_TEXT.upgrade.text).toContain('その印を失い');
    for (const k of KINDS) expect(LOSS_TEXT[k].text.startsWith('前に、')).toBe(true);
  });

  it('M47〜M50 は、「手放して続けると」と、押したあとに起きることを書く（M51 のボタンの言葉と同じ）', () => {
    for (const k of KINDS) expect(LOSS_TEXT[k].text).toContain('手放して続けると');
    expect(LOSS_BUTTON_TEXT.M51).toBe('手放して続ける');
  });

  it('M51・M52・M53・M60：ボタンと待つ間の文。初めに選ばれているのは「やめる」（ダイアログの組は、やめると手放す）', () => {
    expect(LOSS_BUTTON_TEXT.M53).toEqual({ cancel: 'やめる', confirm: '手放す' });
    expect(LOSS_BUTTON_TEXT.M52).toBe('手放せませんでした。もう一度お試しください');
    expect(SCREEN_TEXT.M60).toBe('手放しています…');
  });

  it('どの文にも、保存のキーの文字（nekoui.）・アドレス・数字の上限がない。「認める」の言葉も、もう使わない', () => {
    const all = [
      // 数字を持つのは、遊びの上限の行（U8 の S5。保存の上限ではない）だけ
      ...Object.entries(SCREEN_TEXT)
        .filter(([key]) => key !== 'noCameraLimitReached')
        .map(([, text]) => text),
      ...KINDS.map((k) => LOSS_TEXT[k].text),
      LOSS_BUTTON_TEXT.M51,
      LOSS_BUTTON_TEXT.M52,
      LOSS_BUTTON_TEXT.M53.confirm,
    ].join('\n');
    expect(all).not.toMatch(/nekoui\.|@|https?:/);
    expect(all).not.toMatch(/\d/);
    expect(all).not.toContain('認め');
  });
});

describe('V4U4-BR5.1: カメラの案内の枠・S2a の置き方・設定の「カメラ」の行の文（U4）', () => {
  it('V4U4-BR11.2: 案内の枠の説明は、iOS と Android で分ける。どちらも「映像は、端末の外に出さず、保存しません」と言う', () => {
    expect(CAMERA_INVITATION_TEXT.bodyIos).not.toBe(CAMERA_INVITATION_TEXT.bodyAndroid);
    expect(CAMERA_INVITATION_TEXT.bodyIos).toContain('ネコが見ている間');
    expect(CAMERA_INVITATION_TEXT.bodyAndroid).toContain('ネコも人もいなくなったとき');
    for (const body of [CAMERA_INVITATION_TEXT.bodyIos, CAMERA_INVITATION_TEXT.bodyAndroid, SETTINGS_TEXT.cameraNote]) {
      expect(body).toContain('映像は、端末の外に出さず、保存しません');
    }
  });

  it('V4U4-BR5.2: 見出しと 2 つのボタンの文（案）。端末の設定の文は「端末の設定で、カメラを許可してください」を含む', () => {
    expect(CAMERA_INVITATION_TEXT.heading).toBe('カメラのご案内');
    expect(CAMERA_INVITATION_TEXT.use).toBe('カメラを使う');
    expect(CAMERA_INVITATION_TEXT.skip).toBe('今回は使わない');
    expect(CAMERA_INVITATION_TEXT.osHint).toContain('端末の設定で、カメラを許可してください');
  });

  it('V4U4-BR5.1: S2a の置き方の文：基本の文にカメラの文はない。カメラの文は、別の文として持つ（使うときだけ足す）', () => {
    expect(GUIDE_TEXT.placement).toContain('床に置いても、立てかけても');
    expect(GUIDE_TEXT.placement).not.toContain('カメラ');
    expect(GUIDE_TEXT.placementCamera).toContain('カメラでネコを見分けます');
  });

  it('V4U4-BR7.1: 設定の行の名前は「カメラ」で、説明がある', () => {
    expect(SETTINGS_TEXT.camera).toBe('カメラ');
    expect(SETTINGS_TEXT.cameraNote.length).toBeGreaterThan(0);
  });
});
