import * as fs from 'fs';
import * as path from 'path';
import {
  ANDROID_BACKUP_PLUGIN,
  ANDROID_LABEL_PLUGIN,
  ANDROID_SIGNING_PLUGIN,
  EXPO_NAME,
  EXPO_SCHEME,
  EXPO_SLUG,
  checkAll,
  checkBackupConfig,
  checkBuildNumbers,
  checkName,
  checkSecrets,
  checkVersion,
  checkMinSdk,
  checkNoTelemetry,
  checkOrientation,
  findPlugin,
} from '../../release/configCheck';

const root = path.resolve(__dirname, '../..');

/** 全部の決まりに合う見本。 */
function good() {
  return {
    expo: {
      name: 'nekoasobi',
      slug: 'nekoasobi',
      scheme: 'nekoasobi',
      version: '0.3.1',
      orientation: 'default',
      icon: './assets/icon/icon-light.png',
      ios: {
        supportsTablet: true,
        requireFullScreen: true,
        buildNumber: '18',
        usesAppleSignIn: true,
        icon: {
          light: './assets/icon/icon-light.png',
          dark: './assets/icon/icon-dark.png',
          tinted: './assets/icon/icon-tinted.png',
        },
        infoPlist: {
          CFBundleDisplayName: 'ネコあそび',
          NSCameraUsageDescription: 'カメラの使い道の文',
          ITSAppUsesNonExemptEncryption: false,
        },
      },
      android: {
        package: 'dev.nekoui.app',
        versionCode: 18,
        adaptiveIcon: {
          foregroundImage: './assets/icon/android-foreground.png',
          monochromeImage: './assets/icon/android-monochrome.png',
          backgroundColor: '#FFFFFF',
        },
      },
      plugins: [
        ['expo-build-properties', { android: { minSdkVersion: 31 } }],
        ['expo-secure-store', { configureAndroidBackup: false, faceIDPermission: false }],
        ANDROID_BACKUP_PLUGIN,
        ANDROID_SIGNING_PLUGIN,
        [ANDROID_LABEL_PLUGIN, { label: 'ネコあそび' }],
      ] as unknown[],
    },
  };
}
const goodPkg = () => ({ name: 'catcha', version: '0.3.1' });

function clone<T>(x: T): T {
  return JSON.parse(JSON.stringify(x));
}

describe('release/configCheck（設定のそろい。NFR10.2・T1）', () => {
  test('見本：全部の決まりに合う見本では、ずれがない', () => {
    const issues = checkAll({ appJson: good(), packageJson: goodPkg(), files: { 'app.json': '{}' }, exists: () => true });
    expect(issues).toEqual([]);
  });

  test('見本：版がずれると失敗する（app.json と package.json が違う・0.3.1 でない）', () => {
    expect(checkVersion(good(), { version: '0.2.0' }).length).toBeGreaterThan(0);
    // 前の版（0.3.0）のままでは、守る版（0.3.1）に合わない
    const previous = clone(good());
    previous.expo.version = '0.3.0';
    expect(checkVersion(previous, { version: '0.3.0' }).map((i) => i.rule)).toEqual(['version']);
    const old = clone(good());
    old.expo.version = '0.2.0';
    expect(checkVersion(old, { version: '0.2.0' }).map((i) => i.rule)).toEqual(['version']);
  });

  test('見本：ビルド番号がずれると失敗する（文字と数が違う・文字でない・0）', () => {
    const a = clone(good());
    a.expo.android.versionCode = 19;
    expect(checkBuildNumbers(a)).toHaveLength(1);
    const b = clone(good());
    (b.expo.ios as { buildNumber: unknown }).buildNumber = 18;
    expect(checkBuildNumbers(b).length).toBeGreaterThan(0);
    const c = clone(good());
    c.expo.android.versionCode = 0;
    expect(checkBuildNumbers(c).length).toBeGreaterThan(0);
  });

  test('見本：名前の決まり（expo.name は nekoasobi・表示の名前は iOS と Android で「ネコあそび」）', () => {
    const japaneseName = clone(good());
    japaneseName.expo.name = 'ネコあそび';
    expect(checkName(japaneseName).map((i) => i.message).join('')).toContain('app になる');
    const noIos = clone(good());
    delete (noIos.expo.ios.infoPlist as { CFBundleDisplayName?: string }).CFBundleDisplayName;
    expect(checkName(noIos).length).toBeGreaterThan(0);
    const mismatch = clone(good());
    mismatch.expo.plugins[4] = [ANDROID_LABEL_PLUGIN, { label: 'nekoasobi' }];
    expect(checkName(mismatch).length).toBeGreaterThan(0);
    const noLabel = clone(good());
    noLabel.expo.plugins.pop();
    expect(checkName(noLabel).length).toBeGreaterThan(0);
  });

  test('見本（U8）：name・slug・scheme が、どれも新しい名前（nekoasobi）のときは、名前の決まりを通る', () => {
    expect([EXPO_NAME, EXPO_SLUG, EXPO_SCHEME]).toEqual(['nekoasobi', 'nekoasobi', 'nekoasobi']);
    expect(checkName(good())).toEqual([]);
  });

  test('見本（U8）：scheme・slug・name が古い名前のとき、それぞれ失敗し、知らせに、どの値かが出る', () => {
    const oldScheme = clone(good());
    oldScheme.expo.scheme = 'nekoui';
    expect(checkName(oldScheme).map((i) => i.message)).toEqual([expect.stringContaining('expo.scheme')]);

    const oldSlug = clone(good());
    oldSlug.expo.slug = 'nekoui';
    expect(checkName(oldSlug).map((i) => i.message)).toEqual([expect.stringContaining('expo.slug')]);

    const oldName = clone(good());
    oldName.expo.name = 'CATCHA';
    expect(checkName(oldName).map((i) => i.message)).toEqual([expect.stringContaining('expo.name')]);

    // 項目がない・値が文字でないときも、通さない
    const missing = clone(good()) as { expo: Record<string, unknown> };
    delete missing.expo.scheme;
    missing.expo.slug = 5;
    expect(checkName(missing).map((i) => i.rule)).toEqual(['name', 'name']);
    // checkAll でも、名前のずれは見つかる（全体の道に載っている）
    expect(checkAll({ appJson: oldScheme, packageJson: goodPkg(), files: {}, exists: () => true }).map((i) => i.rule)).toEqual(['name']);
  });

  test('本物の app.json（U8）：name・slug・scheme が、configCheck の期待（EXPO_NAME・EXPO_SLUG・EXPO_SCHEME）と同じで、bundle id は変わっていない', () => {
    const expo = JSON.parse(fs.readFileSync(path.join(root, 'app.json'), 'utf8')).expo;
    expect({ name: expo.name, slug: expo.slug, scheme: expo.scheme }).toEqual({ name: EXPO_NAME, slug: EXPO_SLUG, scheme: EXPO_SCHEME });
    expect(expo.ios.bundleIdentifier).toBe('dev.nekoui.app');
  });

  test('見本：minSdkVersion が 31 でない・部品がないと失敗する。向きの設定が崩れると失敗する', () => {
    const sdk = clone(good());
    sdk.expo.plugins[0] = ['expo-build-properties', { android: { minSdkVersion: 24 } }];
    expect(checkMinSdk(sdk)).toHaveLength(1);
    const none = clone(good());
    none.expo.plugins.shift();
    expect(checkMinSdk(none)).toHaveLength(1);
    const orient = clone(good());
    orient.expo.orientation = 'portrait';
    orient.expo.ios.supportsTablet = false;
    orient.expo.ios.requireFullScreen = false as never;
    expect(checkOrientation(orient)).toHaveLength(3);
  });

  test('見本（T1）：控えの設定のずれ 3 つで、それぞれ失敗する', () => {
    expect(checkBackupConfig(good())).toEqual([]);

    const noPlugin = clone(good());
    noPlugin.expo.plugins = noPlugin.expo.plugins.filter((p) => !(Array.isArray(p) && p[0] === 'expo-secure-store'));
    expect(checkBackupConfig(noPlugin).map((i) => i.message).join('')).toContain('expo-secure-store の項目がない');

    const defaultBackup = clone(good());
    defaultBackup.expo.plugins[1] = ['expo-secure-store', { configureAndroidBackup: true }];
    expect(checkBackupConfig(defaultBackup).map((i) => i.message).join('')).toContain('configureAndroidBackup が false でない');

    const allowOff = clone(good());
    (allowOff.expo.android as { allowBackup?: boolean }).allowBackup = false;
    expect(checkBackupConfig(allowOff).map((i) => i.message).join('')).toContain('allowBackup');
  });

  test('見本：秘密の鍵の形が入っていると失敗し、知らせに値が出ない', () => {
    const secret = 'sb_secret_abc123SHOULD_NOT_APPEAR';
    const issues = checkSecrets({ 'app.json': `{"k":"${secret}"}`, 'ok.txt': 'service-role は別の文字' });
    expect(issues).toHaveLength(1);
    expect(issues[0].message).toContain('app.json');
    expect(JSON.stringify(issues)).not.toContain('SHOULD_NOT_APPEAR');
    expect(checkSecrets({ a: '-----BEGIN PRIVATE KEY-----' })).toHaveLength(1);
    expect(checkSecrets({ a: 'role: service_role' })).toHaveLength(1);
  });

  test('見本：アイコンの指す先のファイルがないと失敗する・署名の部品や Apple の設定がないと失敗する', () => {
    const missing = checkAll({
      appJson: good(),
      packageJson: goodPkg(),
      files: {},
      exists: (p) => !p.includes('tinted'),
    });
    expect(missing.map((i) => i.rule)).toEqual(['icon']);
    const noSigning = clone(good());
    noSigning.expo.plugins = noSigning.expo.plugins.filter((p) => p !== ANDROID_SIGNING_PLUGIN);
    noSigning.expo.ios.usesAppleSignIn = false;
    const rules = checkAll({ appJson: noSigning, packageJson: goodPkg(), files: {}, exists: () => true }).map((i) => i.rule);
    expect(rules).toEqual(expect.arrayContaining(['signing', 'ios']));
  });

  test('見本（NFR11.1）：落ちた知らせ・使い方の数・広告の部品が入っていると失敗する', () => {
    expect(checkNoTelemetry(goodPkg())).toEqual([]);
    const bad = { ...goodPkg(), dependencies: { 'sentry-expo': '1', '@react-native-firebase/crashlytics': '1', expo: '1' } };
    expect(checkNoTelemetry(bad).map((i) => i.message).join('')).toContain('sentry-expo');
    expect(checkNoTelemetry(bad)).toHaveLength(2);
    const dev = { devDependencies: { 'react-native-google-mobile-ads': '1' } };
    expect(checkNoTelemetry(dev)).toHaveLength(1);
  });

  test('findPlugin：名前だけの書き方と、設定つきの書き方のどちらも読める', () => {
    const expo = { plugins: ['a', ['b', { x: 1 }]] };
    expect(findPlugin(expo, 'a')).toEqual({});
    expect(findPlugin(expo, 'b')).toEqual({ x: 1 });
    expect(findPlugin(expo, 'c')).toBeUndefined();
  });

  test('本物のファイル：app.json と package.json が、全部の決まりに合う', () => {
    const appJson = JSON.parse(fs.readFileSync(path.join(root, 'app.json'), 'utf8'));
    const packageJson = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
    const issues = checkAll({
      appJson,
      packageJson,
      files: {
        'app.json': fs.readFileSync(path.join(root, 'app.json'), 'utf8'),
        'package.json': fs.readFileSync(path.join(root, 'package.json'), 'utf8'),
      },
      exists: (p) => fs.existsSync(path.join(root, p)),
    });
    expect(issues).toEqual([]);
  });
});
