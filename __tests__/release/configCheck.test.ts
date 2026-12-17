import * as fs from 'fs';
import * as path from 'path';
import {
  ANDROID_BACKUP_PLUGIN,
  ANDROID_LABEL_PLUGIN,
  ANDROID_SIGNING_PLUGIN,
  EXPECTED_BUNDLE_ID,
  EXPO_NAME,
  EXPO_SCHEME,
  EXPO_SLUG,
  checkAll,
  checkBackupConfig,
  checkBuildNumbers,
  checkBundleId,
  checkName,
  checkSecrets,
  checkVersion,
  checkMinSdk,
  checkNoTelemetry,
  checkOrientation,
  findPlugin,
} from '../../release/configCheck';
import { OLD_BUNDLE_ID_SAMPLE } from './oldBundleIdSample';

const root = path.resolve(__dirname, '../..');

/** 全部の決まりに合う見本。 */
function good() {
  return {
    expo: {
      name: 'nekoasobi',
      slug: 'nekoasobi',
      scheme: 'nekoasobi',
      version: '1.0.0',
      orientation: 'default',
      icon: './assets/icon/icon-light.png',
      ios: {
        supportsTablet: true,
        requireFullScreen: true,
        bundleIdentifier: 'com.llamune.nekoasobi',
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
        package: 'com.llamune.nekoasobi',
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
const goodPkg = () => ({ name: 'catcha', version: '1.0.0' });

function clone<T>(x: T): T {
  return JSON.parse(JSON.stringify(x));
}

describe('release/configCheck（設定のそろい。NFR10.2・T1）', () => {
  test('見本：全部の決まりに合う見本では、ずれがない', () => {
    const issues = checkAll({ appJson: good(), packageJson: goodPkg(), files: { 'app.json': '{}' }, exists: () => true });
    expect(issues).toEqual([]);
  });

  test('見本：版がずれると失敗する（app.json と package.json が違う・1.0.0 でない）', () => {
    expect(checkVersion(good(), { version: '0.2.0' }).length).toBeGreaterThan(0);
    // 前の版（0.4.0・0.3.1）のままでは、守る版（1.0.0）に合わない
    const beforeV1 = clone(good());
    beforeV1.expo.version = '0.4.0';
    expect(checkVersion(beforeV1, { version: '0.4.0' }).map((i) => i.rule)).toEqual(['version']);
    const previous = clone(good());
    previous.expo.version = '0.3.1';
    expect(checkVersion(previous, { version: '0.3.1' }).map((i) => i.rule)).toEqual(['version']);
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

  test('本物の app.json（U8・U5）：name・slug・scheme が、configCheck の期待（EXPO_NAME・EXPO_SLUG・EXPO_SCHEME）と同じで、bundle id は新しい値（EXPECTED_BUNDLE_ID）', () => {
    const expo = JSON.parse(fs.readFileSync(path.join(root, 'app.json'), 'utf8')).expo;
    expect({ name: expo.name, slug: expo.slug, scheme: expo.scheme }).toEqual({ name: EXPO_NAME, slug: EXPO_SLUG, scheme: EXPO_SCHEME });
    expect(expo.ios.bundleIdentifier).toBe(EXPECTED_BUNDLE_ID);
    expect(EXPECTED_BUNDLE_ID).toBe('com.llamune.nekoasobi');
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

// ---- ここから u4-checks（NFR1.2・NFR1.4・NFR4.4・NFR3.1・NFR6.1）で足した試験。上は、変えていない ----
import { EXPECTED_VERSION } from '../../release/configCheck';

/** 試験の中で組み立てた、偽の古い形の鍵（`eyJ` で始まり、`.` で区切った 3 つ）。本物の鍵ではない。 */
const FAKE_HEADER = ['eyJ', 'hbGciOiJIUzI1NiJ9'].join('');
const FAKE_PAYLOAD = ['eyJ', 'zdWIiOiJGQUtFLU5PVC1BLUtFWSJ9'].join('');
const FAKE_SIGNATURE = 'ZmFrZXNpZ25hdHVyZS1ub3QtcmVhbF8';
const FAKE_JWT = [FAKE_HEADER, FAKE_PAYLOAD, FAKE_SIGNATURE].join('.');

describe('u4-checks：秘密の検査の古い形の鍵（eyJ…。NFR1.2・NFR1.4）', () => {
  test('3 つに分かれた eyJ… は、見つける。知らせには、場所と形の名前（jwt）だけで、値の文字が入らない', () => {
    const issues = checkSecrets({ 'apps/catcha/app.json': `{"k":"${FAKE_JWT}"}` });
    expect(issues).toEqual([{ rule: 'secret', message: 'apps/catcha/app.json に秘密の鍵の形（jwt）がある' }]);
    const text = JSON.stringify(issues);
    for (const part of [FAKE_HEADER, FAKE_PAYLOAD, FAKE_SIGNATURE, FAKE_JWT]) expect(text).not.toContain(part);
  });

  test('役（role）が anon でも service_role でも、文字 service_role が見えなくても、同じに見つける（役には関わらない）', () => {
    const anon = [FAKE_HEADER, ['eyJ', 'yb2xlIjoiYW5vbiJ9'].join(''), FAKE_SIGNATURE].join('.');
    expect(checkSecrets({ a: `key=${anon}` }).map((i) => i.message)).toEqual(['a に秘密の鍵の形（jwt）がある']);
    expect(checkSecrets({ a: `key=${FAKE_JWT}` })).toHaveLength(1);
  });

  test('各部の文字は、英数字・`-`・`_`。この文字だけで続く 3 つの形を見つける', () => {
    const dashed = ['eyJ' + 'a-b_c', 'x-y_z', 'p-q_r'].join('.');
    expect(checkSecrets({ a: dashed })).toHaveLength(1);
  });

  test('2 つ以下に分かれた形・短い eyJ の文字・`.` が足りない形は、見つけない', () => {
    expect(checkSecrets({ a: `${FAKE_HEADER}.${FAKE_PAYLOAD}` })).toEqual([]);
    expect(checkSecrets({ a: FAKE_HEADER })).toEqual([]);
    expect(checkSecrets({ a: 'eyJ' })).toEqual([]);
    expect(checkSecrets({ a: 'eyJ.abc.def' })).toEqual([]); // 1 つ目の部が `eyJ` だけ（中身がない）
    expect(checkSecrets({ a: `${FAKE_HEADER}..${FAKE_SIGNATURE}` })).toEqual([]); // 真ん中が空
  });

  test('今の 3 つの形（service_role・sb_secret_・PRIVATE KEY）も、そのまま見つける', () => {
    for (const [text, shape] of [
      ['role: service_role', 'service_role'],
      ['key=sb_secret_FAKE', 'sb_secret_'],
      ['-----BEGIN RSA PRIVATE KEY-----', 'PRIVATE KEY'],
    ]) {
      expect(checkSecrets({ f: text }).map((i) => i.message)).toEqual([`f に秘密の鍵の形（${shape}）がある`]);
    }
  });

  test('checkAll の中でも、eyJ… の鍵は、見つかる（全体の道に載っている）', () => {
    const issues = checkAll({ appJson: good(), packageJson: goodPkg(), files: { '.env.example': `X=${FAKE_JWT}` }, exists: () => true });
    expect(issues.map((i) => i.rule)).toEqual(['secret']);
    expect(JSON.stringify(issues)).not.toContain(FAKE_SIGNATURE);
  });
});

describe('u4-checks：版の検査の 3 者そろい（app.json・package.json・EXPECTED_VERSION。NFR4.4・FR10.5）', () => {
  test('守る版は 1.0.0（U5 で、0.4.0 から上げた）', () => {
    expect(EXPECTED_VERSION).toBe('1.0.0');
  });

  test('3 つそろう → 通る（知らせが空）', () => {
    expect(checkVersion(good(), goodPkg())).toEqual([]);
  });

  test('package.json だけ違う → package.json の名前が出る（app.json・守る版は同じ）', () => {
    const issues = checkVersion(good(), { version: '0.5.0' });
    expect(issues).toHaveLength(1);
    expect(issues[0].message).toContain('package.json');
    expect(issues[0].message).toContain('だけが違う');
    expect(issues[0].message).toContain('0.5.0');
    expect(issues[0].message).not.toMatch(/^app\.json/);
  });

  test('app.json だけ違う → app.json の名前が出る（package.json・守る版は同じ）', () => {
    const a = clone(good());
    a.expo.version = '0.5.0';
    const issues = checkVersion(a, goodPkg());
    expect(issues).toHaveLength(1);
    expect(issues[0].message).toMatch(/^app\.json の version（0\.5\.0）だけが違う/);
    expect(issues[0].message).toContain('package.json と守る版 EXPECTED_VERSION');
  });

  test('app.json と package.json は同じで、守る版（EXPECTED_VERSION）と違う → 守る版の名前が出る', () => {
    const a = clone(good());
    a.expo.version = '0.4.0';
    const issues = checkVersion(a, { version: '0.4.0' });
    expect(issues).toHaveLength(1);
    expect(issues[0].message).toContain('EXPECTED_VERSION');
    expect(issues[0].message).toContain('app.json と package.json');
    expect(issues[0].message).toContain('どちらも 0.4.0');
  });

  test('3 つとも違う → 3 つの名前が出る。版がない・文字でないときも、「なし」と出る', () => {
    const a = clone(good());
    a.expo.version = '0.5.0';
    const all = checkVersion(a, { version: '0.6.0' });
    expect(all).toHaveLength(1);
    expect(all[0].message).toMatch(/3 つとも違う.*app\.json.*0\.5\.0.*package\.json.*0\.6\.0.*EXPECTED_VERSION/);
    const none = checkVersion({ expo: {} }, {});
    expect(none).toHaveLength(1);
    expect(none[0].message).toContain('なし');
    const asNumber = checkVersion({ expo: { version: 4 } }, goodPkg());
    expect(asNumber[0].message).toContain('app.json の version（なし）だけが違う');
  });

  test('checkAll の中でも、版のずれは、rule が version で見つかる', () => {
    const issues = checkAll({ appJson: good(), packageJson: { name: 'catcha', version: '0.5.0' }, files: {}, exists: () => true });
    expect(issues.map((i) => i.rule)).toEqual(['version']);
  });
});

describe('u4-checks：消さずに残す検査（NFR3.1・NFR6.1）', () => {
  test('Android の設定の検査（minSdk・backup・signing）と、外へ送る部品の検査が、checkAll に残っている', () => {
    const broken = clone(good());
    broken.expo.plugins = broken.expo.plugins.filter(
      (p) => !(Array.isArray(p) && (p[0] === 'expo-build-properties' || p[0] === 'expo-secure-store')) && p !== ANDROID_SIGNING_PLUGIN && p !== ANDROID_BACKUP_PLUGIN,
    );
    const pkg = { name: 'catcha', version: '1.0.0', dependencies: { 'sentry-expo': '1' } };
    const rules = checkAll({ appJson: broken, packageJson: pkg, files: {}, exists: () => true }).map((i) => i.rule);
    expect(rules).toEqual(expect.arrayContaining(['minSdk', 'backup', 'signing', 'telemetry']));
  });
});

describe('u5：iOS の bundle id（EXPECTED_BUNDLE_ID）・版 1.0.0・ビルド番号（FR2.1・FR10.5・NFR1.2・NFR4.3）', () => {
  test('守る bundle id は com.llamune.nekoasobi。app.json の値が同じなら通る', () => {
    expect(EXPECTED_BUNDLE_ID).toBe('com.llamune.nekoasobi');
    expect(checkBundleId(good())).toEqual([]);
  });

  test('古い bundle id に戻ると止まる。知らせは 1 つで、rule は bundleId。守る値と、今の値が出る', () => {
    const old = clone(good());
    old.expo.ios.bundleIdentifier = OLD_BUNDLE_ID_SAMPLE;
    const issues = checkBundleId(old);
    expect(issues).toHaveLength(1);
    expect(issues[0].rule).toBe('bundleId');
    expect(issues[0].message).toContain(OLD_BUNDLE_ID_SAMPLE);
    expect(issues[0].message).toContain(EXPECTED_BUNDLE_ID);
    expect(issues[0].message).toContain('EXPECTED_BUNDLE_ID');
  });

  test('項目がない・文字でない・ios ごとない・1 文字違う・大文字になっている → どれも止まる', () => {
    const missing = clone(good());
    delete (missing.expo.ios as { bundleIdentifier?: string }).bundleIdentifier;
    expect(checkBundleId(missing).map((i) => i.message).join('')).toContain('なし');
    const notString = clone(good()) as { expo: { ios: { bundleIdentifier: unknown } } };
    notString.expo.ios.bundleIdentifier = 5;
    expect(checkBundleId(notString)).toHaveLength(1);
    expect(checkBundleId({ expo: {} })).toHaveLength(1);
    expect(checkBundleId(null)).toHaveLength(1);
    for (const bad of [`${EXPECTED_BUNDLE_ID}x`, EXPECTED_BUNDLE_ID.toUpperCase(), ` ${EXPECTED_BUNDLE_ID}`, 'com.example.nekoasobi']) {
      const app = clone(good());
      app.expo.ios.bundleIdentifier = bad;
      expect(checkBundleId(app)).toHaveLength(1);
    }
  });

  test('checkAll の中でも、bundle id のずれは、rule が bundleId で見つかる（全体の道に載っている）', () => {
    const old = clone(good());
    old.expo.ios.bundleIdentifier = OLD_BUNDLE_ID_SAMPLE;
    expect(checkAll({ appJson: old, packageJson: goodPkg(), files: {}, exists: () => true }).map((i) => i.rule)).toEqual(['bundleId']);
  });

  test('1.0.0 の 3 者そろい：app.json・package.json・EXPECTED_VERSION が 1.0.0 で、通る', () => {
    expect(checkVersion({ expo: { version: '1.0.0' } }, { version: '1.0.0' })).toEqual([]);
    // 1 つでも違えば、止まる（1.0.1・1.0 も通さない）
    expect(checkVersion({ expo: { version: '1.0.1' } }, { version: '1.0.0' })).toHaveLength(1);
    expect(checkVersion({ expo: { version: '1.0.0' } }, { version: '1.0' })).toHaveLength(1);
  });

  test('ビルド番号 49：iOS の文字（"49"）と Android の数（49）が同じなら通り、1 つずれると止まる', () => {
    const same = clone(good());
    same.expo.ios.buildNumber = '49';
    same.expo.android.versionCode = 49;
    expect(checkBuildNumbers(same)).toEqual([]);
    const off = clone(same);
    off.expo.android.versionCode = 50;
    expect(checkBuildNumbers(off).map((i) => i.rule)).toEqual(['buildNumber']);
  });

  test('本物の app.json：版は 1.0.0・ビルド番号は iOS と Android が同じで 49 以上（人の端末に入れるビルドごとに上げる）', () => {
    const expo = JSON.parse(fs.readFileSync(path.join(root, 'app.json'), 'utf8')).expo;
    expect(expo.version).toBe('1.0.0');
    expect(Number(expo.ios.buildNumber)).toBeGreaterThanOrEqual(49);
    expect(expo.android.versionCode).toBe(Number(expo.ios.buildNumber));
    expect(JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version).toBe('1.0.0');
  });
});
