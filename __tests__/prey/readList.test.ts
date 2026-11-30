/**
 * T-N11：読み込みの一覧（NFR8.1）・色の文字（NFR9.2）・名前の文字（BR6.2）。U2 が足したファイルを、数え方の関数で見張る。
 * 数え方の関数は、一覧にない読み込み・色の文字・名前の文字を含む例を渡すと見つけ、コメントの中の文字は見つけない。
 */
import { readFileSync } from 'fs';
import { join } from 'path';

const ROOT = join(__dirname, '..', '..', 'src', 'prey');

/** U2 が足した（作った）ファイル。 */
const U2_FILES = [
  'behaviors/ball.ts',
  'behaviors/kedama.ts',
  'behaviors/peek.ts',
  'behaviors/dash.ts',
  'behaviors/safe.ts',
  'behaviors/peekGeometry.ts',
  'render/ball.ts',
  'render/kedama.ts',
  'kinds/ball.ts',
  'kinds/kedama.ts',
  'kinds/modifierUses.ts',
  'kinds/noteLabels.ts',
  'measureCondition.ts',
];

/** 読み込んでよい相手（NFR8.1）：アニメーション・worklet・Skia・音（型）と、src/prey/ の中の相対の道だけ。 */
const ALLOWED = [/^\.{1,2}\//, /^react-native-reanimated$/, /^react-native-worklets$/, /^@shopify\/react-native-skia$/, /^expo-audio$/];

/** コメント（// と /* *\/）を取り除く。 */
export function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
}

/** import の相手の名前（import ... from '○○' と import '○○'）。コメントの中は数えない。 */
export function importSpecifiers(source: string): string[] {
  const code = stripComments(source);
  const out: string[] = [];
  for (const m of code.matchAll(/^\s*import\s+(?:[^'"]*?\s+from\s+)?['"]([^'"]+)['"]/gm)) out.push(m[1]);
  for (const m of code.matchAll(/\brequire\(\s*['"]([^'"]+)['"]\s*\)/g)) out.push(m[1]);
  return out;
}

/** 一覧にない読み込み。 */
export function disallowedImports(source: string): string[] {
  return importSpecifiers(source).filter((s) => !ALLOWED.some((re) => re.test(s)) && !s.endsWith('.wav'));
}

/** 色の文字（#RGB・#RRGGBB・rgb()・hsl() の形）。コメントの中は数えない。 */
export function colorLiterals(source: string): string[] {
  return [...stripComments(source).matchAll(/#[0-9A-Fa-f]{3,8}\b|\brgba?\(|\bhsla?\(/g)].map((m) => m[0]);
}

/** 名前の文字（BR6.2）。コメントの中は数えない。 */
export function nameLiterals(source: string, names: readonly string[]): string[] {
  const code = stripComments(source);
  return names.filter((n) => code.includes(n));
}

const read = (file: string): string => readFileSync(join(ROOT, file), 'utf8');

describe('T-N11: 数え方の関数（見つけることと、見つけないこと）', () => {
  it('T-N11: 一覧にない読み込みを見つける。一覧にある読み込みと、コメントの中の読み込みは見つけない', () => {
    const bad = `import { a } from '@supabase/supabase-js';\nimport b from "react-native";\nconst c = require('axios');\n`;
    expect(disallowedImports(bad)).toEqual(['@supabase/supabase-js', 'react-native', 'axios']);
    const good = `import { x } from './safe';\nimport type { Y } from '../types';\nimport { Skia } from '@shopify/react-native-skia';\n// import z from 'axios';\n/* import w from 'fs'; */\n`;
    expect(disallowedImports(good)).toEqual([]);
  });

  it('T-N11: 色の文字を見つける。コメントの中の色は見つけない', () => {
    expect(colorLiterals(`const c = '#111111'; const d = 'rgba(0,0,0,1)'; const e = "#fff";`)).toEqual(['#111111', 'rgba(', '#fff']);
    expect(colorLiterals(`// 色は #F5F5F5\n/* #111111 */\nconst n = 3;`)).toEqual([]);
  });

  it('T-N11: 名前の文字を見つける。コメントの中の名前は見つけない', () => {
    expect(nameLiterals(`const label = 'けだま';`, ['けだま', 'はねるボール'])).toEqual(['けだま']);
    expect(nameLiterals(`// けだまの動き\n/* はねるボール */\nconst id = 'kedama';`, ['けだま', 'はねるボール'])).toEqual([]);
  });
});

describe('T-N11: U2 が足したファイル（NFR8.1・NFR9.2・BR6.2）', () => {
  it.each(U2_FILES)('T-N11: %s は、一覧にある読み込みだけ', (file) => {
    expect(disallowedImports(read(file))).toEqual([]);
  });

  it.each(U2_FILES)('T-N11: %s に、色の文字がない（色は U1 の DrawContext から引く）', (file) => {
    expect(colorLiterals(read(file))).toEqual([]);
  });

  it('T-N11: 名前（はねるボール・けだま）は、種類の定義（kinds/ball.ts・kinds/kedama.ts）の name だけに書く', () => {
    const names = ['はねるボール', 'けだま'];
    for (const file of U2_FILES) {
      if (file === 'kinds/ball.ts' || file === 'kinds/kedama.ts') continue;
      expect([file, nameLiterals(read(file), names)]).toEqual([file, []]);
    }
    expect(nameLiterals(read('kinds/ball.ts'), names)).toEqual(['はねるボール']);
    expect(nameLiterals(read('kinds/kedama.ts'), names)).toEqual(['けだま']);
  });

  it('T-N11: U2 は通信・保存を読まない（fetch・AsyncStorage・supabase・netinfo が、コードの中にない）', () => {
    for (const file of U2_FILES) {
      const code = stripComments(read(file));
      expect([file, /\bfetch\(|AsyncStorage|supabase|netinfo|XMLHttpRequest|WebSocket/.test(code)]).toEqual([file, false]);
    }
  });
});
