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

  it('消したファイルが、本当にない（login・register・AuthForm・PlaySettings・AppProvider・今の data の 5 つ）。残すのは supabase.ts と debugFlagsStore.ts', () => {
    const gone = [
      'app/login.tsx', 'app/register.tsx', 'src/ui/AuthForm.tsx', 'src/ui/PlaySettings.tsx', 'src/state/AppProvider.tsx',
      ...OLD_NAMES.map((name) => `src/data/${name}.ts`), 'src/data/settingsStore.ts', 'src/data/network.ts',
    ];
    const present = gone.filter((p) => existsSync(join(ROOT, p)));
    expect(present).toEqual([]);
    expect(readdirSync(join(ROOT, 'src', 'data')).sort()).toEqual(['debugFlagsStore.ts', 'supabase.ts']);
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
