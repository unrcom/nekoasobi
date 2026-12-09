/**
 * U4 許可の状態を、聞かずに読む口（`src/play/cameraPermission.ts`）。名前の頭の `V4U4-BR<番号>:` は、どの決まりの試験かを示す。
 * 本物の値（iOS・Android の実機が返す値・入れ直したあとの値）は、ここでは確かめられない（Build and Test の実機）。
 * 「4 つの値が返る」の確かめは、先に「許可ずみ」を見てから「断った」などを見る（NFR8.6）。
 */
import { readFileSync } from 'fs';
import { join } from 'path';

import { readCameraPermissionStatus } from '../../src/play/cameraPermission';

/** 見分けの部品の偽物：`cameraPermissionStatus` を持つ持ち主 `VisionCamera` を返す */
function visionCameraWith(status: unknown) {
  return { VisionCamera: { cameraPermissionStatus: status } };
}

describe('V4U4-BR4.2: 許可の状態の読み（4 つの値と読めない）', () => {
  it('V4U4-BR4.2: 先に「許可ずみ」を読み、次に「断った」「制限」「まだ聞いていない」を読む（値は OS の答えのまま）', () => {
    expect(readCameraPermissionStatus(() => visionCameraWith('authorized'))).toBe('authorized');
    expect(readCameraPermissionStatus(() => visionCameraWith('denied'))).toBe('denied');
    expect(readCameraPermissionStatus(() => visionCameraWith('restricted'))).toBe('restricted');
    expect(readCameraPermissionStatus(() => visionCameraWith('not-determined'))).toBe('not-determined');
  });

  it('V4U4-BR4.2: 部品がない（読み込みが投げる・何も返らない・持ち主がない）ときは、読めない', () => {
    expect(
      readCameraPermissionStatus(() => {
        throw new Error('module not found');
      }),
    ).toBe('unreadable');
    expect(readCameraPermissionStatus(() => undefined)).toBe('unreadable');
    expect(readCameraPermissionStatus(() => null)).toBe('unreadable');
    expect(readCameraPermissionStatus(() => ({}))).toBe('unreadable');
    expect(readCameraPermissionStatus(() => ({ VisionCamera: null }))).toBe('unreadable');
  });

  it('V4U4-BR4.2: 値を読む呼び出しが投げたとき・知らない値・文字でない値のときは、読めない（「まだ聞いていない」と混ぜない）', () => {
    const throwing = {
      VisionCamera: {
        get cameraPermissionStatus(): string {
          throw new Error('native getter failed');
        },
      },
    };
    expect(readCameraPermissionStatus(() => throwing)).toBe('unreadable');
    for (const weird of ['granted', 'AUTHORIZED', '', undefined, null, 1, true, {}]) {
      expect(readCameraPermissionStatus(() => visionCameraWith(weird))).toBe('unreadable');
    }
  });

  it('V4U4-BR4.4: 許可を頼む関数を呼ばない：持ち主が持つ頼みの関数は、読んでも 0 回', () => {
    const requestCameraPermission = jest.fn(async () => true);
    const owner = { cameraPermissionStatus: 'authorized', requestCameraPermission };
    expect(readCameraPermissionStatus(() => ({ VisionCamera: owner }))).toBe('authorized');
    expect(requestCameraPermission).not.toHaveBeenCalled();
  });

  it('V4U4-BR4.4: 値を持ち主の持ち物として読む（持ち主を切り離さない）：持ち主の this が、読むとき持ち主のまま', () => {
    const seen: unknown[] = [];
    const owner = {
      get cameraPermissionStatus() {
        seen.push(this);
        return 'denied';
      },
    };
    expect(readCameraPermissionStatus(() => ({ VisionCamera: owner }))).toBe('denied');
    expect(seen).toEqual([owner]);
  });

  it('V4U4-NFR5.2: 部品は、渡された load を呼んだときだけ読み込む（読む関数を呼ぶまで、load は 0 回。1 回読むと 1 回）', () => {
    const load = jest.fn(() => visionCameraWith('authorized'));
    expect(load).not.toHaveBeenCalled();
    expect(readCameraPermissionStatus(load)).toBe('authorized');
    expect(load).toHaveBeenCalledTimes(1);
  });
});

describe('V4U4-NFR5.1: 読み合わせ（許可の頼み・映像・通信の言葉がない）', () => {
  const source = readFileSync(join(__dirname, '../../src/play/cameraPermission.ts'), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1');

  it('V4U4-NFR5.2: 許可を頼む関数（requestCameraPermission）の呼び出しも、取り出しもない。見分けの部品の名前も、src/play の中に置かない（U8-UT-16 と同じ）', () => {
    expect(source).not.toMatch(/requestCameraPermission/);
    expect(source).not.toMatch(/react-native-vision-camera/);
  });

  it('V4U4-NFR5.1: コマ・映像・見分けの関数・通信・保存の言葉がない（読むのは、許可の状態の 1 つの値だけ）', () => {
    for (const word of ['useFrameOutput', 'getNativeBuffer', 'detectLook', 'look-detector', 'fetch(', 'AsyncStorage', 'supabase', 'Camera ']) {
      expect(source).not.toContain(word);
    }
  });
});
