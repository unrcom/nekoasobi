/**
 * U2（FR7.2・BR2.1・NFR1.14）ログインの暗号文は、控え（バックアップ）に入らない。AsyncStorage の部品（2.2.0）が、iOS で入れ物のフォルダを、
 * もともと控えから外す。U2 は新しい部品を作らず、**この既定を切らないこと**を守る（`RCTAsyncStorageExcludeFromBackup` を false にする書き込みがないこと）。
 *
 * 何を見て、何が落ちるか：
 * - `app.json`：キーの名前そのものが、どこにも書かれていないこと（`ios.infoPlist`・プラグインの設定を含む）。書かれていたら、落ちる
 * - `ios/<アプリ名>/Info.plist`：**`ios/` は git に記録しない**（`expo prebuild` で作る）。`ios/` がある所（この Mac など）では、キーがない・または true であることを見て、
 *   false なら落ちる。`ios/` がない所では、この確かめは **skip と数える**（通ったことにしない）。そのときの守りは、上の `app.json` の確かめ
 *   （prebuild は Info.plist を `app.json` から作る）と、下の部品の本体の確かめ
 * - 部品の本体（`RNCAsyncStorage.mm`）：キーがなければ「外す」にする既定が、今の版に残っていること。部品の版を上げて、既定が変わったら、落ちる
 *   （版を上げる単位が見る）。`node_modules` がなければ、落ちる（依存を入れてあることが前提）
 * 実機・シミュレーターで、フォルダに印が付いていること（`NSURLIsExcludedFromBackupKey`）は、本人が行う確かめ（先に、印のない別のフォルダで「ない」を見る）
 */
import { existsSync, readdirSync, readFileSync } from 'fs';
import { join } from 'path';

const ROOT = join(__dirname, '..', '..');
const KEY = 'RCTAsyncStorageExcludeFromBackup';

describe('U2 ログインの暗号文を控えに入れない：AsyncStorage の既定を切らない（BR2.1）', () => {
  it('app.json に、控えから外す設定のキーがない（ios.infoPlist にも、プラグインの設定にも）', () => {
    const text = readFileSync(join(ROOT, 'app.json'), 'utf8');
    expect(text).not.toContain(KEY);
    const app = JSON.parse(text) as { expo: { ios?: { infoPlist?: Record<string, unknown> } } };
    expect(Object.keys(app.expo.ios?.infoPlist ?? {})).not.toContain(KEY);
  });

  const iosDir = join(ROOT, 'ios');
  const plists = existsSync(iosDir)
    ? readdirSync(iosDir, { withFileTypes: true })
        .filter((d) => d.isDirectory())
        .map((d) => join(iosDir, d.name, 'Info.plist'))
        .filter((p) => existsSync(p))
    : [];
  // ios/ がない所では skip（通ったことにしない）。ある所では、Info.plist を読む
  (plists.length > 0 ? it : it.skip)('ios/ の Info.plist：キーがない、または true（false にしていない）。ios/ がない所では skip', () => {
    for (const p of plists) {
      const plist = readFileSync(p, 'utf8');
      const at = plist.indexOf(`<key>${KEY}</key>`);
      if (at < 0) continue; // キーがない = 部品の既定（外す）
      const after = plist.slice(at + `<key>${KEY}</key>`.length).trimStart();
      expect(after.startsWith('<true/>')).toBe(true);
    }
  });

  it('Info.plist の読み方の見本：false にしている plist は、ここの確かめで見つかる（見え方の確かめ）', () => {
    const bad = `<plist><dict><key>${KEY}</key><false/></dict></plist>`;
    const at = bad.indexOf(`<key>${KEY}</key>`);
    expect(at).toBeGreaterThanOrEqual(0);
    expect(bad.slice(at + `<key>${KEY}</key>`.length).trimStart().startsWith('<true/>')).toBe(false);
  });

  it('部品の本体（2.2.0）：キーがなければ「外す」を既定にしている。部品の版を上げたとき、既定が変わっていないかを、ここで見る', () => {
    const pkg = JSON.parse(readFileSync(join(ROOT, 'node_modules', '@react-native-async-storage', 'async-storage', 'package.json'), 'utf8')) as { version: string };
    expect(pkg.version).toBe('2.2.0');
    const mm = readFileSync(join(ROOT, 'node_modules', '@react-native-async-storage', 'async-storage', 'ios', 'RNCAsyncStorage.mm'), 'utf8');
    expect(mm).toContain(`objectForInfoDictionaryKey:@"${KEY}"`);
    expect(mm).toMatch(/if \(isExcludedFromBackup == nil\) \{[\s\S]{0,200}isExcludedFromBackup = @YES;/);
    expect(mm).toContain('NSURLIsExcludedFromBackupKey');
  });
});
