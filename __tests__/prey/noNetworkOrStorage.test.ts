/**
 * 通信・保存・設定の部品を読まないことの見張り（T-S1。SD1・NFR11.1）。
 * src/prey/ の下のすべてのファイルを読む（U8 の部品の FpsMeter.tsx だけを除く。D7）。新しいファイルは、足しても自動で範囲に入る。
 */
import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';

const PREY_DIR = join(__dirname, '../../src/prey');
const EXCLUDED = ['FpsMeter.tsx'];

/** 見張る文字（import の行に含まれる部品の名前と、呼び出し） */
const FORBIDDEN_IMPORTS = ['@supabase/', '@react-native-community/netinfo', '@react-native-async-storage/', 'settingsStore'];
const FORBIDDEN_CALLS = ['fetch(', 'XMLHttpRequest', 'WebSocket'];

/** コメントを消す。 */
function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1');
}

/** 見張る文字を含む、import・require の行と、呼び出しを数える（コメントの中は数えない）。見つけたものの文字を返す。 */
export function findForbidden(source: string): string[] {
  const code = stripComments(source);
  const found: string[] = [];
  const specifiers = [...code.matchAll(/(?:\bfrom\s*|\bimport\s*|\brequire\(\s*)['"]([^'"]+)['"]/g)].map((m) => m[1]);
  for (const spec of specifiers) for (const word of FORBIDDEN_IMPORTS) if (spec.includes(word)) found.push(`import ${spec}`);
  for (const word of FORBIDDEN_CALLS) if (code.includes(word)) found.push(word);
  return found;
}

function listFiles(dir: string, prefix = ''): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const rel = prefix === '' ? entry.name : `${prefix}/${entry.name}`;
    if (entry.isDirectory()) files.push(...listFiles(join(dir, entry.name), rel));
    else if (/\.tsx?$/.test(entry.name) && !EXCLUDED.includes(rel)) files.push(rel);
  }
  return files;
}

describe('T-S1: 通信・保存・設定を読まない (SD1, NFR11.1)', () => {
  const files = listFiles(PREY_DIR);

  it('T-S1: no file under src/prey (except FpsMeter.tsx) imports or calls network, storage or settings', () => {
    const hits = files.flatMap((f) => findForbidden(readFileSync(join(PREY_DIR, f), 'utf8')).map((h) => `${f}: ${h}`));
    expect(hits).toEqual([]);
  });

  it('T-S1: the range is every file under src/prey, including the new engine, behaviors and kinds files, and only FpsMeter.tsx is left out', () => {
    expect(files).toEqual(expect.arrayContaining(['types.ts', 'engine/world.ts', 'engine/guards.ts', 'engine/notes.ts', 'engine/drawStill.ts', 'behaviors/notes.ts', 'behaviors/modifiers.ts', 'kinds/define.ts', 'kinds/palette.ts']));
    expect(files).not.toContain('FpsMeter.tsx');
    // 別に数えた、ts・tsx のファイルの数と同じ（新しいファイルを足しても範囲に入る）
    const all = readdirSync(PREY_DIR, { recursive: true, withFileTypes: true }).filter((e) => e.isFile() && /\.tsx?$/.test(e.name));
    expect(files).toHaveLength(all.length - 1);
  });

  it.each([
    ["import { createClient } from '@supabase/supabase-js';", 'import @supabase/supabase-js'],
    ["import NetInfo from '@react-native-community/netinfo';", 'import @react-native-community/netinfo'],
    ["import AsyncStorage from '@react-native-async-storage/async-storage';", 'import @react-native-async-storage/async-storage'],
    ["import { loadSettings } from '../data/settingsStore';", 'import ../data/settingsStore'],
    ["const store = require('../../data/settingsStore');", 'import ../../data/settingsStore'],
  ])('T-S1: the counting function finds %s', (line, expected) => {
    expect(findForbidden(line)).toEqual([expected]);
  });

  it.each(['await fetch(url)', 'const x = new XMLHttpRequest();', 'const s = new WebSocket(url);'])('T-S1: the counting function finds a call: %s', (line) => {
    expect(findForbidden(line)).toHaveLength(1);
  });

  it('T-S1: the counting function does not find the words in a comment, and does not find a plain import', () => {
    const source = [
      "// import { x } from '@supabase/supabase-js'; fetch(url)",
      "/* import s from '../data/settingsStore';\n  new WebSocket(url) */",
      "import { MOTION } from './toyMotion';",
      "import type { World } from '../types';",
    ].join('\n');
    expect(findForbidden(source)).toEqual([]);
  });
});
