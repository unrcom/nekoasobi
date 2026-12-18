/**
 * 2 ページ（プライバシーポリシー・サポート）と、ストアの文の下書きの、必須の文と、外を読み込まないこと
 * （FR10.6・FR14.3〜FR14.5・NFR1.1・NFR3.5・NFR4.1・NFR8.1〜NFR8.4・NFR11.2・NFR11.3）。
 */
import * as fs from 'fs';
import * as path from 'path';

const docs = path.resolve(__dirname, '../../../../docs/release');
const read = (name: string) => fs.readFileSync(path.join(docs, name), 'utf8');
const appJson = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../app.json'), 'utf8'));

const privacy = read('privacy-policy.html');
const support = read('support.html');
const listing = read('store-listing.md');

describe('docs/release（2 ページとストアの文）', () => {
  test('ポリシー：残す期間の 2 つ（アカウントごとに新しい 300 回分まで・使われなくなって 2 年）が両方ある（NFR8.1 の ④）', () => {
    expect(privacy).toContain('新しい 300 回分まで');
    expect(privacy).toContain('2 年');
    expect(privacy).toMatch(/古い順に/);
  });

  test('ポリシー：カメラの文が、映像を保存せず外に送らない意味で、app.json の許可の文と食い違わない（NFR1.1）', () => {
    const permission: string = appJson.expo.ios.infoPlist.NSCameraUsageDescription;
    expect(permission).toContain('端末の中だけ');
    expect(permission).toContain('送ったり残したり');
    expect(privacy).toContain('端末の中だけで見分け');
    expect(privacy).toContain('保存せず');
    expect(privacy).toContain('外に送りません');
    expect(privacy).toContain('記録に残るのは、見ていた（Android では、映っていた）時間と回数だけです');
  });

  test('ポリシー：IP アドレスの 1 行がある（NFR4.1）', () => {
    expect(privacy).toContain('IP アドレス');
    expect(privacy).toContain('匿名のアカウントを作れる数の上限');
  });

  test('ポリシー：Android の見分けの部品が使われ方の数を Google に送ることを、Android だけの話として書いている（U4・NFR1・NFR8.2）', () => {
    expect(privacy).toContain('Android だけ');
    expect(privacy).toContain('使われ方の数を Google に送ります');
    expect(privacy).toContain('iPhone と iPad では、この部品を使わず');
    // 映像と結果は送らない、の言い方は変えない
    expect(privacy).toContain('カメラの映像と見分けた結果を Google に送らない');
  });

  test('ポリシー：ログインの情報は暗号にして端末の中に置き、控えに入っても別の端末では使えないこと・前の記録を見られなくなることがあること・戻し方がある（NFR3.5・NFR8.1。T5 の結果に合わせた。2026-12-06）', () => {
    expect(privacy).toContain('ログインの情報は、暗号にして端末の中に置きます');
    expect(privacy).toContain('この端末から出ない形で置く');
    expect(privacy).toContain('控え（バックアップ）に暗号にしたログインの情報が入っても、別の端末では使えません');
    expect(privacy).toContain('前の記録を見られなくなることがあります');
    // 戻し方は、アプリの今の言い方（0.3.1 で「前の記録を戻す」をやめた。operationMessages.ts・screenTexts.ts）。古い言い方は残さない（1.0.0 の U6・BR1.7）
    expect(privacy).not.toContain('前の記録を戻す');
    expect(privacy).toContain('アプリのはじめの画面で、前にサインインしていた Apple か Google でサインインすると、記録がある場合は、続きから使えます');
    // 事実と違った前の言い方（控えに入れない）を、戻さない。控えから戻らない、とも言い切らない
    expect(privacy).not.toContain('控え（バックアップ）に入れないようにしています');
    expect(privacy).not.toContain('から戻しません');
  });

  test('ポリシー：データを置く地域は、日本（東京）。本物のプロジェクトの地域 ap-northeast-1 に合わせた（2026-12-06）', () => {
    expect(privacy).toContain('置く地域は、日本（東京）です');
    expect(privacy).not.toContain('日本に近い地域');
  });

  test('ポリシー：落ちたときの知らせ（使う人が許したときだけ）と、使い方のデータを送らないこと（NFR11.3）。問い合わせ先がある', () => {
    expect(privacy).toContain('運営向けの使い方のデータを送りません');
    expect(privacy).toContain('許したときだけ');
    expect(privacy).toContain('nekoasobi@unremoted.com');
  });

  test('サポート：問い合わせ先・アプリの中の消し方・アプリを消したあとの頼み方がある（NFR8.2）', () => {
    expect(support).toContain('nekoasobi@unremoted.com');
    expect(support).toContain('「記録とアカウントを消す」');
    expect(support).toContain('メールアドレスを');
    expect(support).toContain('転送用のアドレス');
    expect(support).toContain('本人かどうかを確かめます');
    expect(support).toContain('2 年');
  });

  test('2 ページに、外の住所を読み込む仕組みがない（解析・広告・外の CSS／JS／画像／フォント。NFR11.2）', () => {
    for (const page of [privacy, support]) {
      expect(page).not.toMatch(/<script\b/i);
      expect(page).not.toMatch(/<link\b/i);
      expect(page).not.toMatch(/<img\b|<iframe\b|<video\b|<audio\b|<source\b/i);
      expect(page).not.toMatch(/@import|url\(/i);
      expect(page).not.toMatch(/\bsrc\s*=/i);
      // 外の住所は、mailto 以外に書かない（http・https・// で始まる読み込み先）
      const hrefs = [...page.matchAll(/href\s*=\s*"([^"]*)"/gi)].map((m) => m[1]);
      for (const href of hrefs) expect(href.startsWith('mailto:')).toBe(true);
      expect(page).toMatch(/最後に変えた日/);
    }
  });

  test('私用のメールアドレスを出さない（会社の問い合わせ用のアドレスだけ。NFR8.3）', () => {
    const addresses = new Set(
      [privacy, support, listing].flatMap((text) => text.match(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g) ?? []),
    );
    expect([...addresses]).toEqual(['nekoasobi@unremoted.com']);
  });

  test('ストアの文：残す期間にふれる文は、300 回分と 2 年の両方を言う（NFR8.4）。カメラの映像を「集める」に入れない', () => {
    // 見る範囲は、末尾の『v1.1（Android）』の節より前（iOS の分）だけ。Android の節の行に当たって通ることがないように、さらに 4.2 の節に絞る
    const iosPart = listing.split('## v1.1（Android）')[0];
    expect(listing).toContain('## v1.1（Android）。この版では使わない');
    const section42 = iosPart.split('### 4.2')[1]?.split('### 4.3')[0] ?? '';
    expect(section42).not.toBe('');
    expect(iosPart).toContain('新しい 300 回分まで');
    expect(iosPart).toContain('2 年');
    expect(section42).toMatch(/カメラの映像 \| 入れない/);
  });
});
