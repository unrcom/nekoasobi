/**
 * U4 本物の「許可の状態を読む口」（`src/ui/cameraPermissionSource.ts`）。名前の頭の `V4U4-NFR5.2:` は、どの要件の試験かを示す。
 * 見分けの部品は、呼ばれたときだけ読み込む（ファイルを読み込んだだけでは、読み込まない）。許可を頼む関数は、呼ばない・取り出さない。
 * 本物の部品が返す値（iOS・Android の実機）は、Node の試験では確かめられない（Build and Test の実機）。ここでは、部品の偽物で、読み込みの時と、読み方を見る。
 */
import { readFileSync } from 'fs';
import { join } from 'path';

describe('V4U4-NFR5.2: 見分けの部品を、読むときだけ読み込む', () => {
  afterEach(() => {
    jest.dontMock('react-native-vision-camera');
  });

  it('V4U4-NFR5.2: ファイルを読み込んだだけでは、部品を読み込まない。読む関数を呼ぶたびに 1 回ずつ、部品の持ち主の値だけを読む', () => {
    const factory = jest.fn(() => ({ VisionCamera: { cameraPermissionStatus: 'authorized' } }));
    jest.isolateModules(() => {
      jest.doMock('react-native-vision-camera', factory);
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const mod = require('../../src/ui/cameraPermissionSource') as typeof import('../../src/ui/cameraPermissionSource');
      expect(factory).not.toHaveBeenCalled(); // 起動で全員が読み込まない
      expect(mod.readDeviceCameraPermission()).toBe('authorized');
      expect(factory).toHaveBeenCalledTimes(1);
    });
  });

  it('V4U4-NFR5.2: 許可を頼む関数を持つ部品でも、頼みは呼ばない（読むのは cameraPermissionStatus だけ）', () => {
    const requestCameraPermission = jest.fn(async () => true);
    jest.isolateModules(() => {
      jest.doMock('react-native-vision-camera', () => ({ VisionCamera: { cameraPermissionStatus: 'denied', requestCameraPermission } }));
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const mod = require('../../src/ui/cameraPermissionSource') as typeof import('../../src/ui/cameraPermissionSource');
      expect(mod.readDeviceCameraPermission()).toBe('denied');
    });
    expect(requestCameraPermission).not.toHaveBeenCalled();
  });

  it('V4U4-NFR5.2: 部品が読み込めなくても（Node の試験では本物の部品は動かない）投げず、読めない', () => {
    jest.isolateModules(() => {
      jest.doMock('react-native-vision-camera', () => {
        throw new Error('native module missing');
      });
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const mod = require('../../src/ui/cameraPermissionSource') as typeof import('../../src/ui/cameraPermissionSource');
      expect(mod.readDeviceCameraPermission()).toBe('unreadable');
    });
  });

  it('V4U4-NFR5.2: 読み合わせ：許可を頼む関数の名前を、このファイルに書かない（許可を頼むのは LookDetection.tsx の 1 か所）', () => {
    const source = readFileSync(join(__dirname, '../../src/ui/cameraPermissionSource.ts'), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1');
    expect(source).not.toMatch(/requestCameraPermission/);
    expect(source).not.toMatch(/useFrameOutput|getNativeBuffer|detectLook|look-detector/);
  });
});
