/**
 * 1.0.0（U1）の検査：アカウントの切り替えの識別子が、コードにも試験にも、1 つも残っていない（BR1.1・BR1.4・FR1.3）。
 * 探すのは、識別子 `switchAccount`・`same_account`・`switchButton`・M65〜M68・操作の種類としての `'switch'`。語（「切り替え」）では見ない（言い回しは、人が目で確かめる）。
 * 見る所は、`functional-spec.md` の 2.1 の「検査（BR1.4）の見方」：`src/account/`・`src/shell/`・`src/state/`・`src/ui/AccountSection.tsx`・`src/screens/SettingsScreen.tsx`・
 * `__tests__/account/`・`__tests__/shell/`・`__tests__/state/`・`__tests__/screens/`・`__tests__/helpers/`。
 * 除く所：`accessibilityRole` の `'switch'`（カメラの ON / OFF の行。`getByRole('switch')` を含む）・JS の `switch` 構文（引用符の `'switch'` ではない）・この検査のファイル自身。
 * 検査が空振りしないよう、先に「見つけるべき形を、見つける」ことを確かめる（見本の行で、見つかる・見つからない）。
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(__dirname, '..', '..');
const SELF = path.join('__tests__', 'account', 'noSwitchAccount.test.ts');

const DIRS = [
  'src/account',
  'src/shell',
  'src/state',
  '__tests__/account',
  '__tests__/shell',
  '__tests__/state',
  '__tests__/screens',
  '__tests__/helpers',
];
const FILES = ['src/ui/AccountSection.tsx', 'src/screens/SettingsScreen.tsx'];

const WORD_PATTERNS: readonly RegExp[] = [/\bswitchAccount\b/, /\bsame_account\b/, /\bswitchButton\b/, /\bM6[5-8]\b/];
const KIND_PATTERN = /(['"])switch\1/;
const ROLE_LINE = /accessibilityRole|ByRole\(/;

/** 1 行に、切り替えの識別子があるか。あれば、見つかった種類の名前（値でなく、種類）を返す */
export function findSwitchIdentifier(line: string): string | undefined {
  for (const pattern of WORD_PATTERNS) {
    if (pattern.test(line)) return pattern.source;
  }
  if (KIND_PATTERN.test(line) && !ROLE_LINE.test(line)) return 'operation-kind';
  return undefined;
}

function listFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
    const rel = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...listFiles(rel));
    else if (/\.(ts|tsx)$/.test(entry.name)) out.push(rel);
  }
  return out;
}

function scanTargets(): string[] {
  return [...DIRS.flatMap(listFiles), ...FILES].filter((file) => file !== SELF);
}

describe('1.0.0 U1 BR1.4: 切り替えの識別子が、残っていない', () => {
  it('検査の道具が効く：見つけるべき形は見つかり、残してよい形は見つからない', () => {
    expect(findSwitchIdentifier('  switchAccount(provider: Provider): Promise<void>;')).toBeDefined();
    expect(findSwitchIdentifier("const notices = ['none', 'same_account'];")).toBeDefined();
    expect(findSwitchIdentifier('  switchButton: "x",')).toBeDefined();
    expect(findSwitchIdentifier("  M66: 'x',")).toBeDefined();
    expect(findSwitchIdentifier("type K = 'logout' | 'switch';")).toBeDefined();
    expect(findSwitchIdentifier("rig.account.nextResult('switch', result);")).toBeDefined();
    // 残してよい形
    expect(findSwitchIdentifier("expect(node.props.accessibilityRole).toBe('switch');")).toBeUndefined();
    expect(findSwitchIdentifier("screen.getByRole('switch', { name: 'カメラ' })")).toBeUndefined();
    expect(findSwitchIdentifier('  switch (ensured.type) {')).toBeUndefined();
    expect(findSwitchIdentifier("  M64: 'x', M69: 'y', M70: 'z'")).toBeUndefined();
  });

  it('見る所の全部で、切り替えの識別子が 1 つもない。見るファイルの数が 0 でない（見つからないのに通る検査にしない）', () => {
    const targets = scanTargets();
    expect(targets.length).toBeGreaterThan(50); // 先に「見るファイルがある」を見る
    const hits: string[] = [];
    for (const file of targets) {
      const lines = fs.readFileSync(path.join(ROOT, file), 'utf8').split('\n');
      lines.forEach((line, index) => {
        const found = findSwitchIdentifier(line);
        if (found !== undefined) hits.push(`${file}:${index + 1} (${found})`);
      });
    }
    expect(hits).toEqual([]);
  });

  it('操作の窓口の型に、切り替えの口がない（`AccountService`・`AccountCore`・controller の型の宣言ファイル）', () => {
    for (const file of ['src/account/accountTypes.ts', 'src/account/accountService.ts', 'src/state/appController.ts', 'src/state/AppStateProvider.tsx']) {
      const text = fs.readFileSync(path.join(ROOT, file), 'utf8');
      expect({ file, hit: /switchAccount/.test(text) }).toEqual({ file, hit: false });
    }
  });
});
