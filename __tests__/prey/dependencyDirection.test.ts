/**
 * 部品の使う向きの見張り（BR7.2）。
 * PreyEngine → PreyCatalog → PreyRenderers → PreyMotions → PreyTypes の 1 方向で、逆向きと輪がないことを、
 * src/prey/ の下のファイルを読んで数える。PreyEngine などは、設定（src/data）も画面の部品（src/ui）も読まない。
 *
 * 層（上のものは、下のものを読んでよい。下のものは、上のものを読まない）：
 *   0 PreyTypes（types.ts）／1 PreyMotions（behaviors/）／2 PreyRenderers（render/）／
 *   3 PreyCatalog（kinds/・mix.ts。mix.ts は種類の一覧から数を決める、U3 に渡す関数）／4 PreyEngine（engine/・boredom.ts・measureCondition.ts）
 * FpsMeter.tsx は U8 の部品なので、見る範囲から除く（D7。ほかのファイルは、新しく足しても自動で入る）。
 */
import { readdirSync, readFileSync } from 'fs';
import { join, posix } from 'path';

const PREY_DIR = join(__dirname, '../../src/prey');
const EXCLUDED = ['FpsMeter.tsx'];

/** src/prey からの相対パス（posix）を、層の番号にする。どの層でもなければ null。 */
export function layerOf(file: string): number | null {
  // sounds.ts は、用意した音の一覧（0.4.0 U10）。型だけを読み、種類の定義（kinds/）・鳴らす部品（ui/）が引く。型と同じ最下層に置く
  if (file === 'types.ts' || file === 'sounds.ts') return 0;
  if (file.startsWith('behaviors/')) return 1;
  if (file.startsWith('render/')) return 2;
  if (file.startsWith('kinds/') || file === 'mix.ts') return 3;
  // measureCondition.ts は、種類の一覧（kinds/）から出し方を作って、遊びの画面（ui）に渡す、測りの条件（U2）。世界の側（4）に置く
  if (file.startsWith('engine/') || file === 'boredom.ts' || file === 'measureCondition.ts') return 4;
  return null;
}

/** コメントを消す（コメントの中の import の文を、読まないため）。 */
function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1');
}

/** import・export ... from・require・import() の読み込み先の文字を、全部取り出す。 */
export function importsOf(source: string): string[] {
  const code = stripComments(source);
  const patterns = [
    /\b(?:import|export)\b[^'"`;]*?\bfrom\s*['"]([^'"]+)['"]/g,
    /\bimport\s*['"]([^'"]+)['"]/g,
    /\brequire\(\s*['"]([^'"]+)['"]\s*\)/g,
    /\bimport\(\s*['"]([^'"]+)['"]\s*\)/g,
  ];
  const found: string[] = [];
  for (const pattern of patterns) {
    for (const m of code.matchAll(pattern)) found.push(m[1]);
  }
  return found;
}

/** 読み込み先を、src/prey の中のファイル（相対パス）にする。中のファイルでなければ null。 */
function resolveInside(importer: string, spec: string, files: readonly string[]): string | null {
  if (!spec.startsWith('.')) return null;
  const target = posix.normalize(posix.join(posix.dirname(importer), spec));
  if (target.startsWith('..')) return null;
  const candidates = [target, `${target}.ts`, `${target}.tsx`, `${target}/index.ts`, `${target}/index.tsx`];
  return candidates.find((c) => files.includes(c)) ?? null;
}

/** src/prey の外を読んでいるとき、src の下の何を読んでいるか（'ui'・'data'・...）。外でなければ null。 */
function outsideDir(importer: string, spec: string): string | null {
  if (!spec.startsWith('.')) return null;
  const target = posix.normalize(posix.join(posix.dirname(importer), spec));
  const m = /^\.\.\/([^/]+)/.exec(target);
  return m ? m[1] : null;
}

export type Findings = { unclassified: string[]; upward: string[]; forbidden: string[]; cycles: string[] };

/** ファイル（相対パス → 中身）の向きを調べて、決まりに合わないものを返す。 */
export function checkDirection(sources: Readonly<Record<string, string>>): Findings {
  const files = Object.keys(sources);
  const findings: Findings = { unclassified: [], upward: [], forbidden: [], cycles: [] };
  const graph = new Map<string, string[]>();
  for (const file of files) {
    const from = layerOf(file);
    if (from === null) findings.unclassified.push(file);
    const edges: string[] = [];
    for (const spec of importsOf(sources[file])) {
      const outside = outsideDir(file, spec);
      if (outside === 'ui' || outside === 'data') findings.forbidden.push(`${file} -> ${spec}`);
      const inside = resolveInside(file, spec, files);
      if (inside === null) continue;
      edges.push(inside);
      const to = layerOf(inside);
      if (from !== null && (to === null || to > from)) findings.upward.push(`${file} -> ${inside}`);
    }
    graph.set(file, edges);
  }
  findings.cycles = findCycles(graph);
  return findings;
}

/** 輪（A → B → A）を見つけて、輪の道を文字にして返す。 */
function findCycles(graph: ReadonlyMap<string, readonly string[]>): string[] {
  const cycles: string[] = [];
  const state = new Map<string, 'visiting' | 'done'>();
  const stack: string[] = [];
  const visit = (node: string): void => {
    if (state.get(node) === 'done') return;
    if (state.get(node) === 'visiting') {
      cycles.push([...stack.slice(stack.indexOf(node)), node].join(' -> '));
      return;
    }
    state.set(node, 'visiting');
    stack.push(node);
    for (const next of graph.get(node) ?? []) visit(next);
    stack.pop();
    state.set(node, 'done');
  };
  for (const node of graph.keys()) visit(node);
  return cycles;
}

function readPreySources(dir = PREY_DIR, prefix = ''): Record<string, string> {
  const result: Record<string, string> = {};
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const rel = prefix === '' ? entry.name : `${prefix}/${entry.name}`;
    if (entry.isDirectory()) Object.assign(result, readPreySources(join(dir, entry.name), rel));
    else if (/\.tsx?$/.test(entry.name) && !EXCLUDED.includes(rel)) result[rel] = readFileSync(join(dir, entry.name), 'utf8');
  }
  return result;
}

describe('BR7.2: 部品の使う向きは 1 方向', () => {
  const sources = readPreySources();
  const findings = checkDirection(sources);

  it('BR7.2: src/prey の下の全ファイルがどれかの層に入り、上の層を読むファイルがない', () => {
    expect(Object.keys(sources).length).toBeGreaterThan(20);
    expect(findings.unclassified).toEqual([]);
    expect(findings.upward).toEqual([]);
  });

  it('BR7.2: どの部品も、設定（src/data）と画面の部品（src/ui）を読まない', () => {
    expect(findings.forbidden).toEqual([]);
  });

  it('BR7.2: ファイルの読み合いに輪がない', () => {
    expect(findings.cycles).toEqual([]);
  });

  it('BR7.2: 数える関数は、逆向き・外・輪を見つけ、正しい向き・コメント・外部の部品は見つけない', () => {
    // 見つける例：動き（層 1）が描き方（層 2）を読む／描き方が種類の一覧を読む／engine が ui を読む／輪
    const bad = checkDirection({
      'types.ts': '',
      'behaviors/a.ts': "import { b } from '../render/b';",
      'render/b.ts': "import { PREY_KINDS } from '../kinds';",
      'kinds/index.ts': "import { colors } from '../../ui/theme';\nconst s = require('../../data/settingsStore');",
      'engine/x.ts': "import { y } from './y';",
      'engine/y.ts': "export { x } from './x';",
      'unknown/z.ts': '',
    });
    expect(bad.upward).toEqual(['behaviors/a.ts -> render/b.ts', 'render/b.ts -> kinds/index.ts']);
    expect(bad.forbidden).toEqual(['kinds/index.ts -> ../../ui/theme', 'kinds/index.ts -> ../../data/settingsStore']);
    expect(bad.cycles).toEqual(['engine/x.ts -> engine/y.ts -> engine/x.ts']);
    expect(bad.unclassified).toEqual(['unknown/z.ts']);

    // 見つけない例：下の層を読む・複数行の import・type import・コメントの中の import・外部の部品・assets
    const good = checkDirection({
      'types.ts': "import type { SkCanvas } from '@shopify/react-native-skia';",
      'behaviors/a.ts': "import type { Vec } from '../types';",
      'render/b.ts': "import {\n  a,\n  b,\n} from '../behaviors/a';\nimport type { Vec } from '../types';",
      'kinds/index.ts': "// import { z } from '../engine/world';\n/* import { z } from '../../ui/theme'; */\nimport { r } from '../render/b';\nconst w = require('../../../assets/sounds/a.wav');",
      'engine/world.ts': "import { k } from '../kinds';\nimport { n } from '../mix';",
      'mix.ts': "import { k } from './kinds';",
    });
    expect(good).toEqual({ unclassified: [], upward: [], forbidden: [], cycles: [] });
  });
});
