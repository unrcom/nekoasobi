/**
 * 音のファイルの作り（0.4.0 U10。`scripts/make-sounds.mjs`・`assets/sounds/`。BR6.1・BR6.2・TD5）。
 * 作った WAV のヘッダ（16bit・モノラル・22050 Hz）と長さ・音が入っていること（無音でない・はみ出さない）を、実際のファイルで見る。
 * 聞こえ方（高さ・音色）は、自動テストでは見えない（2026-12-13 の調整で、本人が聞いて決める）。
 */
import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';

const ROOT = join(__dirname, '../..');
const SOUNDS_DIR = join(ROOT, 'assets/sounds');

type Wav = { riff: string; wave: string; fmt: string; format: number; channels: number; sampleRate: number; bits: number; dataTag: string; dataSize: number; fileSize: number; riffSize: number; peak: number; ms: number; audibleMs: number };

function readWav(file: string): Wav {
  const b = readFileSync(join(SOUNDS_DIR, file));
  const dataSize = b.readUInt32LE(40);
  let peak = 0;
  let lastSound = 0; // 最後に 0 でない値がある所（音が入っている長さ。後ろの無音は数えない）
  for (let i = 0; i < dataSize / 2; i += 1) {
    const v = b.readInt16LE(44 + i * 2);
    peak = Math.max(peak, Math.abs(v) / 32767);
    if (v !== 0) lastSound = i + 1;
  }
  const sampleRate = b.readUInt32LE(24);
  return {
    riff: b.toString('ascii', 0, 4),
    wave: b.toString('ascii', 8, 12),
    fmt: b.toString('ascii', 12, 16),
    format: b.readUInt16LE(20),
    channels: b.readUInt16LE(22),
    sampleRate,
    bits: b.readUInt16LE(34),
    dataTag: b.toString('ascii', 36, 40),
    dataSize,
    fileSize: b.length,
    riffSize: b.readUInt32LE(4),
    peak,
    ms: Math.floor(((dataSize / 2) * 1000) / sampleRate),
    audibleMs: Math.floor((lastSound * 1000) / sampleRate),
  };
}

const NEW_FILES = ['ball-bounce.wav', 'kedama.wav'];
const OLD_FILES = ['teaser.wav', 'string.wav', 'tail.wav', 'mouse-te.wav', 'mouse-ke.wav', 'startle.wav', 'bird-hop.wav', 'bird-flap.wav'];

describe('U10 音のファイルの作り（make-sounds.mjs と assets/sounds）', () => {
  it('BR6.1: 新しい 2 つ（ball-bounce.wav・kedama.wav）が、assets/sounds にあり、make-sounds.mjs の書き出しの表にも入っている', () => {
    const files = readdirSync(SOUNDS_DIR);
    for (const name of NEW_FILES) expect(files).toContain(name);
    const script = readFileSync(join(ROOT, 'scripts/make-sounds.mjs'), 'utf8');
    for (const name of NEW_FILES) expect(script).toContain(`'${name}':`);
    // 外の素材を使わない（計算だけで書き出す）：ネットワーク・外のファイルの読み込みがない
    expect(script).not.toMatch(/fetch\(|https?:\/\/|readFileSync|createReadStream/);
  });

  it('BR6.1: 新しい 2 つの形式は、16bit・モノラル・22050 Hz の PCM（今ある音と同じ）。ヘッダの大きさがファイルの大きさと合う', () => {
    for (const name of NEW_FILES) {
      const wav = readWav(name);
      expect({ name, ...wav }).toMatchObject({ riff: 'RIFF', wave: 'WAVE', fmt: 'fmt ', format: 1, channels: 1, sampleRate: 22050, bits: 16, dataTag: 'data' });
      expect(wav.fileSize).toBe(44 + wav.dataSize);
      expect(wav.riffSize).toBe(36 + wav.dataSize);
    }
  });

  it('BR6.2: ボールの音は 0.3 秒以下、けだまの音は 0.5 秒以下（ともに、短すぎない：0.1 秒より長い）', () => {
    const ball = readWav('ball-bounce.wav');
    const kedama = readWav('kedama.wav');
    expect(ball.audibleMs).toBeGreaterThan(100);
    expect(ball.audibleMs).toBeLessThanOrEqual(300);
    expect(kedama.audibleMs).toBeGreaterThan(100);
    expect(kedama.audibleMs).toBeLessThanOrEqual(500);
  });

  it('0.4.0 の REDMI の実機：どの音も、後ろに無音を足して、全体を 1.2 秒にそろえてある（Android の AudioTrack のバッファの上限 0.75 秒より十分長い）。音は、その手前で終わる', () => {
    const files = readdirSync(SOUNDS_DIR).filter((n) => n.endsWith('.wav'));
    expect(files.sort()).toEqual([...NEW_FILES, ...OLD_FILES].sort()); // 余分な音のファイルを置かない（使わない物は、配る版に入る）
    for (const name of files) {
      const wav = readWav(name);
      expect({ name, ms: wav.ms }).toEqual({ name, ms: 1200 });
      expect({ name, audibleBelowBuffer: wav.audibleMs < 750 }).toEqual({ name, audibleBelowBuffer: true }); // 音は、無音の手前で終わる
    }
  });

  it('`make-sounds.mjs` は、書き出す前に無音を足す（足さない作りに戻すと、この試験が落ちる）', () => {
    const script = readFileSync(join(ROOT, 'scripts/make-sounds.mjs'), 'utf8');
    expect(script).toContain('const PADDED_SEC = 1.2;');
    expect(script).toMatch(/PADDED_SEC\)/);
  });

  it('BR6.1: 新しい 2 つは、無音でなく、はみ出さない（いちばん大きい値が 0.1 より大きく、1 以下）', () => {
    for (const name of NEW_FILES) {
      const { peak } = readWav(name);
      expect({ name, loud: peak > 0.1, within: peak <= 1 }).toEqual({ name, loud: true, within: true });
    }
  });

  it('BR6.1: 新しい 2 つは、今ある音と聞き分けられる別の音（ファイルの中身が、ボヨーン・チッと同じでない）', () => {
    const bytes = (name: string) => readFileSync(join(SOUNDS_DIR, name));
    expect(bytes('ball-bounce.wav').equals(bytes('bird-hop.wav'))).toBe(false);
    expect(bytes('kedama.wav').equals(bytes('teaser.wav'))).toBe(false);
    expect(bytes('ball-bounce.wav').equals(bytes('kedama.wav'))).toBe(false);
  });

  it('TD5: 今ある 8 つの音のファイルが壊れていない（ヘッダが 16bit・モノラル・22050 Hz の PCM で、大きさが合い、音が入っている）', () => {
    for (const name of OLD_FILES) {
      const wav = readWav(name);
      expect({ name, ...wav }).toMatchObject({ riff: 'RIFF', wave: 'WAVE', format: 1, channels: 1, sampleRate: 22050, bits: 16, dataTag: 'data' });
      expect(wav.fileSize).toBe(44 + wav.dataSize);
      expect(wav.peak).toBeGreaterThan(0.1);
    }
  });
});
