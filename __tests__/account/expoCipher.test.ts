/**
 * `createExpoCipher`（adapters.ts）を、**本物の `expo-crypto` 58.0.9 のネイティブと同じ動き**をする偽物で通す（Build and Test の BT-R0 で見つけた誤りの直し）。
 *
 * 見つけた誤り：`ciphertext({ includeTag: true, encoding: 'base64' })` の `encoding` は、ネイティブ（iOS の `CiphertextOptions.outputFormat`・
 * Android の `CiphertextOptions.outputFormat`）に読まれず、暗号文がバイト列のまま返る。そのため保存した `ct` が文字でなくなり、読み戻しで捨てられた（discarded）。
 * これまでの偽物（`__tests__/helpers/account/fakes.ts`）は、Node の暗号を直に使い、部品の名前の食い違いを再現しなかった。
 *
 * この偽物が本物とずれていないことの根拠（読んだ所。`node_modules/expo-crypto`）：
 *   - `ciphertext(options)`：読むのは `includeTag`・`outputFormat`（`bytes` か `base64`）。ほかの名前は読まない（`ios/AES/AesCryptoModule.swift` 18〜24・123〜126 行）
 *   - `iv(format)`・`tag(format)`・`combined(format)`：位置の引数が `bytes` か `base64`
 *   - JS の層（`build/aes/ExpoCryptoAES.js`）は、ネイティブの部品をそのまま渡す（名前を替えない）
 * 本物のネイティブでの動きは、実機（BT-R0）で確かめる。
 */
import { createExpoCipher } from '../../src/account/adapters';

type Mode = { ciphertextAs: 'native' | 'string'; ivAs: 'native' | 'bytes' };
const mode: Mode = ((globalThis as { __expoCryptoMode?: Mode }).__expoCryptoMode = { ciphertextAs: 'native', ivAs: 'native' });

jest.mock('expo-crypto', () => (require('../helpers/account/expoCryptoNative') as typeof import('../helpers/account/expoCryptoNative')).createNativeLikeExpoCrypto());

afterEach(() => {
  mode.ciphertextAs = 'native';
  mode.ivAs = 'native';
});

const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;

describe('U6 BT-R0: createExpoCipher を、本物と同じ動きの expo-crypto で通す', () => {
  it('BT-R0-a: 偽物は本物と同じに、`encoding` を読まず、バイト列を返す（偽物が本物とずれていないことの見張り）', async () => {
    const Crypto = jest.requireMock('expo-crypto') as { AESEncryptionKey: any; aesEncryptAsync: any };
    const key = await Crypto.AESEncryptionKey.generate(256);
    const sealed = await Crypto.aesEncryptAsync(new Uint8Array([1, 2, 3]), key);
    const withEncoding = await sealed.ciphertext({ includeTag: true, encoding: 'base64' });
    expect(withEncoding).toBeInstanceOf(Uint8Array); // 直す前の呼びが、文字でなくバイト列を受けた形
    expect(typeof (await sealed.ciphertext({ includeTag: true, outputFormat: 'base64' }))).toBe('string');
  });

  it('BT-R0-b: encrypt は、iv も ct も base64 の文字で返し、保存の形（JSON）にしても文字のまま', async () => {
    const cipher = createExpoCipher();
    const key = await cipher.generateKey();
    const box = await cipher.encrypt(key, '{"a":"ログイン","b":1}');
    expect(typeof box.iv).toBe('string');
    expect(typeof box.ct).toBe('string');
    expect(box.iv).toMatch(BASE64);
    expect(box.ct).toMatch(BASE64);
    expect(Buffer.from(box.iv, 'base64')).toHaveLength(12);
    // 暗号文（元の文字の UTF-8 のバイト数）＋ 確かめの印 16 バイト
    expect(Buffer.from(box.ct, 'base64')).toHaveLength(Buffer.byteLength('{"a":"ログイン","b":1}', 'utf8') + 16);
    const stored = JSON.parse(JSON.stringify({ v: 1, iv: box.iv, ct: box.ct }));
    expect(typeof stored.ct).toBe('string'); // 直す前は、ここがバイト列を JSON にした物（文字でない）だった
  });

  it('BT-R0-c: 書いた値を、保存の形を通して、同じ鍵で解ける（日本語・絵文字・空の文字も）', async () => {
    const cipher = createExpoCipher();
    const key = await cipher.generateKey();
    for (const text of ['', 'x', '{"token":"abc"}', 'ログインの値 🐱 {"k":"値"}', 'あ'.repeat(2000)]) {
      const box = await cipher.encrypt(key, text);
      const stored = JSON.parse(JSON.stringify(box)) as { iv: string; ct: string };
      expect(await cipher.decrypt(key, stored)).toBe(text);
    }
  });

  it('BT-R0-d: 違う鍵・書きかえた ct・書きかえた iv では、解けずに投げる（見分けなしに値を返さない）', async () => {
    const cipher = createExpoCipher();
    const key = await cipher.generateKey();
    const other = await cipher.generateKey();
    const box = await cipher.encrypt(key, 'secret');
    await expect(cipher.decrypt(other, box)).rejects.toThrow();
    const flipped = Buffer.from(box.ct, 'base64');
    flipped[0] ^= 0x01;
    await expect(cipher.decrypt(key, { iv: box.iv, ct: flipped.toString('base64') })).rejects.toThrow();
    const iv = Buffer.from(box.iv, 'base64');
    iv[0] ^= 0x01;
    await expect(cipher.decrypt(key, { iv: iv.toString('base64'), ct: box.ct })).rejects.toThrow();
  });

  it('BT-R0-e: 同じ文字を 2 回暗号にすると、iv も ct も違う（1 回ごとに新しい iv）', async () => {
    const cipher = createExpoCipher();
    const key = await cipher.generateKey();
    const a = await cipher.encrypt(key, 'same');
    const b = await cipher.encrypt(key, 'same');
    expect(a.iv).not.toBe(b.iv);
    expect(a.ct).not.toBe(b.ct);
  });

  it('BT-R0-f: 部品が、バイト列でなく文字で暗号文を返すように変わったら、保存に入れる前に投げる', async () => {
    const cipher = createExpoCipher();
    const key = await cipher.generateKey();
    mode.ciphertextAs = 'string';
    await expect(cipher.encrypt(key, 'secret')).rejects.toThrow('did not return bytes');
  });

  it('BT-R0-g: 部品が、iv を文字でなくバイト列で返すように変わったら、保存に入れる前に投げる', async () => {
    const cipher = createExpoCipher();
    const key = await cipher.generateKey();
    mode.ivAs = 'bytes';
    await expect(cipher.encrypt(key, 'secret')).rejects.toThrow('iv did not return a string');
  });

  it('BT-R0-h: 埋めのない・不正な base64 の ct は、本物の iOS と同じに読めず、投げる', async () => {
    const cipher = createExpoCipher();
    const key = await cipher.generateKey();
    const box = await cipher.encrypt(key, 'secret');
    await expect(cipher.decrypt(key, { iv: box.iv, ct: box.ct.replace(/=+$/, '') + '!' })).rejects.toThrow();
    if (box.ct.endsWith('=')) await expect(cipher.decrypt(key, { iv: box.iv, ct: box.ct.replace(/=+$/, '') })).rejects.toThrow();
  });
});
