/**
 * U6 UTF-8 の文字と、バイト列の変換（純粋）。`expo-crypto` の AES は、バイト列を受け取る（文字を渡すと base64 として読まれる）。
 * ログインの値（JSON の文字）を暗号にするとき、文字を、そのままバイト列にして渡し、解いたバイト列を、文字に戻すために使う（`adapters.ts`）。
 * `TextEncoder`・`TextDecoder` は、実行環境（Hermes）の版によって、ないことがあるので、使わない。
 */

export function utf8Encode(text: string): Uint8Array {
  const bytes: number[] = [];
  for (let i = 0; i < text.length; i += 1) {
    let code = text.charCodeAt(i);
    // 上位・下位のサロゲートの組を、1 つの文字（U+10000 以上）にする。組になっていない片方は、U+FFFD にする
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = i + 1 < text.length ? text.charCodeAt(i + 1) : 0;
      if (next >= 0xdc00 && next <= 0xdfff) {
        code = 0x10000 + ((code - 0xd800) << 10) + (next - 0xdc00);
        i += 1;
      } else {
        code = 0xfffd;
      }
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      code = 0xfffd;
    }
    if (code < 0x80) {
      bytes.push(code);
    } else if (code < 0x800) {
      bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    } else if (code < 0x10000) {
      bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
    } else {
      bytes.push(0xf0 | (code >> 18), 0x80 | ((code >> 12) & 0x3f), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
    }
  }
  return Uint8Array.from(bytes);
}

/** バイト列を文字に戻す。形の合わないバイトは U+FFFD にする（投げない） */
export function utf8Decode(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; ) {
    const first = bytes[i];
    let code = 0xfffd;
    let length = 1;
    if (first < 0x80) {
      code = first;
    } else if (first >= 0xc2 && first <= 0xdf && i + 1 < bytes.length && (bytes[i + 1] & 0xc0) === 0x80) {
      code = ((first & 0x1f) << 6) | (bytes[i + 1] & 0x3f);
      length = 2;
    } else if (first >= 0xe0 && first <= 0xef && i + 2 < bytes.length && (bytes[i + 1] & 0xc0) === 0x80 && (bytes[i + 2] & 0xc0) === 0x80) {
      const value = ((first & 0x0f) << 12) | ((bytes[i + 1] & 0x3f) << 6) | (bytes[i + 2] & 0x3f);
      if (value >= 0x800 && !(value >= 0xd800 && value <= 0xdfff)) {
        code = value;
        length = 3;
      }
    } else if (
      first >= 0xf0 &&
      first <= 0xf4 &&
      i + 3 < bytes.length &&
      (bytes[i + 1] & 0xc0) === 0x80 &&
      (bytes[i + 2] & 0xc0) === 0x80 &&
      (bytes[i + 3] & 0xc0) === 0x80
    ) {
      const value = ((first & 0x07) << 18) | ((bytes[i + 1] & 0x3f) << 12) | ((bytes[i + 2] & 0x3f) << 6) | (bytes[i + 3] & 0x3f);
      if (value >= 0x10000 && value <= 0x10ffff) {
        code = value;
        length = 4;
      }
    }
    if (code >= 0x10000) {
      const v = code - 0x10000;
      out += String.fromCharCode(0xd800 + (v >> 10), 0xdc00 + (v & 0x3ff));
    } else {
      out += String.fromCharCode(code);
    }
    i += length;
  }
  return out;
}

const BASE64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/**
 * バイト列を base64 の文字にする（純粋。`=` の埋めあり）。`btoa` は、実行環境（Hermes）の版によって、ないことがあるので使わない。
 * `expo-crypto` の `ciphertext` は、`encoding: 'base64'` を読まず（ネイティブが読む名前は `outputFormat`）、バイト列を返す。
 * そのバイト列を、ここで文字にする（`adapters.ts`。Build and Test の BT-R0 で見つけた誤りの直し）。
 */
export function base64Encode(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i];
    const b1 = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const b2 = i + 2 < bytes.length ? bytes[i + 2] : 0;
    out += BASE64_CHARS[b0 >> 2] + BASE64_CHARS[((b0 & 0x03) << 4) | (b1 >> 4)];
    out += i + 1 < bytes.length ? BASE64_CHARS[((b1 & 0x0f) << 2) | (b2 >> 6)] : '=';
    out += i + 2 < bytes.length ? BASE64_CHARS[b2 & 0x3f] : '=';
  }
  return out;
}
