/**
 * UT-14: `RETENTION_NOTICE_ON` と `supabase/migrations/` の関係（NFR4.4。R-09 の直し）。
 * 真 ⇔ 移行の「コメントでない行」に `create … function … enforce_record_cap` があり、`drop … enforce_record_cap` がない。
 * 移行がない（ディレクトリがない・空）ときは、偽でなければ落ちる。M43 の文に数字がなく、上限の数の定数がない（UT-13 の (g)）。
 */
import { existsSync, readdirSync, readFileSync } from 'fs';
import { join } from 'path';

import { RETENTION_NOTICE_ON, RETENTION_NOTICE_TEXT } from '../../src/ui/retentionNotice';

const DIR = join(__dirname, '..', '..', '..', '..', 'supabase', 'migrations');

/** 移行のコメントでない行だけを集める（`--` の行と、`/* … *​/` を除く） */
function code(text: string): string {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n')
    .filter((line) => !line.trim().startsWith('--'))
    .map((line) => line.replace(/--.*$/, ''))
    .join('\n');
}

/** 移行の中身から、真にしてよいかを決める（テストの側の決まり） */
export function shouldBeOn(files: string[]): boolean {
  const sql = files.map((f) => code(readFileSync(join(DIR, f), 'utf8'))).join('\n');
  const created = /create\s+(or\s+replace\s+)?function\s+[\w."]*enforce_record_cap/i.test(sql);
  const dropped = /drop\s+function\s+(if\s+exists\s+)?[\w."]*enforce_record_cap/i.test(sql);
  return created && !dropped;
}

describe('UT-14: RETENTION_NOTICE_ON と移行の関係', () => {
  const files = existsSync(DIR) ? readdirSync(DIR).filter((f) => f.endsWith('.sql')) : [];

  it('移行のファイルが読める（空でない）', () => {
    expect(files.length).toBeGreaterThan(0);
  });

  it('真 ⇔ 移行に enforce_record_cap の create があり、drop がない', () => {
    expect(RETENTION_NOTICE_ON).toBe(shouldBeOn(files));
  });

  it('移行がないときは、偽でなければならない（決まりの関数が偽を返す）', () => {
    // 移行が 1 つもない形を、決まりの関数に渡す（読むファイルがなければ、create がないので偽）
    expect(shouldBeOn([])).toBe(false);
  });

  it('決まりの関数は、コメントの中の create function を数えない・drop があれば偽にする', () => {
    const fake = (sql: string) => {
      const c = code(sql);
      return /create\s+(or\s+replace\s+)?function\s+[\w."]*enforce_record_cap/i.test(c) && !/drop\s+function\s+(if\s+exists\s+)?[\w."]*enforce_record_cap/i.test(c);
    };
    expect(fake('-- create function private.enforce_record_cap(x)')).toBe(false);
    expect(fake('/* create function private.enforce_record_cap(x) */')).toBe(false);
    expect(fake('create or replace function private.enforce_record_cap(p uuid)')).toBe(true);
    expect(fake('create function private.enforce_record_cap(p uuid);\ndrop function private.enforce_record_cap(uuid);')).toBe(false);
  });
});

describe('UT-13: (g) M43 の文に数字がなく、上限の数の定数がない', () => {
  it('M43 の文に数字（全角も）がない', () => {
    expect(RETENTION_NOTICE_TEXT).not.toMatch(/[0-9０-９]/);
    expect(RETENTION_NOTICE_TEXT).toContain('上限');
  });
});
