/**
 * 運営の流れから導いた受入基準のテスト（0.3.1。AC5.x）。画面を描かない（`.ts`）。
 * リポジトリのファイルを、Node の `fs` で読んで確かめる（偽物はない。ファイルの有無・文字・ハッシュだけ）。
 * サーバー側の確かめ（`supabase/server-tests`）を流すことは、ここではしない（`code-summary.md` に流した範囲を書く）。
 * 実機・本物のデータベースでしか分からないことは、ここでは確かめない。
 */
import { createHash } from 'crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'fs';
import { join, relative } from 'path';

import { checkAll, checkBuildNumbers, checkVersion, EXPECTED_VERSION } from '../../release/configCheck';
import { formatAppVersion } from '../../src/ui/appVersion';

/** リポジトリのいちばん上（このファイルは apps/catcha/__tests__/stories/ にある） */
const REPO = join(__dirname, '..', '..', '..', '..');
const SUPABASE = join(REPO, 'supabase');

/** フォルダの下のファイルを全部（node_modules・.git・ios・android・.expo は見ない） */
function walk(dir: string, found: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (['node_modules', '.git', 'ios', 'android', '.expo'].includes(name)) continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path, found);
    else found.push(path);
  }
  return found;
}

const sha256 = (path: string) => createHash('sha256').update(readFileSync(path)).digest('hex');

describe('運営：古い道具 shared-cleanup/ を消した（B-67。US5.1）', () => {
  const OLD_TOOL = join(SUPABASE, 'tools', 'shared-cleanup');

  test('AC5.1.1 supabase/tools/shared-cleanup/ がない（README・01〜04 の SQL を含む）', () => {
    expect(existsSync(OLD_TOOL)).toBe(false);
    for (const f of ['README.md', '01-list.sql', '02-count.sql', '03-delete.sql', '04-drop-records.sql']) {
      expect(existsSync(join(OLD_TOOL, f))).toBe(false);
    }
    // 探す場所が正しいこと：道具の置き場（tools/）はあり、新しい道具（legacy-cleanup/）は残っている
    expect(existsSync(join(SUPABASE, 'tools'))).toBe(true);
    expect(existsSync(join(SUPABASE, 'tools', 'legacy-cleanup'))).toBe(true);
  });

  test('AC5.1.1 本物の記録の表を消す文（drop table public.records）が、道具のフォルダのどこにも残らない', () => {
    const sqlFiles = walk(join(SUPABASE, 'tools')).filter((f) => f.endsWith('.sql'));
    expect(sqlFiles.length).toBeGreaterThan(0); // 空の確かめにならない（legacy-cleanup の SQL が読める）
    for (const f of sqlFiles) {
      const code = readFileSync(f, 'utf8')
        .split('\n')
        .filter((line) => !line.trim().startsWith('--'))
        .join('\n');
      expect(`${relative(REPO, f)}: ${/drop\s+table\s+(if\s+exists\s+)?public\.records/i.test(code)}`).toBe(`${relative(REPO, f)}: false`);
    }
  });

  test('AC5.1.2 そのフォルダを前提にしていた確かめ（tools.test.ts の 4 本・shared_cleanup.sh）は、消えたフォルダを要求しない', () => {
    expect(existsSync(join(SUPABASE, 'checks', 'local', 'shared_cleanup.sh'))).toBe(false);
    const toolsTest = readFileSync(join(SUPABASE, 'server-tests', 'tests', 'tools.test.ts'), 'utf8');
    expect(toolsTest).not.toMatch(/tool\(\s*'shared-cleanup/);
    expect(toolsTest).not.toMatch(/sql\(\s*'shared-cleanup/);
    expect(toolsTest).not.toMatch(/\[[^\]]*shared_cleanup\.sh[^\]]*\]/); // 「シェルの文法を確かめる一覧」に入っていない
    // 消したことを確かめる 1 本は残っている
    expect(toolsTest).toMatch(/existsSync\(join\(SUPABASE_DIR, 'tools', 'shared-cleanup'\)\), false/);
  });

  test('AC5.1.2 局所の確かめの入り口 run.sh が、消した道具・そのなりかわりのデータベースを呼ばない', () => {
    const run = readFileSync(join(SUPABASE, 'checks', 'local', 'run.sh'), 'utf8');
    expect(run.length).toBeGreaterThan(500); // 読めている
    expect(run).not.toMatch(/shared_cleanup|shared-cleanup|u5_shared/);
    expect(run).toMatch(/concurrency\.sh/); // ほかの確かめは、そのまま呼んでいる
  });

  test('AC5.1.2 supabase/ とアプリのコード・テストの中に、shared-cleanup の名前で何かを読む・流す所がない（legacy-cleanup の「使わない」の注だけは、注として残る）', () => {
    const roots = [SUPABASE, join(REPO, 'apps', 'catcha', 'src'), join(REPO, 'apps', 'catcha', 'app'), join(REPO, 'apps', 'catcha', 'release'), join(REPO, 'apps', 'catcha', '__tests__')];
    const SELF = join(__dirname, 'us5-ops.test.ts');
    const hits: string[] = [];
    for (const root of roots) {
      for (const f of walk(root)) {
        if (f === SELF || !/\.(ts|tsx|js|json|sh|sql|md|toml|yml|yaml)$/.test(f)) continue;
        readFileSync(f, 'utf8')
          .split('\n')
          .forEach((line, i) => {
            if (!/shared[-_]cleanup|u5_shared/.test(line)) return;
            // 注の行（SQL の `--`・シェルの `#`・TypeScript の `//`・コメントの `*`）は、読む・流す所ではない
            if (/^\s*(--|#|\/\/|\*|\/\*)/.test(line)) return;
            // 「もうない」を確かめる行（existsSync で偽・doesNotMatch）は、道具を使う所ではない
            if (/existsSync\(|doesNotMatch\(/.test(line)) return;
            hits.push(`${relative(REPO, f)}:${i + 1}`);
          });
      }
    }
    expect(hits).toEqual([]);
  });

  test('AC5.1.2 package.json の scripts と CI の流れが、消した道具を呼ばない', () => {
    for (const pkg of [join(SUPABASE, 'package.json'), join(REPO, 'apps', 'catcha', 'package.json')]) {
      const scripts = JSON.stringify((JSON.parse(readFileSync(pkg, 'utf8')) as { scripts?: unknown }).scripts ?? {});
      expect(scripts).not.toMatch(/shared[-_]cleanup/);
    }
    const workflows = join(REPO, '.github', 'workflows');
    if (existsSync(workflows)) {
      for (const f of walk(workflows)) expect(readFileSync(f, 'utf8')).not.toMatch(/shared[-_]cleanup/);
    }
  });
});

describe('運営：legacy-cleanup は変えない（B-67。US5.1）', () => {
  const LEGACY = join(SUPABASE, 'tools', 'legacy-cleanup');
  /** Step 17 の前（変える前）の中身の sha256。legacy-cleanup を意図して変えるときは、この値を直す */
  const BEFORE = {
    '00-depends.sql': '5a8803360389ada622ce166d4f63d8c1d5cca25db0d5d4daca4b663d329a5066',
    '01-list.sql': '0b3d3a29033c8809c58d124a235d413ac577b0190b4c9337980e574dbc5e76f1',
    '02-delete.sql': 'e81dcf0af57271eba184a048dca4ccdc24e174c204d314e1e4c4f74eccfdf3d5',
  } as const;

  test('AC5.1.3 legacy-cleanup/ は、00・01・02 の 3 つだけで、中身が Step 17 の前と同じ', () => {
    expect(readdirSync(LEGACY).sort()).toEqual(Object.keys(BEFORE).sort());
    for (const [name, hash] of Object.entries(BEFORE)) {
      expect(`${name}: ${sha256(join(LEGACY, name))}`).toBe(`${name}: ${hash}`);
    }
  });

  test('AC5.1.3 legacy-cleanup の 02-delete.sql は、今までの守り（確かめが通ったときだけ commit）を持ったまま', () => {
    const code = readFileSync(join(LEGACY, '02-delete.sql'), 'utf8')
      .split('\n')
      .filter((line) => !line.trim().startsWith('--'))
      .join('\n');
    expect(code).toMatch(/\bcommit\b/i);
    expect(code).toMatch(/\brollback\b/i);
  });
});

describe('運営：版を 1.0.0・ビルド 49 にした（FR6.1・FR11.1。US5.2。1.0.0 の U5 で、0.4.0・ビルド 48 から替えた）', () => {
  const APP = join(REPO, 'apps', 'catcha');
  const appJson = JSON.parse(readFileSync(join(APP, 'app.json'), 'utf8')) as { expo: { version: string; ios: { buildNumber: string }; android: { versionCode: number } } };
  const packageJson = JSON.parse(readFileSync(join(APP, 'package.json'), 'utf8')) as { version: string };

  test('AC5.2.1 app.json の値から、ホーム画面の隅の文字は iOS も Android も「v1.0.0 (49)」になる', () => {
    expect(appJson.expo.version).toBe('1.0.0');
    expect(appJson.expo.ios.buildNumber).toBe('49'); // iOS は文字
    expect(appJson.expo.android.versionCode).toBe(49); // Android は数
    expect(formatAppVersion(appJson.expo, 'ios')).toBe('v1.0.0 (49)');
    expect(formatAppVersion(appJson.expo, 'android')).toBe('v1.0.0 (49)');
  });

  test('AC5.2.1 ビルド番号は、前のビルド（48）より 1 つ上。版は、製品版の初版（0.4.0 → 1.0.0）', () => {
    expect(Number(appJson.expo.ios.buildNumber)).toBe(48 + 1);
    expect(appJson.expo.android.versionCode).toBe(48 + 1);
    expect(appJson.expo.version.split('.')).toEqual(['1', '0', '0']);
  });

  test('AC5.2.2 package.json の version が app.json と同じ 1.0.0', () => {
    expect(packageJson.version).toBe(appJson.expo.version);
    expect(packageJson.version).toBe('1.0.0');
  });

  test('AC5.2.2 release/configCheck が、1.0.0 を守る版として期待し、本物の app.json・package.json で通る（版・ビルド番号のずれがない）', () => {
    expect(EXPECTED_VERSION).toBe('1.0.0');
    expect(checkVersion(appJson, packageJson)).toEqual([]);
    expect(checkBuildNumbers(appJson.expo)).toEqual([]);
    const files = { 'app.json': readFileSync(join(APP, 'app.json'), 'utf8'), 'package.json': readFileSync(join(APP, 'package.json'), 'utf8') };
    expect(checkAll({ appJson, packageJson, files, exists: (p) => existsSync(join(APP, p)) })).toEqual([]);
  });

  test('AC5.2.2 前の版（0.3.1）のままだと、configCheck は落ちる', () => {
    expect(checkVersion({ expo: { ...appJson.expo, version: '0.3.1' } }, { version: '0.3.1' }).map((i) => i.rule)).toEqual(['version']);
  });

  test('AC5.2.2 ビルド番号が iOS と Android でずれると、configCheck は落ちる（30 と 31）', () => {
    const skewed = { ...appJson.expo, ios: { ...appJson.expo.ios, buildNumber: '30' } };
    expect(checkBuildNumbers(skewed).length).toBeGreaterThan(0);
  });
});

// ======================================================================
// 今までの守りを変えていない（FR6。US5.5。AC5.5.3・AC5.5.4）
// 画面を描かない確かめ：この版で触った遊びの部品が、通信・ファイルへの書き込みを持たないことを、ソースの文字で見る。
// 本物の端末で、通信なしで遊べること・映像が出ないことは、見えない（Build and Test。AC1.9.1・AC2.9.2 の自動の側と対にする）
// ======================================================================
describe('運営：今までの守りを変えていない（US5.5）', () => {
  const APP = join(REPO, 'apps', 'catcha');
  const code = (rel: string) =>
    readFileSync(join(APP, rel), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .split('\n')
      .filter((line) => !/^\s*\/\//.test(line))
      .join('\n');
  const OUTSIDE = /\bfetch\s*\(|XMLHttpRequest|WebSocket|@supabase|supabase-js|expo-file-system|writeAsStringAsync|AsyncStorage|SecureStore|expo-media-library|Share\.share/;

  test('AC5.5.3 向きの固定・音・通知（後ろに回る）の直しを持つ部品は、通信を使わない（通信がなくても止まらない）', () => {
    for (const rel of ['src/play/orientationLock.ts', 'src/play/PauseWatcher.tsx', 'src/play/askingNow.ts', 'src/ui/useToySounds.ts']) {
      expect(`${rel}: ${OUTSIDE.test(code(rel))}`).toBe(`${rel}: false`);
    }
  });

  test('AC5.5.3 遊びの画面は、記録の保存を頼むだけで返事を待たない（仮の記録も、本物も。通信がなくても終わりへ進む）', () => {
    const play = code('app/play.tsx');
    expect(play).not.toMatch(/\bfetch\s*\(|XMLHttpRequest|WebSocket|@supabase/);
    // 保存の頼みは、返事を待たずに（then・catch でつなぐ）出す
    expect(play).toMatch(/Promise\.resolve\(records\.saveRecord\(record\)\)\.then\(/);
    expect(play).toMatch(/Promise\.resolve\(records\.saveDraft\(record\)\)\.catch\(/);
    expect(play).not.toMatch(/await\s+records\.save/);
  });

  test('AC5.5.4 カメラの映像を扱う部品は、映像を外へ送る・ファイルへ書く道を持たない（この版で変えていない）', () => {
    for (const rel of ['src/ui/LookDetection.tsx', 'src/ui/LookLog.ts', 'src/domain/lookDetection.ts', 'src/domain/lookSession.ts', 'src/play/PlayLookBridge.tsx']) {
      expect(`${rel}: ${OUTSIDE.test(code(rel))}`).toBe(`${rel}: false`);
    }
  });

  test('AC5.5.4 仮の記録（draft）を足しても、端末に置く記録の型は、映像・画像・コマの項目を持たない', () => {
    const types = code('src/account/types.ts');
    const block = types.match(/export type PendingRecord\s*=[\s\S]*?\n\};/)?.[0] ?? '';
    expect(block.length).toBeGreaterThan(20);
    expect(block).toMatch(/draft\?: true/);
    expect(block).not.toMatch(/image|frame|photo|video|bitmap|thumbnail|blob|camera(?!Used)|capture|snapshot|pixel|buffer/i);
  });
});
