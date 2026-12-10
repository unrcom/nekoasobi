/**
 * U9 UT-01（ソースを調べる。SD1・SD6・NFR3.1・NFR11.1）：U9 のファイルの `import` が、読み込んでよいものの一覧の中にあるか・禁じた語がないか・
 * `console.warn`/`console.error` を呼ぶのはログの出し口 1 か所だけか。調べるファイルの一覧が空でないことも確かめる（見落とし防止）。
 */
import { existsSync, readdirSync, readFileSync } from 'fs';
import { join, normalize, relative } from 'path';

const ROOT = join(__dirname, '../../..');

/** U9 のファイル（`src/preySetup/` の全部と、U9 の画面・部品・道） */
const FILES: string[] = [
  ...readdirSync(join(ROOT, 'src/preySetup')).map((f) => `src/preySetup/${f}`),
  'src/ui/PreyPreview.tsx',
  'src/ui/PreviewFpsMeter.tsx',
  // 0.4.0 U3 の新しい部品（NFR6.1：通信・保存の部品を読まない見張りに入れる）
  'src/ui/ReasonButton.tsx',
  'src/ui/PreyStill.tsx',
  'src/ui/PreyKindPicker.tsx',
  'src/ui/PreyStepCard.tsx',
  'src/screens/PreyOrderScreen.tsx',
  'src/screens/PreySettingsScreen.tsx',
  'app/prey/index.tsx',
  'app/prey/[kind].tsx',
];

/** 外の部品（SD1 の表の 1 行目）。`src` の外の名前は、これだけ */
const PACKAGES = new Set(['react', 'react-native', 'react-native-reanimated', 'react-native-worklets', '@shopify/react-native-skia', 'react-native-safe-area-context', 'expo-router']);

/** 読み込んでよい、このアプリの中のもの（`src` からの道の頭）。U7 の UiKit・AppState の読み口・U3・U1・U2・U9 自身・`FpsMeter` の数える関数 */
const ALLOWED_PREFIXES = [
  'src/preySetup/',
  'src/prey/engine/',
  'src/prey/kinds',
  'src/prey/sounds', // 0.4.0 U10：用意した音の一覧（名前を引く）。音のファイルは持つが、通信・保存の部品ではない
  'src/prey/types',
  'src/prey/FpsMeter',
  'src/settings',
  'src/state/AppStateProvider',
  'src/shell/screenTexts',
  'src/ui/choices', // 0.4.0 U10：「音」の行の選択肢（Segmented。S9 と同じ部品）
  'src/ui/controls',
  'src/ui/hooks',
  'src/ui/layout',
  'src/ui/theme',
  'src/ui/Stepper',
  'src/ui/ValueSlider',
  'src/ui/announcer',
  'src/ui/PreyPreview',
  'src/ui/PreviewFpsMeter',
  'src/ui/useSoundPreview', // 0.4.0 U10：S8 の試し鳴らし（音の部品 expo-audio は、この部品の中だけ。S8 の画面は読まない）
  'src/ui/ReasonButton',
  'src/ui/PreyStill',
  'src/ui/PreyKindPicker',
  'src/ui/PreyStepCard',
  'src/screens/PreyOrderScreen',
  'src/screens/PreySettingsScreen',
];

const FORBIDDEN = ['supabase', 'RecordSync', 'AccountService', 'EXPO_PUBLIC', 'process.env', 'fetch(', 'XMLHttpRequest', 'WebSocket', 'expo-secure-store', 'AsyncStorage', 'useAccount'];

const importsOf = (source: string): string[] => {
  const found: string[] = [];
  for (const m of source.matchAll(/(?:^|\n)\s*(?:import|export)\s[^;]*?from\s+['"]([^'"]+)['"]/g)) found.push(m[1]);
  for (const m of source.matchAll(/(?:^|[^\w.])(?:require|import)\(\s*['"]([^'"]+)['"]\s*\)/g)) found.push(m[1]);
  return found;
};

const resolveFromRoot = (file: string, spec: string): string => relative(ROOT, normalize(join(ROOT, file, '..', spec))).split('\\').join('/');

describe('U9 UT-01: ソースを調べる（読み込んでよいものの一覧・禁じた語）', () => {
  it('U9 UT-01: 調べるファイルの一覧が空でなく、どれも実在する（見落とし防止）', () => {
    expect(FILES.length).toBeGreaterThanOrEqual(15);
    for (const f of FILES) expect({ f, exists: existsSync(join(ROOT, f)) }).toEqual({ f, exists: true });
  });

  it('U9 UT-01: どのファイルの import も、SD1 の一覧の中にある（外の部品は 7 つだけ。中のものは一覧の頭のどれか）', () => {
    let imports = 0;
    for (const file of FILES) {
      const source = readFileSync(join(ROOT, file), 'utf8');
      for (const spec of importsOf(source)) {
        imports += 1;
        if (spec.startsWith('.')) {
          const target = resolveFromRoot(file, spec);
          const ok = ALLOWED_PREFIXES.some((p) => target.startsWith(p));
          expect({ file, spec, target, ok }).toMatchObject({ ok: true });
        } else {
          expect({ file, spec, ok: PACKAGES.has(spec) }).toMatchObject({ ok: true });
        }
      }
    }
    expect(imports).toBeGreaterThan(50);
  });

  it('U9 UT-01: 禁じた語（記録・サーバー・鍵・保存の部品）が、どのファイルにもない', () => {
    for (const file of FILES) {
      const source = readFileSync(join(ROOT, file), 'utf8');
      for (const word of FORBIDDEN) expect({ file, word, hit: source.includes(word) }).toMatchObject({ hit: false });
    }
  });

  it('U9 UT-01: console.warn・console.error を呼ぶのは、ログの出し口（setupLog.ts）の 1 か所だけ。console.log はコマ数の測りの出し口の 1 か所だけ', () => {
    const hits = { warnError: [] as string[], log: [] as string[] };
    for (const file of FILES) {
      const source = readFileSync(join(ROOT, file), 'utf8');
      if (/console\.(warn|error)\(/.test(source)) hits.warnError.push(file);
      if (/console\.log\(/.test(source)) hits.log.push(file);
    }
    expect(hits.warnError).toEqual(['src/preySetup/setupLog.ts']);
    expect(hits.log).toEqual(['src/ui/PreviewFpsMeter.tsx']);
  });

  it('U9 UT-01: U9 の画面は、AppState の読み口のうち usePlay・useScreen だけを読む（useAccount・usePorts を読まない）', () => {
    for (const file of FILES.filter((f) => f.startsWith('src/screens/'))) {
      const source = readFileSync(join(ROOT, file), 'utf8');
      expect(source).toMatch(/usePlay/);
      expect(source).not.toMatch(/useAccount|usePorts/);
    }
  });

  it('U9 UT-01: 保存の関数（saveSettings・createSettingsStore）を、U9 のファイルは呼ばない（保存は updateSettings だけ）', () => {
    for (const file of FILES) {
      const source = readFileSync(join(ROOT, file), 'utf8');
      expect(source).not.toMatch(/saveSettings|createSettingsStore|loadSettings/);
    }
  });
});

describe('U9 UT-02: 道のファイルの確かめ（コードの確かめ）', () => {
  it('U9 UT-02: S7・S8 の道のファイルは、画面を出すだけ（約束の道 /prey・/prey/[kind]）。守る組の外に、道を足していない', () => {
    expect(readFileSync(join(ROOT, 'app/prey/index.tsx'), 'utf8')).toContain('PreyOrderScreen'); // v0.4.0 U3：S7 は「獲物の順番」の画面
    expect(readFileSync(join(ROOT, 'app/prey/index.tsx'), 'utf8')).not.toContain('PreySelectScreen');
    expect(readFileSync(join(ROOT, 'app/prey/[kind].tsx'), 'utf8')).toContain('PreySettingsScreen');
    // 住所の振り分けは RootNavigator だけ（S0 を終えた人だけの組。`rootNavigator.test.tsx` の U9 UT-02 が、本物の expo-router で確かめる）
    for (const f of ['app/prey/index.tsx', 'app/prey/[kind].tsx']) expect(readFileSync(join(ROOT, f), 'utf8')).not.toMatch(/Redirect|router\./);
  });
});
