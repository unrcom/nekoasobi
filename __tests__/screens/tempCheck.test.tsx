/**
 * 確かめ画面（`app/temp-check.tsx`）の、危ない部分の分け方（1.0.0 の U1。FR4.1・BR3.1〜BR3.3・NFR4.4）。このファイルは、配るビルド（`archive`・`--probe` なしの `device`。`__DEV__` も診断の印も偽）と、
 * ソースの置き方・条件の形。開発用は `tempCheckDev.test.tsx`、診断ありは `tempCheckProbe.test.tsx`（組ごとにファイルを分ける理由は `__tests__/helpers/tempCheckBuild.tsx`）。
 * これは、条件が正しく働くことの確かめ。成果物（Metro・Hermes の出力）に、分けたファイルが入らないことは、ここでは確かめたことにしない
 * （`scripts/check-no-temp-danger.mjs --artifact` と、本人が打つ本物のビルド。`code-summary.md` の「Metro の `require`」）。
 */
import { readdirSync, readFileSync } from 'fs';
import { join, relative } from 'path';

import { defineTempCheckBuildTests, MARKER_IDS, setBuild } from '../helpers/tempCheckBuild';

jest.mock('expo-router', () => require('../helpers/routerMock'));
jest.mock('../../src/state/AppStateProvider', () => ({ useAccount: () => ({ account: { phase: 'anonymous' }, loginRestore: 'none' }) }));
jest.mock('expo-secure-store', () => ({
  AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 1,
  getItemAsync: jest.fn(async () => null),
  setItemAsync: jest.fn(async () => undefined),
  deleteItemAsync: jest.fn(async () => undefined),
}));

const ROOT = join(__dirname, '..', '..');

setBuild('配る物');
defineTempCheckBuildTests('配る物');

describe('1.0.0 U1 BR3.1: ソースの置き方と、条件の形', () => {
  const text = (file: string) => readFileSync(join(ROOT, file), 'utf8');
  const CONDITION = /(__DEV__\s*\|\|\s*process\.env\.EXPO_PUBLIC_ORIENTATION_PROBE\s*===\s*'1')\s*\?\s*require\('\.\.\/src\/dev\/TempCheckDanger'\)/;

  it('`app/temp-check.tsx` は、危ない部分の部品（src/dev）を、型の import か、条件つきの require でしか読まない。require は 1 か所で、`__DEV__` と診断の印の条件の中にある', () => {
    const source = text('app/temp-check.tsx');
    const imports = [...source.matchAll(/^import\s+(type\s+)?[^;]*from\s+'([^']*src\/dev\/[^']*)'/gm)];
    expect(imports.length).toBeGreaterThan(0); // 先に「型の import がある」を見る
    for (const m of imports) expect({ spec: m[2], typeOnly: Boolean(m[1]) }).toMatchObject({ typeOnly: true });
    const requires = [...source.matchAll(/require\('([^']*src\/dev\/[^']*)'\)/g)];
    expect(requires).toHaveLength(1);
    expect(source).toMatch(CONDITION);
  });

  it('条件の式は、診断の印が「1」のときだけ真：`__DEV__` が偽で、印が 0・空・true・別の語・「 1」・値なしのときは偽。`__DEV__` が真なら、印によらず真', () => {
    const expression = text('app/temp-check.tsx').match(CONDITION)?.[1];
    expect(expression).toBeDefined();
    const evaluate = (dev: boolean, probe: string | undefined) =>
      new Function('__DEV__', 'process', `return Boolean(${expression});`)(dev, { env: { EXPO_PUBLIC_ORIENTATION_PROBE: probe } }) as boolean;
    expect(evaluate(false, '1')).toBe(true); // 診断あり
    expect(evaluate(true, undefined)).toBe(true); // 開発用
    expect(evaluate(true, '1')).toBe(true);
    for (const probe of ['0', '', 'true', 'yes', ' 1', '11', undefined]) expect({ probe, shown: evaluate(false, probe) }).toEqual({ probe, shown: false });
  });

  it('残る側（app/temp-check.tsx）に、書き込み・削除の呼び出しと、u6check の鍵の名前と、プロジェクト名の表示と、目印がない', () => {
    const source = text('app/temp-check.tsx');
    for (const pattern of [/setItem/, /removeItem/, /multiRemove/, /keyStore\.delete/, /ensureMarkKey/, /saveSettings/, /padded\./, /u6check\./, /projectRef/, /EXPO_PUBLIC_SUPABASE_URL/, /tc-danger/]) {
      expect({ pattern: String(pattern), hit: pattern.test(source) }).toEqual({ pattern: String(pattern), hit: false });
    }
  });

  it('危ない部品の目印（5 つ）は、分けたファイルにあり、`app/temp-check.tsx` にない。英数字・`-`・`/` だけ。どの目印も、ほかの目印の前の部分ではない', () => {
    const danger = text('src/dev/TempCheckDanger.tsx');
    expect(MARKER_IDS).toHaveLength(5);
    for (const marker of MARKER_IDS) {
      expect({ marker, inDanger: danger.includes(`testID="${marker}"`) }).toEqual({ marker, inDanger: true });
      expect(/^[A-Za-z0-9/-]+$/.test(marker)).toBe(true);
    }
    for (const a of MARKER_IDS) for (const b of MARKER_IDS) if (a !== b) expect({ a, b, prefix: b.startsWith(a) || b.includes(a) }).toEqual({ a, b, prefix: false });
  });

  it('u6check の鍵の名前は、分けたファイルにだけある（src と app の中）。src/dev を読むのは、app/temp-check.tsx だけ（遊びの画面・獲物・音から、import がない。NFR8.1）', () => {
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const entry of readdirSync(join(ROOT, dir), { withFileTypes: true })) {
        const rel = join(dir, entry.name);
        if (entry.isDirectory()) walk(rel);
        else if (/\.(ts|tsx)$/.test(entry.name)) files.push(rel);
      }
    };
    walk('src');
    walk('app');
    const withU6 = files.filter((f) => /u6check\./.test(readFileSync(join(ROOT, f), 'utf8')));
    expect(withU6.map((f) => relative(ROOT, f))).toEqual([join('src', 'dev', 'TempCheckDanger.tsx')]);
    const readers = files.filter((f) => !f.startsWith(join('src', 'dev')) && /from\s+'[^']*\/dev\/|require\('[^']*\/dev\//.test(readFileSync(join(ROOT, f), 'utf8')));
    expect(readers).toEqual([join('app', 'temp-check.tsx')]);
  });
});
