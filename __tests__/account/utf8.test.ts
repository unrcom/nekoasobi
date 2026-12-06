/**
 * U6 UTF-8 の変換（`src/account/utf8.ts`。純粋）。暗号の窓口（`adapters.ts`）が、ログインの値（JSON の文字）をバイト列にして渡し、解いたバイト列を文字に戻すために使う。
 * `TextEncoder`・`TextDecoder`（Node）と同じ結果になること、行き来で元に戻ることを確かめる。
 */
import { base64Encode, utf8Decode, utf8Encode } from '../../src/account/utf8';

const SAMPLES = [
  '',
  'abc',
  '{"access_token":"a.b.c","user":{"id":"user-1"}}',
  'ネコあそび',
  'é ß ñ — ✓',
  '🐱🐾 emoji',
  'mix: a\u0000b\u007f\u0080߿ࠀ￿\u{10000}\u{10ffff}',
];

describe('U6 utf8（純粋）', () => {
  it.each(SAMPLES)('U6-UTF8: 「%s」：Node の TextEncoder と同じバイト列になり、行き来で元に戻る', (text) => {
    const bytes = utf8Encode(text);
    expect(Array.from(bytes)).toEqual(Array.from(new TextEncoder().encode(text)));
    expect(utf8Decode(bytes)).toBe(text);
    expect(utf8Decode(new TextEncoder().encode(text))).toBe(text);
  });

  it('U6-UTF8: 組になっていないサロゲートは U+FFFD にする（投げない）', () => {
    expect(utf8Decode(utf8Encode('a\ud800b'))).toBe('a�b');
    expect(utf8Decode(utf8Encode('\udc00'))).toBe('�');
  });

  it('U6-UTF8: 形の合わないバイト（途中で切れた・余分な継続・長すぎる形）は U+FFFD にして読み続ける（投げない）', () => {
    expect(utf8Decode(Uint8Array.from([0x61, 0xe3, 0x81]))).toBe('a��'); // 3 バイトの途中で切れた
    expect(utf8Decode(Uint8Array.from([0x80, 0x62]))).toBe('�b'); // 継続のバイトだけ
    expect(utf8Decode(Uint8Array.from([0xc0, 0xaf]))).toBe('��'); // 長すぎる形
    expect(utf8Decode(Uint8Array.from([0xed, 0xa0, 0x80]))).not.toContain('\ud800'); // サロゲートの符号は、文字にしない
  });
});

describe('U6 base64Encode（純粋。BT-R0 の直し）', () => {
  it('U6-B64: 長さ 0〜70 のバイト列（0・255 を含む）が、Node の Buffer と同じ base64 の文字になる（埋めの `=` も同じ）', () => {
    for (let n = 0; n <= 70; n += 1) {
      const bytes = Uint8Array.from({ length: n }, (_, i) => (i * 37 + (i % 7 === 0 ? 255 : 0) + n) & 0xff);
      expect(base64Encode(bytes)).toBe(Buffer.from(bytes).toString('base64'));
    }
  });

  it('U6-B64: 既知の値（RFC 4648 の例）と、全部 0・全部 255 が合う', () => {
    const text = (s: string) => base64Encode(new TextEncoder().encode(s));
    expect([text(''), text('f'), text('fo'), text('foo'), text('foob'), text('fooba'), text('foobar')]).toEqual(['', 'Zg==', 'Zm8=', 'Zm9v', 'Zm9vYg==', 'Zm9vYmE=', 'Zm9vYmFy']);
    expect(base64Encode(new Uint8Array(4))).toBe('AAAAAA==');
    expect(base64Encode(new Uint8Array(3).fill(255))).toBe('////');
  });
});
