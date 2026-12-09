/**
 * U4 読み合わせの見張り（NFR5.1・NFR5.2・NFR6.1）：許可を頼む呼び出しは 1 か所のまま・新しいファイルは映像に触れず・通信と保存の言葉がない。
 * 見るのは、`src/` と `app/` の全部の `.ts`・`.tsx`（コメントは見ない）。新しいファイルを足しても、自動で範囲に入る。
 * 名前の頭の `V4U4-NFR<番号>:` は、どの要件の試験かを示す。
 */
import { readdirSync, readFileSync } from 'fs';
import { join, relative } from 'path';

const APP_DIR = join(__dirname, '../..');

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules') continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...sourceFiles(full));
    else if (/\.(ts|tsx)$/.test(entry.name) && !entry.name.endsWith('.d.ts')) out.push(full);
  }
  return out;
}

const strip = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1');
const ALL = [...sourceFiles(join(APP_DIR, 'src')), ...sourceFiles(join(APP_DIR, 'app'))];
const code = (file: string) => strip(readFileSync(file, 'utf8'));
const rel = (file: string) => relative(APP_DIR, file);

/** U4 が足した・直した、カメラ・回数・印に関わるファイル */
const U4_FILES = [
  'src/play/cameraInvitation.ts',
  'src/play/cameraPermission.ts',
  'src/play/PlayLookBridge.tsx',
  'src/ui/CameraInvitationCard.tsx',
  'src/ui/cameraPermissionSource.ts',
  'src/state/appController.ts',
  'src/state/AppStateProvider.tsx',
  'src/screens/SettingsScreen.tsx',
  'app/guide.tsx',
  'app/play.tsx',
];

describe('V4U4-NFR5.2: 許可を頼む呼び出しは、LookDetection.tsx の 1 か所だけ', () => {
  it('V4U4-NFR5.2: 調べるファイルの一覧が空でなく、新しいファイルを含む', () => {
    expect(ALL.length).toBeGreaterThan(50);
    const names = ALL.map(rel);
    for (const file of U4_FILES) expect(names).toContain(file);
  });

  it('V4U4-NFR5.2: requestCameraPermission の名前は、src/・app/ の中で、src/ui/LookDetection.tsx だけにある（呼び出しは 1 回）', () => {
    const named = ALL.filter((f) => /requestCameraPermission/.test(code(f))).map(rel);
    expect(named).toEqual(['src/ui/LookDetection.tsx']);
    const calls = (code(join(APP_DIR, 'src/ui/LookDetection.tsx')).match(/\.requestCameraPermission\(/g) ?? []).length;
    expect(calls).toBe(1);
  });

  it('V4U4-NFR5.2: 案内の画面・設定の画面・起動の道（appController）は、許可を頼む関数を持たない。読む口（readCameraPermission・cameraPermission）だけを使う', () => {
    for (const file of ['app/guide.tsx', 'src/screens/SettingsScreen.tsx', 'src/state/appController.ts', 'src/ui/CameraInvitationCard.tsx']) {
      expect({ file, hit: /requestCameraPermission|requestPermission/.test(code(join(APP_DIR, file))) }).toEqual({ file, hit: false });
    }
  });
});

describe('V4U4-NFR5.1: 新しいファイルは、映像・コマ・見分けの部品に触れない', () => {
  it('V4U4-NFR5.1: 見分けの部品（react-native-vision-camera）の名前を持つのは、LookDetection.tsx と、許可の状態を読む cameraPermissionSource.ts だけ（src/・app/ のうち。コメントは見ない）', () => {
    const named = ALL.filter((f) => /react-native-vision-camera/.test(code(f))).map(rel).sort();
    expect(named).toEqual(['src/ui/LookDetection.tsx', 'src/ui/cameraPermissionSource.ts']);
  });

  it('V4U4-NFR5.1: U4 のファイルに、コマ・箱・見分けの関数の言葉がない', () => {
    for (const file of U4_FILES) {
      const text = code(join(APP_DIR, file));
      for (const word of ['useFrameOutput', 'getNativeBuffer', 'frame.dispose', 'detectLook', 'look-detector', 'takePhoto', 'takeSnapshot', 'startRecording']) {
        expect({ file, word, hit: text.includes(word) }).toEqual({ file, word, hit: false });
      }
    }
  });
});

describe('V4U4-NFR6.1: U4 の新しい動きは、通信・端末の保存に直接触れない', () => {
  it('V4U4-NFR6.1: 通信・保存の言葉（fetch・XMLHttpRequest・WebSocket・sendBeacon・supabase・AsyncStorage・expo-file-system）が、U4 のファイルにない（保存は、設定の保存の道だけ）', () => {
    const banned = [/\bfetch\s*\(/, /XMLHttpRequest/, /\bWebSocket\b/, /sendBeacon/, /supabase/i, /AsyncStorage/, /expo-file-system/, /expo-media-library/];
    for (const file of U4_FILES) {
      const text = code(join(APP_DIR, file));
      for (const pattern of banned) expect({ file, pattern: String(pattern), hit: pattern.test(text) }).toEqual({ file, pattern: String(pattern), hit: false });
    }
  });

  it('V4U4-NFR6.1: 決めの関数（cameraInvitation.ts）は、時計・乱数・ログ・保存・通信・画面を import しない（純粋）', () => {
    const text = code(join(APP_DIR, 'src/play/cameraInvitation.ts'));
    const imports = [...text.matchAll(/from\s+'([^']+)'/g)].map((m) => m[1]);
    expect(imports.sort()).toEqual(['../settings/constants', '../settings/types']);
    for (const pattern of [/\bDate\b/, /Math\.random/, /\bsetTimeout\b/, /\bsetInterval\b/, /console\./, /\bfetch\b/]) expect(pattern.test(text)).toBe(false);
  });
});
