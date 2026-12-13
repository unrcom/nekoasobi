/**
 * 1.0.0（U1。TD-U1-8・NFR5.1 の一部）：「条件が偽の `require` の先のファイルが、配るビルドの JS から落ちるか」を、**静的に**確かめる。
 * Metro が使う変換器（babel-preset-expo の環境変数・`__DEV__` の置き換え → `metro-transform-plugins` の置き換えと、偽の分かれ道を消す変換）を、`app/temp-check.tsx` のソースに、
 * 同じ順で当てる（`metro-transform-worker` の `transformJS`：置き換え → 偽の分かれ道を消す → 読み込む先を集める）。
 * これは、変換器を、ソースに当てた結果であって、本物のビルド（Release の `xcodebuild`・Hermes の出力）ではない。本物の成果物での確かめは、本人が打つビルドと
 * `scripts/check-no-temp-danger.mjs --artifact`（NFR5.1。Step 17）。ここが通っても、「確かめた」とは言わない（`code-summary.md` の「Metro の `require`」）。
 */
import * as babel from '@babel/core';
import * as fs from 'fs';
import * as path from 'path';

const ROOT = path.resolve(__dirname, '../..');
const FILE = path.join(ROOT, 'app', 'temp-check.tsx');
const PROBE = 'EXPO_PUBLIC_ORIENTATION_PROBE';

type Plugins = { inlinePlugin: babel.PluginItem; constantFoldingPlugin: babel.PluginItem };

/** Metro と同じ順の変換を当てた結果の JS の文字列 */
function transformLikeMetro(options: { dev: boolean; probe: string | undefined }): string {
  const saved = process.env[PROBE];
  if (options.probe === undefined) delete process.env[PROBE];
  else process.env[PROBE] = options.probe;
  try {
    const metro = require('metro-transform-plugins') as Plugins;
    const first = babel.transformSync(fs.readFileSync(FILE, 'utf8'), {
      filename: FILE,
      babelrc: false,
      configFile: false,
      presets: [require.resolve('babel-preset-expo')],
      caller: { name: 'metro', bundler: 'metro', platform: 'ios', isDev: options.dev, isServer: false, engine: 'hermes', supportsStaticESM: false } as never,
      ast: true,
      code: false,
      sourceMaps: false,
    });
    if (!first?.ast) throw new Error('変換できない');
    const inlined = babel.transformFromAstSync(first.ast, '', {
      ast: true,
      code: false,
      babelrc: false,
      configFile: false,
      cloneInputAst: true,
      plugins: [[metro.inlinePlugin, { dev: options.dev, inlinePlatform: true, isWrapped: false, platform: 'ios' }]],
    });
    if (!inlined?.ast) throw new Error('置き換えられない');
    const folded = options.dev
      ? inlined
      : babel.transformFromAstSync(inlined.ast, '', { ast: true, code: true, babelrc: false, configFile: false, cloneInputAst: false, plugins: [metro.constantFoldingPlugin] });
    if (!folded) throw new Error('消せない');
    return (options.dev ? babel.transformFromAstSync(inlined.ast, '', { code: true, babelrc: false, configFile: false, cloneInputAst: true })?.code : folded.code) ?? '';
  } finally {
    if (saved === undefined) delete process.env[PROBE];
    else process.env[PROBE] = saved;
  }
}

const requiresDanger = (code: string) => /require\([^)]*TempCheckDanger[^)]*\)/.test(code);

describe('1.0.0 U1 Metro と同じ変換を、app/temp-check.tsx のソースに当てる（静的な確かめ。本物の成果物ではない）', () => {
  it('配るビルド（dev=false・診断の印なし）：危ない部分を読み込む `require` が、読み込む先を集める前に消える（先に、診断ありで「ある」を見る）', () => {
    const probeOn = transformLikeMetro({ dev: false, probe: '1' });
    expect(requiresDanger(probeOn)).toBe(true); // 先に「ある」を見る
    const release = transformLikeMetro({ dev: false, probe: undefined });
    expect(requiresDanger(release)).toBe(false);
    const withoutComments = release.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    expect(withoutComments).not.toContain('src/dev/'); // 読み込む先の道が、1 つも残らない（コメントは除く）
    expect(withoutComments).not.toContain('tc-danger');
    expect(withoutComments).not.toContain('u6check');
    expect(withoutComments).toMatch(/TempCheckDanger\s*=\s*null/); // 偽の分かれ道が、`null` に決まった形
  });

  it('診断あり（dev=false・印が 1）：`require` が残る。開発用（dev=true）：`require` が残る', () => {
    expect(requiresDanger(transformLikeMetro({ dev: false, probe: '1' }))).toBe(true);
    expect(requiresDanger(transformLikeMetro({ dev: true, probe: undefined }))).toBe(true);
  });

  it('配るビルドで、診断の印が 1 でない値のとき（0・空の文字）も、`require` は消える', () => {
    for (const probe of ['0', '']) expect({ probe, kept: requiresDanger(transformLikeMetro({ dev: false, probe })) }).toEqual({ probe, kept: false });
  });
});
