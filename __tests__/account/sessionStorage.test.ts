/**
 * U6 ログインの値の置き場（`src/account/sessionStorage.ts`。LC6）：UT-06・UT-08・XT-09。
 * 保存は U3 の iOS の写し（`iosLikeStorage.ts`）を、包み（U3 の共有）を通して使う。鍵置き場・暗号は偽物（`helpers/account/fakes.ts`）。
 * UT-07（`unavailable` の形で、開く・前面に戻る・記録を送る・つなぐ・消す）は、AccountService ができてから（Step 23）。
 */
import { createIosLikeStorage, countCalls } from '../helpers/iosLikeStorage';
import type { IosLikeStorage } from '../helpers/iosLikeStorage';
import { createFakeKeyStore, createNodeCipher } from '../helpers/account/fakes';
import { PAD_MIN_LENGTH } from '../../src/settings/constants';
import { createPaddedStore } from '../../src/settings/paddedStore';
import { createAccountLogPort } from '../../src/account/logPort';
import { SESSION_CIPHER_KEY, SESSION_KEY } from '../../src/account/policy';
import { createSessionStorage } from '../../src/account/sessionStorage';

const TOKENS = JSON.stringify({ access_token: 'ACCESS-TOKEN-aaaa', refresh_token: 'REFRESH-TOKEN-bbbb', user: { id: 'u-1' } });

function setup(storage: IosLikeStorage = createIosLikeStorage()) {
  const lines: string[] = [];
  const log = createAccountLogPort((l) => lines.push(l));
  const padded = createPaddedStore(storage, { log });
  const keyStore = createFakeKeyStore();
  const cipher = createNodeCipher();
  const session = createSessionStorage({ padded, keyStore, cipher, log });
  return { storage, padded, keyStore, cipher, session, lines };
}

/** 値を書いて、同じ鍵置き場・暗号で、保存を起こし直した新しい置き場を返す（起動し直した形） */
async function reopened(parts: ReturnType<typeof setup>, configure?: (storage: IosLikeStorage) => void) {
  const next = parts.storage.restart();
  configure?.(next); // 起こし直した保存に、失敗を作る
  const lines: string[] = [];
  const log = createAccountLogPort((l) => lines.push(l));
  const padded = createPaddedStore(next, { log });
  const session = createSessionStorage({ padded, keyStore: parts.keyStore, cipher: parts.cipher, log });
  return { storage: next, padded, session, lines };
}

describe('U6 UT-06 read() の結果の分け方（SD1）', () => {
  it('U6-UT-06: 暗号の値がない：none（no_value）。鍵置き場には触れない', async () => {
    const { session, keyStore } = setup();
    expect(await session.read()).toEqual({ status: 'none', reason: 'no_value' });
    expect(keyStore.calls).toEqual([]);
  });

  it('U6-UT-06: 書いたあと読める：session。値は元の文字のまま', async () => {
    const { session } = setup();
    expect(await session.write(TOKENS)).toEqual({ ok: true });
    expect(await session.read()).toEqual({ status: 'session', value: TOKENS });
  });

  it('U6-UT-06: (a) 鍵置き場が「鍵はない」（null）：none（absent_key）で、暗号の値を消す。次の読みは no_value', async () => {
    const parts = setup();
    await parts.session.write(TOKENS);
    parts.keyStore.values.delete(SESSION_CIPHER_KEY); // 控えから、暗号の値だけが戻った形
    const next = await reopened(parts);
    expect(await next.session.read()).toEqual({ status: 'none', reason: 'absent_key' });
    await next.padded.whenMarksSettled();
    expect(await next.session.read()).toEqual({ status: 'none', reason: 'no_value' }); // 消えた
  });

  it('U6-UT-06: 鍵はあるが、壊れた値（AES-GCM の確かめの失敗・JSON でない・v が違う）：none（corrupt）で、暗号の値を消す', async () => {
    const cases: Array<(storage: IosLikeStorage) => Promise<void>> = [
      async (s) => {
        const stored = JSON.parse(s.disk.file(SESSION_KEY) as string) as { v: number; iv: string; ct: string };
        const bytes = Buffer.from(stored.ct, 'base64');
        bytes[0] ^= 0xff; // 書きかえられた
        await s.setItem(SESSION_KEY, JSON.stringify({ ...stored, ct: bytes.toString('base64') }).padEnd(PAD_MIN_LENGTH, ' '));
      },
      async (s) => s.setItem(SESSION_KEY, `not json${' '.repeat(PAD_MIN_LENGTH)}`),
      async (s) => s.setItem(SESSION_KEY, JSON.stringify({ v: 2, iv: 'a', ct: 'b' }).padEnd(PAD_MIN_LENGTH, ' ')),
      async (s) => s.setItem(SESSION_KEY, JSON.stringify({ v: 1, iv: 5 }).padEnd(PAD_MIN_LENGTH, ' ')),
    ];
    for (const tamper of cases) {
      const parts = setup();
      await parts.session.write(TOKENS);
      const tampered = parts.storage.restart();
      await tamper(tampered);
      const next = await reopened({ ...parts, storage: tampered } as ReturnType<typeof setup>);
      expect(await next.session.read()).toEqual({ status: 'none', reason: 'corrupt' });
      await next.padded.whenMarksSettled();
      expect(await next.session.read()).toEqual({ status: 'none', reason: 'no_value' });
    }
  });

  it('U6-UT-06: 違う鍵で解こうとすると、corrupt（鍵が入れかわった形）', async () => {
    const parts = setup();
    await parts.session.write(TOKENS);
    parts.keyStore.values.set(SESSION_CIPHER_KEY, await parts.cipher.generateKey());
    const next = await reopened(parts);
    expect(await next.session.read()).toEqual({ status: 'none', reason: 'corrupt' });
  });

  it('U6-UT-06: (b) 鍵置き場を読むこと自体が失敗（例外）：unavailable（keystore）。暗号の値は消さない。直ったら、また読める', async () => {
    const parts = setup();
    await parts.session.write(TOKENS);
    parts.keyStore.failGet();
    const next = await reopened(parts);
    expect(await next.session.read()).toEqual({ status: 'unavailable', reason: 'keystore' });
    expect(next.storage.disk.file(SESSION_KEY)).toBeDefined(); // 消していない
    parts.keyStore.heal();
    expect(await next.session.read()).toEqual({ status: 'session', value: TOKENS });
  });

  it('U6-UT-06: (c) 戻らない種類の例外・知らない種類の例外：どれも unavailable で、消さない（Q-C の A。例外の名前では、戻らない鍵と決めない）', async () => {
    const errors = [
      Object.assign(new Error('Could not decrypt the value for key'), { code: 'ERR_SECURESTORE_DECRYPT' }),
      Object.assign(new Error('KeyPermanentlyInvalidatedException'), { name: 'KeyPermanentlyInvalidatedException' }),
      new Error('An error occurred when accessing the keystore'),
      'a string thrown',
      undefined as unknown,
    ];
    for (const error of errors) {
      const parts = setup();
      await parts.session.write(TOKENS);
      parts.keyStore.failGet(error ?? new Error('x'));
      const next = await reopened(parts);
      expect(await next.session.read()).toEqual({ status: 'unavailable', reason: 'keystore' });
      expect(next.storage.disk.file(SESSION_KEY)).toBeDefined();
    }
  });

  it('U6-UT-06: AsyncStorage の読みの例外：unavailable（storage）で、消さない。投げない', async () => {
    const parts = setup();
    await parts.session.write(TOKENS);
    const reopen = await reopened(parts, (s) => s.faults.rejectGet.add(SESSION_KEY));
    await expect(reopen.session.read()).resolves.toEqual({ status: 'unavailable', reason: 'storage' });
    reopen.storage.faults.throwSync = true;
    await expect(reopen.session.read()).resolves.toEqual({ status: 'unavailable', reason: 'storage' });
    expect(reopen.storage.disk.file(SESSION_KEY)).toBeDefined();
  });

  it('U6-UT-06: 同じ起動の 2 回目の読みが、まちがいなしの null（iOS）でも、unavailable のまま（暗号の値がない none と読まない）', async () => {
    const parts = setup();
    await parts.session.write(TOKENS);
    const reopen = await reopened(parts, (s) => s.faults.unreadableFiles.add(SESSION_KEY));
    expect(await reopen.session.read()).toEqual({ status: 'unavailable', reason: 'storage' }); // 1 回目：まちがい
    expect(await reopen.session.read()).toEqual({ status: 'unavailable', reason: 'storage' }); // 2 回目：null でも
  });

  it('U6-UT-06: 値を書くとき、鍵を先に置く。鍵を置けなければ、暗号の値は書かない（write は失敗を返す）', async () => {
    const { session, keyStore, storage } = setup();
    keyStore.failSet();
    const out = await session.write(TOKENS);
    expect(out).toEqual({ ok: false, cause: 'keystore' });
    expect(storage.calls.filter((c) => c.op === 'setItem' && c.key === SESSION_KEY)).toHaveLength(0);
    keyStore.heal();
    expect(await session.write(TOKENS)).toEqual({ ok: true });
    expect(keyStore.calls.filter((c) => c.op === 'set')).toHaveLength(2); // 失敗した 1 回と、置けた 1 回
  });

  it('U6-UT-06: 暗号にできない・保存に書けない：write は失敗を返し、投げない', async () => {
    const a = setup();
    a.cipher.failEncrypt();
    expect(await a.session.write(TOKENS)).toEqual({ ok: false, cause: 'encrypt' });
    const b = setup();
    b.storage.faults.rejectSet.add(SESSION_KEY);
    expect((await b.session.write(TOKENS)).ok).toBe(false);
  });

  it('U6-UT-06: 暗号は 1 回ごとに新しい初めの値（iv）を作る。使い回さない。鍵は 1 つ作って使い回す', async () => {
    const { session, cipher } = setup();
    await session.write(TOKENS);
    await session.write(TOKENS);
    await session.write(`${TOKENS} `);
    expect(new Set(cipher.ivs).size).toBe(3);
    expect(cipher.generated).toBe(1);
  });

  it('U6-UT-06: 保存の文字は、いつも 1,100 文字以上（そろえる）。縮む書きかえでも、「ない」と読まれない', async () => {
    const parts = setup();
    await parts.session.write(`${TOKENS}${'x'.repeat(3000)}`);
    await parts.session.write(TOKENS); // 長い値から短い値へ
    const sets = parts.storage.calls.filter((c) => c.op === 'setItem' && c.key === SESSION_KEY);
    expect(sets.every((c) => (c.length ?? 0) >= PAD_MIN_LENGTH)).toBe(true);
    const next = await reopened(parts);
    expect(await next.session.read()).toEqual({ status: 'session', value: TOKENS });
  });
});

describe('U6 UT-06・SD2 clear()：消してよい間にだけ', () => {
  it('U6-UT-06: 消してよい間の外の clear は、何も消さず not_allowed を返す', async () => {
    const parts = setup();
    await parts.session.write(TOKENS);
    expect(await parts.session.clear('sign_out')).toEqual({ ok: false, reason: 'not_allowed' });
    expect(parts.storage.disk.file(SESSION_KEY)).toBeDefined();
    expect(parts.keyStore.values.has(SESSION_CIPHER_KEY)).toBe(true);
  });

  it('U6-UT-06: 消してよい間の clear は、暗号の値と鍵の両方を消す。間が終わると、また受け付けない（失敗しても閉じる）', async () => {
    const parts = setup();
    await parts.session.write(TOKENS);
    await parts.session.allowClear(async () => {
      expect(await parts.session.clear('delete_account')).toEqual({ ok: true });
    });
    expect(await parts.session.read()).toEqual({ status: 'none', reason: 'no_value' });
    expect(parts.keyStore.values.has(SESSION_CIPHER_KEY)).toBe(false);
    await parts.session.write(TOKENS);
    await expect(
      parts.session.allowClear(async () => {
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
    expect(await parts.session.clear('later')).toEqual({ ok: false, reason: 'not_allowed' });
  });

  it('U6-UT-06: 鍵を消せなくても、暗号の値が消えていれば ok（警告だけ）。暗号の値を消せなければ、storage_failed', async () => {
    const a = setup();
    await a.session.write(TOKENS);
    a.keyStore.failDelete();
    await a.session.allowClear(async () => {
      expect(await a.session.clear('x')).toEqual({ ok: true });
    });
    expect(a.lines.some((l) => l.includes('key_delete_failed'))).toBe(true);
    expect(a.storage.disk.file(SESSION_KEY)).toBeUndefined();

    const b = setup();
    await b.session.write(TOKENS);
    b.storage.faults.rejectRemove.add(SESSION_KEY);
    await b.session.allowClear(async () => {
      expect(await b.session.clear('x')).toEqual({ ok: false, reason: 'storage_failed' });
    });
  });

  it('U6-UT-06: 重なった「消してよい間」は、数える（片方が終わっても、もう片方の間は受け付ける）', async () => {
    const parts = setup();
    await parts.session.write(TOKENS);
    await parts.session.allowClear(async () => {
      await parts.session.allowClear(async () => undefined);
      expect((await parts.session.clear('x')).ok).toBe(true);
    });
  });
});

describe('U6 UT-08 控えから戻した形：暗号の値だけがある（鍵がない）', () => {
  it('U6-UT-08: 鍵がない状態で開くと、none（absent_key）。記録のキーは触れない。保存の値に、更新の値・アクセスの鍵の文字がそのまま出ない', async () => {
    const parts = setup();
    await parts.session.write(TOKENS);
    const raw = parts.storage.disk.file(SESSION_KEY) as string;
    expect(raw).not.toContain('ACCESS-TOKEN-aaaa');
    expect(raw).not.toContain('REFRESH-TOKEN-bbbb');
    expect(raw.length).toBeGreaterThanOrEqual(PAD_MIN_LENGTH);
    // 鍵の文字も、AsyncStorage に出ない
    const key = parts.keyStore.values.get(SESSION_CIPHER_KEY) as string;
    for (const k of Object.keys(parts.storage.disk.manifest())) expect(String(parts.storage.disk.file(k) ?? '')).not.toContain(key);

    parts.keyStore.values.clear(); // 鍵だけが戻らない
    const next = await reopened(parts);
    expect(await next.session.read()).toEqual({ status: 'none', reason: 'absent_key' });
    expect(countCalls(next.storage, 'getItem', 'nekoui.pending.v2')).toBe(0); // 記録のキーに触れない
  });

  it('U6-UT-08: 読むたびに、ログに出るのは、結果の種類と理由の種類だけ（値・鍵・しるしの文字は出ない）', async () => {
    const parts = setup();
    await parts.session.write(TOKENS);
    parts.keyStore.failGet(Object.assign(new Error('SECRET-KEY-MATERIAL'), { name: 'KeystoreSecretError' }));
    const next = await reopened(parts);
    await next.session.read();
    await next.session.read();
    expect(next.lines.join('\n')).not.toContain('SECRET-KEY-MATERIAL');
    expect(next.lines.join('\n')).not.toContain('ACCESS-TOKEN-aaaa');
    expect(next.lines.filter((l) => l.includes('session_unavailable'))).toHaveLength(1); // 続く間は 1 つ（NFR11.4）
  });
});

describe('U6 XT-09 loginRestore（C-A7）', () => {
  it('U6-XT-09: 値がなければ none。読めたら decrypted。鍵がない・壊れていて捨てたら discarded', async () => {
    const parts = setup();
    expect(parts.session.loginRestore()).toBe('none');
    await parts.session.read();
    expect(parts.session.loginRestore()).toBe('none');
    await parts.session.write(TOKENS);
    await parts.session.read();
    expect(parts.session.loginRestore()).toBe('decrypted');

    parts.keyStore.values.clear();
    const next = await reopened(parts);
    await next.session.read();
    expect(next.session.loginRestore()).toBe('discarded');
    await next.padded.whenMarksSettled();
    await next.session.read(); // 捨てたあと、値がない
    expect(next.session.loginRestore()).toBe('none');
  });

  it('U6-XT-09: 壊れた値を捨てたら discarded。unavailable は、前の値のまま変えない', async () => {
    const parts = setup();
    await parts.session.write(TOKENS);
    await parts.session.read();
    expect(parts.session.loginRestore()).toBe('decrypted');
    parts.keyStore.failGet();
    const next = await reopened(parts);
    await next.session.read(); // unavailable
    expect(next.session.loginRestore()).toBe('none'); // この起動で、まだ何も読めていない（前の値＝初めの none のまま）
    parts.keyStore.heal();
    await next.session.read();
    expect(next.session.loginRestore()).toBe('decrypted');
    parts.keyStore.failGet();
    await next.session.read(); // unavailable：decrypted のまま
    expect(next.session.loginRestore()).toBe('decrypted');
  });

  it('U6-XT-09: clear のあとは none', async () => {
    const parts = setup();
    await parts.session.write(TOKENS);
    await parts.session.read();
    await parts.session.allowClear(async () => {
      await parts.session.clear('x');
    });
    expect(parts.session.loginRestore()).toBe('none');
  });
});
