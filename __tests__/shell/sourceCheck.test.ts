/**
 * ソースを調べるテスト（SD9 の表の一部。UT-17 の `src/shell` の分と、UT-13 の (g) の「上限の数の定数がない」の分）。
 * 調べる場所は、今は `src/shell/` だけ。`src/state/`・`src/ui/` の新しいファイルができたら、Step 15・19〜22 で、この一覧に足す。
 * 調べるファイルの一覧が空でないことも、このテストで確かめる。コメントは調べない（説明の文字に当たらないように）。
 */
import { existsSync, readdirSync, readFileSync } from 'fs';
import { join } from 'path';

const DIR = join(__dirname, '..', '..', 'src', 'shell');
const FILES = readdirSync(DIR).filter((f) => /\.tsx?$/.test(f));

function code(file: string): string {
  return readFileSync(join(DIR, file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
}

const imports = (file: string): string[] => [...code(file).matchAll(/from\s+'([^']+)'/g)].map((m) => m[1]);

describe('UT-17: （src/shell の分）ソースを調べる', () => {
  it('調べるファイルの一覧が空でなく、決めたファイルがそろっている', () => {
    expect(FILES.length).toBeGreaterThanOrEqual(4);
    for (const name of ['decideRoute.ts', 'boundary.ts', 'operationMessages.ts', 'logSink.ts']) expect(FILES).toContain(name);
  });

  it('端末の保存・カメラ・Supabase・通信・NetInfo・WebView の import が 1 つもない（NFR1.1・NFR3.1・NFR3.6・NFR5.1）', () => {
    const banned = [/async-storage/i, /supabase/i, /netinfo/i, /vision-camera/i, /expo-camera/i, /webview/i, /secure-store/i];
    for (const file of FILES) {
      for (const spec of imports(file)) {
        for (const pattern of banned) expect({ file, spec, hit: pattern.test(spec) }).toMatchObject({ hit: false });
      }
      expect({ file, hit: /\bfetch\s*\(/.test(code(file)) }).toMatchObject({ hit: false });
      expect({ file, hit: /XMLHttpRequest/.test(code(file)) }).toMatchObject({ hit: false });
    }
  });

  it('記録を捨てる呼び出し・自動の更新の呼び出しがない（NFR3.2・NFR5.1）', () => {
    for (const file of FILES) {
      expect({ file, hit: /\b(discardAll|discardOwner|discardExcept|clearOwner|discardLegacy)\b/.test(code(file)) }).toMatchObject({ hit: false });
      expect({ file, hit: /\b(startAutoRefresh|stopAutoRefresh)\b/.test(code(file)) }).toMatchObject({ hit: false });
    }
  });

  it('時計がない：Date・setTimeout・setInterval・Math.random を使わない（NFR2.3。くり返すものを置かない）', () => {
    for (const file of FILES) {
      for (const pattern of [/\bDate\b/, /\bsetTimeout\b/, /\bsetInterval\b/, /Math\.random/]) {
        expect({ file, pattern: String(pattern), hit: pattern.test(code(file)) }).toMatchObject({ hit: false });
      }
    }
  });

  it('アカウントの状態のキー・保存のキーの文字（nekoui.）がない（U6 から受ける値は、種類の名前だけ。UT-17）', () => {
    for (const file of FILES) expect({ file, hit: /nekoui\./.test(code(file)) }).toMatchObject({ hit: false });
  });
});

describe('UT-17: ・UT-26: （UiKit の土台の分：src/ui の新しいファイル）', () => {
  const UI_DIR = join(__dirname, '..', '..', 'src', 'ui');
  const UI_FILES = ['controls.tsx', 'hooks.ts', 'announcer.ts', 'layout.ts', 'theme.ts'];
  const uiCode = (file: string) =>
    readFileSync(join(UI_DIR, file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');

  it('調べるファイルが読める（空でない）', () => {
    for (const file of UI_FILES) expect(uiCode(file).length).toBeGreaterThan(100);
  });

  it('console・時計・乱数・端末の保存・通信・NetInfo がない', () => {
    for (const file of UI_FILES) {
      for (const pattern of [/console\./, /\bDate\b/, /\bsetTimeout\b/, /\bsetInterval\b/, /Math\.random/, /async-storage/, /supabase/i, /netinfo/i, /\bfetch\s*\(/]) {
        expect({ file, pattern: String(pattern), hit: pattern.test(uiCode(file)) }).toMatchObject({ hit: false });
      }
    }
  });

  it('文字を切る形（numberOfLines）と、読み上げの重ねがけ（accessibilityLiveRegion）を使わない（NFR6.8・TS5）', () => {
    for (const file of UI_FILES) {
      expect({ file, hit: /numberOfLines/.test(uiCode(file)) }).toMatchObject({ hit: false });
      expect({ file, hit: /accessibilityLiveRegion/.test(uiCode(file)) }).toMatchObject({ hit: false });
    }
  });

  it('画面の広さ（useWindowDimensions・Dimensions・Platform.isPad）を読むのは layout.ts だけ（NFR7.3）', () => {
    const readers = UI_FILES.filter((f) => /useWindowDimensions|\bDimensions\b|isPad/.test(uiCode(f)));
    expect(readers).toEqual(['layout.ts']);
  });
});

describe('UT-17: ・PT-05: （src/state の新しいファイルと app/_layout.tsx）', () => {
  const ROOT = join(__dirname, '..', '..');
  const STATE_FILES = ['appController.ts', 'AppStateProvider.tsx', 'assemble.ts', 'currentAuthKey.ts', 'defaultServices.ts'];
  const stateCode = (file: string) =>
    readFileSync(join(ROOT, 'src', 'state', file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
  const layoutCode = readFileSync(join(ROOT, 'app', '_layout.tsx'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');

  it('調べるファイルが読める。app/_layout.tsx を含む', () => {
    for (const file of STATE_FILES) expect(stateCode(file).length).toBeGreaterThan(100);
    expect(layoutCode.length).toBeGreaterThan(100);
  });

  it('src/state の新しいファイルと _layout に、時計（setTimeout・setInterval）・Date・乱数がない（NFR2.3・PD2）', () => {
    const all = [...STATE_FILES.map((f) => ({ name: f, text: stateCode(f) })), { name: '_layout.tsx', text: layoutCode }];
    for (const { name, text } of all) {
      for (const pattern of [/\bsetTimeout\b/, /\bsetInterval\b/, /\bDate\b/, /Math\.random/]) {
        expect({ file: name, pattern: String(pattern), hit: pattern.test(text) }).toMatchObject({ hit: false });
      }
    }
  });

  it('NetInfo の聞き耳（addEventListener・useNetInfo・netinfo の import）がない。通信が戻ったときを聞くのは、U6 の createNetInfoPort().subscribe だけ', () => {
    for (const file of STATE_FILES) {
      const text = stateCode(file);
      expect({ file, hit: /netinfo/i.test(text) && !/createNetInfoPort/.test(text) }).toMatchObject({ hit: false });
      expect({ file, hit: /useNetInfo|NetInfo\.addEventListener/.test(text) }).toMatchObject({ hit: false });
    }
  });

  it('端末の保存（async-storage）・Supabase の import は、defaultServices.ts だけ（C-S2・UT-17 の例外 1 つ）。console もない', () => {
    const importers = STATE_FILES.filter((f) => /async-storage|supabase/i.test([...stateCode(f).matchAll(/from\s+'([^']+)'/g)].map((m) => m[1]).join(' ')));
    expect(importers).toEqual(['defaultServices.ts']);
    for (const file of STATE_FILES) expect({ file, hit: /console\./.test(stateCode(file)) }).toMatchObject({ hit: false });
  });

  it('記録を捨てる呼び出し（discardAll・clearOwner など）と、自動の更新（startAutoRefresh・stopAutoRefresh）がない（NFR5.1・NFR3.2）', () => {
    for (const file of STATE_FILES) {
      expect({ file, hit: /\b(discardAll|discardOwner|discardExcept|clearOwner|discardLegacy)\b/.test(stateCode(file)) }).toMatchObject({ hit: false });
    }
    expect(/startAutoRefresh|stopAutoRefresh/.test(layoutCode)).toBe(false);
    for (const file of STATE_FILES) expect(/startAutoRefresh|stopAutoRefresh/.test(stateCode(file))).toBe(false);
  });

  it('アカウントの状態のキー・保存のキーの文字（nekoui.）を書かない', () => {
    for (const file of STATE_FILES) expect({ file, hit: /nekoui\./.test(stateCode(file)) }).toMatchObject({ hit: false });
  });
});

describe('UT-17: ・UT-29: （src/screens の全部と、src/ui の新しい部品）画面のファイル', () => {
  const ROOT = join(__dirname, '..', '..');
  const SCREEN_FILES = readdirSync(join(ROOT, 'src', 'screens')).filter((f) => /\.tsx?$/.test(f));
  const UI_NEW = [
    'AccountSection.tsx', 'AppleButton.tsx', 'ConfirmDialog.tsx', 'InAppPageLink.tsx', 'LoadingView.tsx', 'PendingBanner.tsx',
    'MemoEditor.tsx', 'Stepper.tsx', 'ValueSlider.tsx', 'choices.tsx', 'sliderDrag.ts', 'sliderMath.ts', 'pageUrls.ts', 'retentionNotice.ts',
    // 0.4.0 U3 の新しい部品
    'ReasonButton.tsx', 'PreyStill.tsx', 'PreyKindPicker.tsx', 'PreyStepCard.tsx',
  ];
  const targets = [
    ...SCREEN_FILES.map((f) => ({ name: `screens/${f}`, path: join(ROOT, 'src', 'screens', f) })),
    ...UI_NEW.map((f) => ({ name: `ui/${f}`, path: join(ROOT, 'src', 'ui', f) })),
  ];
  const text = (path: string) => readFileSync(path, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
  const specs = (path: string) => [...text(path).matchAll(/from\s+'([^']+)'/g)].map((m) => m[1]);

  it('調べるファイルの一覧が空でなく、読める。画面のファイルに、決めた 2 つがある', () => {
    expect(SCREEN_FILES).toEqual(expect.arrayContaining(['RootNavigator.tsx', 'UnreadableScreen.tsx']));
    for (const t of targets) expect({ file: t.name, size: text(t.path).length > 100 }).toMatchObject({ size: true });
  });

  it('カメラ・Supabase・端末の保存・WebView・NetInfo・通信（fetch）の import や呼び出しがない（NFR1.1・NFR3.1・NFR3.6・NFR5.1）', () => {
    const banned = [/async-storage/i, /supabase/i, /netinfo/i, /vision-camera/i, /expo-camera/i, /webview/i, /secure-store/i];
    for (const t of targets) {
      for (const spec of specs(t.path)) for (const p of banned) expect({ file: t.name, spec, hit: p.test(spec) }).toMatchObject({ hit: false });
      expect({ file: t.name, hit: /\bfetch\s*\(|XMLHttpRequest/.test(text(t.path)) }).toMatchObject({ hit: false });
    }
  });

  it('くり返す時計（setInterval）・乱数・console・保存のキーの文字（nekoui.）がない。記録を捨てる呼び出しと自動の更新もない', () => {
    for (const t of targets) {
      for (const p of [/\bsetInterval\b/, /Math\.random/, /console\./, /nekoui\./, /\b(discardAll|discardOwner|discardExcept|clearOwner|discardLegacy)\b/, /\b(startAutoRefresh|stopAutoRefresh)\b/]) {
        expect({ file: t.name, pattern: String(p), hit: p.test(text(t.path)) }).toMatchObject({ hit: false });
      }
    }
  });

  it('画面のファイルは、U6（src/account）を、型の import でしか読まない（すべて AccountContext を通る）', () => {
    for (const f of SCREEN_FILES) {
      const path = join(ROOT, 'src', 'screens', f);
      const source = readFileSync(path, 'utf8');
      for (const m of source.matchAll(/^import\s+(type\s+)?[^;]*from\s+'(\.\.\/account\/[^']*)'/gm)) {
        expect({ file: f, spec: m[2], typeOnly: Boolean(m[1]) }).toMatchObject({ typeOnly: true });
      }
    }
  });

  it('HTML・WebView の表示がない（dangerouslySetInnerHTML・source={{ html）（UT-29）', () => {
    for (const t of targets) expect({ file: t.name, hit: /dangerouslySetInnerHTML|source=\{\{\s*html/.test(text(t.path)) }).toMatchObject({ hit: false });
  });
});

describe('U5（0.4.0）: 文を画面に直接書かない（BR4.3）・ログアウトの確認の画面（S9b）のファイル', () => {
  const ROOT = join(__dirname, '..', '..');

  it('S9b の画面（LogoutConfirmScreen.tsx）と道のファイル（app/logout.tsx）に、日本語の文字列・JSX の文がない（文は、`settingsTexts.ts`・`operationMessages.ts` の表から読む）', () => {
    const { literalsOf } = require('../helpers/screenTextScan') as typeof import('../helpers/screenTextScan');
    for (const file of ['src/screens/LogoutConfirmScreen.tsx', 'app/logout.tsx']) {
      const source = readFileSync(join(ROOT, file), 'utf8');
      expect({ file, size: source.length > 100 }).toEqual({ file, size: true }); // 読めている
      const japanese = literalsOf(source, file).filter((l) => /[぀-ヿ一-鿿]/.test(l.text));
      expect({ file, japanese }).toEqual({ file, japanese: [] });
    }
  });

  it('S9b の画面は、U6（src/account）を、型の import でしか読まない。ログアウトは AccountContext の `logout` を通る（U6 を直接呼ばない）', () => {
    const source = readFileSync(join(ROOT, 'src/screens/LogoutConfirmScreen.tsx'), 'utf8');
    expect(/from '\.\.\/account\//.test(source)).toBe(false);
    expect(/account\.logout\(\)/.test(source)).toBe(true);
    expect(/\.(clearOwner|discardAll)\b/.test(source)).toBe(false);
  });

  it('道の名前：RootNavigator の `home` の組に logout がある。道のファイル（app/logout.tsx）がある', () => {
    const { ROUTE_NAMES } = require('../../src/screens/RootNavigator') as typeof import('../../src/screens/RootNavigator');
    expect(ROUTE_NAMES.home).toContain('logout');
    expect(ROUTE_NAMES.welcome).not.toContain('logout'); // S0 を終えた人だけの道
    expect(existsSync(join(ROOT, 'app', 'logout.tsx'))).toBe(true);
  });
});

describe('1.0.0（U1）: ライセンスの画面（LicenseScreen.tsx）と道のファイル（app/license.tsx）のファイル（BR2.4・NFR3.1・NFR9.1）', () => {
  const ROOT = join(__dirname, '..', '..');

  it('画面と道のファイルに、日本語の文字列・JSX の文がない（文は、`licenseTexts.ts` から読む）', () => {
    const { literalsOf } = require('../helpers/screenTextScan') as typeof import('../helpers/screenTextScan');
    for (const file of ['src/screens/LicenseScreen.tsx', 'app/license.tsx']) {
      const source = readFileSync(join(ROOT, file), 'utf8');
      expect({ file, size: source.length > 100 }).toEqual({ file, size: true }); // 読めている
      const japanese = literalsOf(source, file).filter((l) => /[぀-ヿ一-鿿]/.test(l.text));
      expect({ file, japanese }).toEqual({ file, japanese: [] });
    }
  });

  it('画面は、通信（fetch・Linking・WebView・ブラウザ）・保存・U6（src/account）を使わない。一覧は、アプリに置いた 2 つの JSON だけを読む', () => {
    const source = readFileSync(join(ROOT, 'src/screens/LicenseScreen.tsx'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
    expect(/\bfetch\s*\(|XMLHttpRequest|Linking|WebBrowser|openURL|async-storage|secure-store|\.\.\/account\//i.test(source)).toBe(false);
    const imports = [...source.matchAll(/from\s+'([^']+)'/g)].map((m) => m[1]);
    expect(imports.filter((spec) => spec.includes('data/'))).toEqual(['../data/licenses.native.json', '../data/licenses.npm.json']);
  });

  it('道の名前：RootNavigator の `home` の組に license がある（welcome にはない）。道のファイルがある', () => {
    const { ROUTE_NAMES } = require('../../src/screens/RootNavigator') as typeof import('../../src/screens/RootNavigator');
    expect(ROUTE_NAMES.home).toContain('license');
    expect(ROUTE_NAMES.welcome).not.toContain('license'); // S0 を終えた人だけの道
    expect(existsSync(join(ROOT, 'app', 'license.tsx'))).toBe(true);
  });
});

describe('UT-17: ・UT-24: 古い道を探す命令（Step 24。G10。引き継ぎ 9）', () => {
  const ROOT = join(__dirname, '..', '..');
  const walk = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : /\.tsx?$/.test(e.name) ? [join(dir, e.name)] : []));
  const strip = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
  const files = (dirs: string[]) => dirs.flatMap((d) => walk(join(ROOT, d)));

  it('探したファイルの数が 1 以上（空の確かめにならない）', () => {
    expect(files(['app', 'src', '__tests__']).length).toBeGreaterThan(100);
  });

  // 今の道の 3 つの名前は、部品から組み立てる（この U7 のファイルが、計画の「古い道を探す命令」に当たらないように）
  const OLD_NAMES = [['auth', 'Repository'], ['pending', 'Queue'], ['record', 'Repository']].map((parts) => parts.join(''));

  it('app・src・__tests__ のどこにも、今の認証・送り直しの待ち行列・記録の入れ物（3 つの名前）を読み込む行がない。今の道は、全部なくなった', () => {
    const importOfOld = new RegExp(`(?:from|require\\()\\s*\\(?'[^']*\\b(${OLD_NAMES.join('|')})'`);
    const hits = files(['app', 'src', '__tests__'])
      .filter((f) => !f.endsWith('sourceCheck.test.ts'))
      .filter((f) => importOfOld.test(strip(readFileSync(f, 'utf8'))));
    expect(hits).toEqual([]);
  });

  it('app・src に、今の settingsStore・network・AuthForm・PlaySettings・AppProvider を読み込む行と、useApp の呼び出しがない', () => {
    const hits = files(['app', 'src'])
      .filter((f) => /from\s+'[^']*(\/settingsStore|\/data\/network|\/AuthForm|\/PlaySettings|\/AppProvider)'|\buseApp\s*\(/.test(strip(readFileSync(f, 'utf8'))));
    expect(hits).toEqual([]);
  });

  it('消したファイルが、本当にない（login・register・AuthForm・PlaySettings・AppProvider・今の data の 5 つ）。残すのは supabase.ts と debugFlagsStore.ts と、1.0.0（U1）で足した 2 つのライセンスの一覧（JSON）', () => {
    const gone = [
      'app/login.tsx', 'app/register.tsx', 'src/ui/AuthForm.tsx', 'src/ui/PlaySettings.tsx', 'src/state/AppProvider.tsx',
      ...OLD_NAMES.map((name) => `src/data/${name}.ts`), 'src/data/settingsStore.ts', 'src/data/network.ts',
    ];
    const present = gone.filter((p) => existsSync(join(ROOT, p)));
    expect(present).toEqual([]);
    expect(readdirSync(join(ROOT, 'src', 'data')).sort()).toEqual(['debugFlagsStore.ts', 'licenses.native.json', 'licenses.npm.json', 'supabase.ts']);
  });
});

describe('UT-13: (g)（src/shell の分）上限の数の定数がない（NFR4.4・NFR6.15）', () => {
  it('300・350 の数字と、RECORD_CAP・RETENTION_CAP・MAX_RECORDS の名前が、ファイルにない', () => {
    for (const file of FILES) {
      expect({ file, hit: /\b(300|350)\b/.test(code(file)) }).toMatchObject({ hit: false });
      expect({ file, hit: /RECORD_CAP|RETENTION_CAP|MAX_RECORDS|RECORD_LIMIT/.test(code(file)) }).toMatchObject({ hit: false });
    }
  });

  it('文の本文（MESSAGES）に、上限の数が入っていない', () => {
    const text = readFileSync(join(DIR, 'operationMessages.ts'), 'utf8');
    const messages = text.slice(text.indexOf('export const MESSAGES'), text.indexOf('};', text.indexOf('export const MESSAGES')));
    expect(messages).not.toMatch(/\b(300|350)\b/);
  });
});

/**
 * U8 の分（Step 16。`U8-UT-16:`・`U8-UT-17:`・`U8-PT-13:`）。U8 が作った・直した、遊び・結果・案内のファイルを調べる。
 * コメントは調べない。読んだファイルの一覧が空でなく、`app/play.tsx` を含むことも確かめる。
 */
describe('U8 のソースを調べる', () => {
  const APP_ROOT = join(__dirname, '..', '..');
  const U8_FILES = [
    'app/play.tsx',
    'app/result.tsx',
    'app/guide.tsx',
    'src/state/resultStore.ts',
    'src/ui/PlayField.tsx',
    'src/ui/SaveStatus.tsx',
    ...readdirSync(join(APP_ROOT, 'src', 'play')).filter((f) => /\.tsx?$/.test(f)).map((f) => `src/play/${f}`),
  ];
  const u8Code = (file: string) =>
    readFileSync(join(APP_ROOT, file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');

  it('U8-UT-16: 読んだファイルの一覧が空でなく、app/play.tsx と src/play の 6 つ以上を含む', () => {
    expect(U8_FILES.length).toBeGreaterThanOrEqual(12);
    expect(U8_FILES).toContain('app/play.tsx');
    for (const name of ['buildRecord.ts', 'saveKind.ts', 'PauseWatcher.tsx', 'PlayLookBridge.tsx', 'askingNow.ts', 'clampObservedAt.ts']) {
      expect(U8_FILES).toContain(`src/play/${name}`);
    }
    for (const file of U8_FILES) expect(u8Code(file).length).toBeGreaterThan(50);
  });

  it('U8-UT-16: 通信・映像・端末のファイルに触れる道の文字がない（NFR1.1・NFR3.1・NFR3.6）', () => {
    const banned = [/\bfetch\s*\(/, /XMLHttpRequest/, /\bWebSocket\b/, /sendBeacon/, /@supabase\/supabase-js/, /react-native-vision-camera/, /expo-camera/, /expo-file-system/, /expo-media-library/];
    for (const file of U8_FILES) {
      for (const pattern of banned) expect({ file, pattern: String(pattern), hit: pattern.test(u8Code(file)) }).toMatchObject({ hit: false });
    }
  });

  it('U8-UT-16: saveRecord( は app/play.tsx の 1 行だけ。app/result.tsx に 0。PendingStatus が 0', () => {
    const hits = U8_FILES.map((file) => ({ file, n: (u8Code(file).match(/\bsaveRecord\s*\(/g) ?? []).length })).filter((h) => h.n > 0);
    expect(hits).toEqual([{ file: 'app/play.tsx', n: 1 }]);
    expect(u8Code('app/result.tsx')).not.toMatch(/saveRecord/);
    for (const file of U8_FILES) expect({ file, hit: /PendingStatus/.test(u8Code(file)) }).toMatchObject({ hit: false });
  });

  it('U8-UT-16: console. は U8 のファイルにない（FpsMeter.tsx だけが持つ。Q-G：LogSink を通す）', () => {
    for (const file of U8_FILES) expect({ file, hit: /\bconsole\./.test(u8Code(file)) }).toMatchObject({ hit: false });
    expect(/\bconsole\./.test(readFileSync(join(APP_ROOT, 'src/prey/FpsMeter.tsx'), 'utf8'))).toBe(true);
  });

  it('U8-UT-17: 記録の値を組み立てる所に userId・鍵・見分けの値の名前がなく、キーは WF5 の表のものだけ（`...x` で写さない）', () => {
    const source = u8Code('src/play/buildRecord.ts');
    expect(source).not.toMatch(/userId|accessToken|observation|observedAt/i);
    expect(source).not.toMatch(/\.\.\.\s*(outcome|input|result|record)\b/);
    const keys = [...source.matchAll(/^\s{4}(\w+)[:,]/gm)].map((m) => m[1]);
    expect(keys.sort()).toEqual(
      ['cameraUsed', 'catDurationMs', 'clientId', 'durationMs', 'elapsedMs', 'hitCounts', 'humanDurationMs', 'playedAt', 'tapCount'].sort(),
    );
    expect(source).toMatch(/cappedAtMinutes/);
  });

  it('U8-PT-13: MEASURE_CONDITION の宣言は `= null;`。使う所は measureCondition.ts の定義と、PlayField.tsx の読む行だけ（Q1 = A）', () => {
    const declaration = readFileSync(join(APP_ROOT, 'src/prey/measureCondition.ts'), 'utf8').match(/export const MEASURE_CONDITION[^\n]*/)?.[0] ?? '';
    expect(declaration).toMatch(/=\s*null;\s*$/);
    const users = ['app', 'src']
      .flatMap((dir) => {
        const found: string[] = [];
        const walk = (d: string) => {
          for (const entry of readdirSync(join(APP_ROOT, d), { withFileTypes: true })) {
            const rel = `${d}/${entry.name}`;
            if (entry.isDirectory()) walk(rel);
            else if (/\.tsx?$/.test(entry.name)) found.push(rel);
          }
        };
        walk(dir);
        return found;
      })
      .filter((file) => /\bMEASURE_CONDITION\b/.test(u8Code(file)))
      .sort();
    expect(users).toEqual(['src/prey/measureCondition.ts', 'src/ui/PlayField.tsx']);
    const lines = u8Code('src/ui/PlayField.tsx').split('\n').filter((line) => /MEASURE_CONDITION/.test(line));
    expect(lines.filter((line) => !/^import /.test(line.trim()))).toHaveLength(1);
  });
});
