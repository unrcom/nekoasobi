/**
 * 読み合わせのテスト（U4。NFR1.1・NFR1.3・SD1・SD4・SD7）。`security-design.md` の 3-4 の表のファイルに、
 * 通信・保存・マイクの言葉がないこと、`console.` が `LookLog` の中だけであること、許可を聞く呼び出しが 1 か所であること、
 * `app.json` にマイクの許可がないことを見る。`__tests__/prey/noNetworkOrStorage.test.ts` と同じ作り。
 * 見る範囲：JS の側（見分けの画面・決まり・橋・確かめ画面）と、`modules/look-detector/` の iOS・Android（Kotlin・C++）の全部。
 * 新しいファイルを足しても、自動で範囲に入る。
 */
import { readdirSync, readFileSync } from 'fs';
import { join, relative } from 'path';

const APP_DIR = join(__dirname, '../..');
const MODULE_DIR = join(APP_DIR, 'modules/look-detector');

/** JS の側：決まった名前のファイル（look で始まる決まり・つなぎ・橋・確かめ画面）。 */
const JS_FILES = [
  'src/ui/LookDetection.tsx',
  'src/ui/LookLog.ts',
  'src/ui/lookLabels.ts',
  'src/domain/lookDetection.ts',
  'src/domain/lookSession.ts',
  'src/domain/lookFeedForPlay.ts',
  'app/camera-probe.tsx',
];

/** 通信・保存・マイクの言葉（コメントの中は数えない）。 */
const NETWORK_WORDS = ['fetch(', 'XMLHttpRequest', 'WebSocket', 'supabase', 'HttpURLConnection', 'OkHttp', 'URLSession'];
const STORAGE_WORDS = ['AsyncStorage', 'MediaStore', 'Bitmap.compress', 'FileOutputStream', 'takePhoto', 'takeSnapshot', 'startRecording', 'writeAsStringAsync'];
const MICROPHONE_WORDS = ['RECORD_AUDIO', 'AudioRecord', 'MediaRecorder', 'NSMicrophoneUsageDescription', 'microphone'];

/** コメントを消す（// と /* *\/）。文字列の中の // は、直前が : や引用符のものを残す。 */
function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1');
}

/** 見張る言葉を含むものを返す（コメントの中は数えない）。 */
export function findWords(source: string, words: string[]): string[] {
  const code = stripComments(source);
  return words.filter((word) => code.includes(word));
}

function listNativeFiles(dir: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'build' || entry.name === 'node_modules' || entry.name === '.cxx') continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) files.push(...listNativeFiles(full));
    else if (/\.(ts|kt|swift|cpp|h)$/.test(entry.name)) files.push(full);
  }
  return files;
}

const nativeFiles = listNativeFiles(MODULE_DIR);
const allFiles = [...JS_FILES.map((f) => join(APP_DIR, f)), ...nativeFiles];

function read(file: string): string {
  return readFileSync(file, 'utf8');
}

describe('読み合わせ：通信・保存・マイクの言葉がない（NFR1.1・SD1）', () => {
  it('範囲は、JS の側の決まったファイルと、modules/look-detector の ts・kt・swift・cpp の全部（少なくない）', () => {
    expect(nativeFiles.some((f) => f.endsWith('LookDetectorModule.kt'))).toBe(true);
    expect(nativeFiles.some((f) => f.endsWith('LookDetector.swift'))).toBe(true);
    expect(nativeFiles.some((f) => f.endsWith('frame_bridge.cpp'))).toBe(true);
    expect(nativeFiles.some((f) => f.endsWith('index.ts'))).toBe(true);
    expect(allFiles.length).toBeGreaterThanOrEqual(12);
  });

  it('通信の言葉（fetch・XMLHttpRequest・WebSocket・supabase・HttpURLConnection・OkHttp・URLSession）がない', () => {
    const hits = allFiles.flatMap((f) => findWords(read(f), NETWORK_WORDS).map((w) => `${relative(APP_DIR, f)}: ${w}`));
    expect(hits).toEqual([]);
  });

  it('保存の言葉（AsyncStorage・MediaStore・Bitmap.compress・写真や動画を撮る働き）がない', () => {
    const hits = allFiles.flatMap((f) => findWords(read(f), STORAGE_WORDS).map((w) => `${relative(APP_DIR, f)}: ${w}`));
    expect(hits).toEqual([]);
  });

  it('マイクの言葉がなく、app.json に RECORD_AUDIO・マイクの使う目的の文がない（NFR8.3）', () => {
    const hits = allFiles.flatMap((f) => findWords(read(f), MICROPHONE_WORDS).map((w) => `${relative(APP_DIR, f)}: ${w}`));
    expect(hits).toEqual([]);
    const appJson = read(join(APP_DIR, 'app.json'));
    expect(appJson).not.toContain('RECORD_AUDIO');
    expect(appJson).not.toContain('NSMicrophoneUsageDescription');
  });
});

describe('読み合わせ：ログと許可（SD4・SD7）', () => {
  const jsFiles = JS_FILES.map((f) => join(APP_DIR, f)).concat(join(MODULE_DIR, 'index.ts'));

  it('JS の側で、console. を使うのは LookLog.ts だけ', () => {
    const using = jsFiles.filter((f) => /\bconsole\./.test(stripComments(read(f)))).map((f) => relative(APP_DIR, f));
    expect(using).toEqual(['src/ui/LookLog.ts']);
  });

  it('許可を聞く呼び出し（requestCameraPermission）は、LookDetection.tsx の 1 か所だけ', () => {
    const calls = jsFiles.flatMap((f) => {
      const count = (stripComments(read(f)).match(/\.requestCameraPermission\(/g) ?? []).length;
      return count > 0 ? [`${relative(APP_DIR, f)}:${count}`] : [];
    });
    expect(calls).toEqual(['src/ui/LookDetection.tsx:1']);
  });
});

describe('読み合わせの道具', () => {
  it.each([
    ['await fetch(url)', 'fetch('],
    ['val c = URL(u).openConnection() as HttpURLConnection', 'HttpURLConnection'],
    ['let s = URLSession.shared', 'URLSession'],
    ['import AsyncStorage from "@react-native-async-storage/async-storage"', 'AsyncStorage'],
    ['bitmap.compress(JPEG)  // Bitmap.compress(', ''],
    ['val rec = MediaRecorder()', 'MediaRecorder'],
  ])('言葉を見つける：%s', (line, expected) => {
    const found = findWords(line, [...NETWORK_WORDS, ...STORAGE_WORDS, ...MICROPHONE_WORDS]);
    if (expected === '') expect(found).toEqual([]);
    else expect(found).toContain(expected);
  });

  it('コメントの中の言葉は、数えない', () => {
    const source = ['// fetch(url) と OkHttp は使わない', '/* AsyncStorage と MediaStore\n  も使わない */', 'val x = 1'].join('\n');
    expect(findWords(source, [...NETWORK_WORDS, ...STORAGE_WORDS])).toEqual([]);
  });
});
