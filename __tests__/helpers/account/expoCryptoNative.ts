/**
 * 本物の `expo-crypto` 58.0.9 のネイティブと同じ動きをする偽物（Jest 用）。読んだ根拠は、`expoCipher.test.ts` の頭の説明のとおり。
 * `globalThis.__expoCryptoMode.ciphertextAs === 'string'` のときだけ、部品が文字で暗号文を返す形、`ivAs === 'bytes'` のときだけ、iv をバイト列で返す形（どちらも部品の動きが変わった形）にする。
 */
export function createNativeLikeExpoCrypto(): any {

  const nodeCrypto = require('crypto') as typeof import('crypto');
  // 本物の iOS（`Data(base64Encoded:)`）は、埋めのない・不正な文字の base64 を断る。偽物も同じに投げる（別の目の指摘 R-01）
  const asBuffer = (x: string | Uint8Array): Buffer => {
    if (typeof x !== 'string') return Buffer.from(x);
    if (x.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(x)) throw new Error('InvalidBase64');
    return Buffer.from(x, 'base64');
  };
  const format = (data: Buffer, fmt?: string): string | Uint8Array => (fmt === 'base64' ? data.toString('base64') : new Uint8Array(data));

  class Key {
    constructor(readonly raw: Buffer) {}
    async encoded(enc: 'hex' | 'base64') {
      return this.raw.toString(enc);
    }
    static async generate() {
      return new Key(nodeCrypto.randomBytes(32));
    }
    static async import(text: string, enc: 'hex' | 'base64') {
      return new Key(Buffer.from(text, enc));
    }
  }

  class Sealed {
    constructor(
      readonly ivBytes: Buffer,
      readonly body: Buffer,
      readonly tagBytes: Buffer,
    ) {}
    static fromParts(iv: string | Uint8Array, ciphertext: string | Uint8Array, tag: string | Uint8Array | number = 16) {
      const ct = asBuffer(ciphertext);
      if (typeof tag === 'number') return new Sealed(asBuffer(iv), ct.subarray(0, ct.length - tag), ct.subarray(ct.length - tag));
      return new Sealed(asBuffer(iv), ct, asBuffer(tag));
    }
    // 位置の引数 `format`（本物の `iv`・`tag` と同じ）
    async iv(fmt?: string) {
      // 部品の動きが変わって、iv がバイト列で返る形（別の目の指摘 R-02）
      if ((globalThis as { __expoCryptoMode?: { ivAs?: string } }).__expoCryptoMode?.ivAs === 'bytes') return new Uint8Array(this.ivBytes);
      return format(this.ivBytes, fmt);
    }
    async tag(fmt?: string) {
      return format(this.tagBytes, fmt);
    }
    // 読む名前は `includeTag`・`outputFormat` だけ。`encoding` は読まない（本物と同じ）
    async ciphertext(options?: { includeTag?: boolean; outputFormat?: string; encoding?: string }) {
      const data = options?.includeTag ? Buffer.concat([this.body, this.tagBytes]) : this.body;
      if ((globalThis as { __expoCryptoMode?: { ciphertextAs: string } }).__expoCryptoMode?.ciphertextAs === 'string') return data.toString('base64');
      return format(data, options?.outputFormat);
    }
  }

  return {
    AESKeySize: { AES256: 256 },
    AESEncryptionKey: Key,
    AESSealedData: Sealed,
    async aesEncryptAsync(plaintext: Uint8Array, key: InstanceType<typeof Key>) {
      const iv = nodeCrypto.randomBytes(12);
      const cipher = nodeCrypto.createCipheriv('aes-256-gcm', key.raw, iv);
      const body = Buffer.concat([cipher.update(Buffer.from(plaintext)), cipher.final()]);
      return new Sealed(iv, body, cipher.getAuthTag());
    },
    async aesDecryptAsync(sealed: InstanceType<typeof Sealed>, key: InstanceType<typeof Key>) {
      const decipher = nodeCrypto.createDecipheriv('aes-256-gcm', key.raw, sealed.ivBytes);
      decipher.setAuthTag(sealed.tagBytes);
      return new Uint8Array(Buffer.concat([decipher.update(sealed.body), decipher.final()]));
    },
  };
}
