// eslint-disable-next-line @typescript-eslint/no-require-imports
const { applyReleaseSigning, UPLOAD_KEYS, MARKER } = require('../../plugins/withAndroidReleaseSigning');

/** Expo の雛形の build.gradle の、署名にかかわる部分（今の android/app/build.gradle と同じ形）。 */
const TEMPLATE = `android {
    namespace 'com.llamune.nekoasobi'
    signingConfigs {
        debug {
            storeFile file('debug.keystore')
            storePassword 'android'
            keyAlias 'androiddebugkey'
            keyPassword 'android'
        }
    }
    buildTypes {
        debug {
            signingConfig signingConfigs.debug
        }
        release {
            // Caution! In production, you need to generate your own keystore file.
            // see https://reactnative.dev/docs/signed-apk-android.
            signingConfig signingConfigs.debug
            minifyEnabled enableMinifyInReleaseBuilds
        }
    }
}
`;

describe('plugins/withAndroidReleaseSigning（署名の書きかえ。G7・NFR3.2）', () => {
  test('書きかえたあと、buildTypes の release が debug の鍵を指さない', () => {
    const out: string = applyReleaseSigning(TEMPLATE);
    const releaseType = out.slice(out.indexOf('buildTypes'));
    const releaseBlock = releaseType.slice(releaseType.indexOf('release {'));
    expect(releaseBlock).toContain('signingConfig signingConfigs.release');
    expect(releaseBlock).not.toContain('signingConfig signingConfigs.debug');
  });

  test('4 つの設定の名前が入り、値（合言葉・ファイルの道）は入らない', () => {
    const out: string = applyReleaseSigning(TEMPLATE);
    for (const key of UPLOAD_KEYS) expect(out).toContain(key);
    expect(UPLOAD_KEYS).toEqual([
      'NEKOASOBI_UPLOAD_STORE_FILE',
      'NEKOASOBI_UPLOAD_STORE_PASSWORD',
      'NEKOASOBI_UPLOAD_KEY_ALIAS',
      'NEKOASOBI_UPLOAD_KEY_PASSWORD',
    ]);
    // release の署名の 4 つの値は、どれも設定の名前から読む（文字の値を書かない）
    expect(out).toContain("storeFile file(nekoasobiProp('NEKOASOBI_UPLOAD_STORE_FILE'))");
    expect(out).toContain("storePassword nekoasobiProp('NEKOASOBI_UPLOAD_STORE_PASSWORD')");
    expect(out).toContain("keyAlias nekoasobiProp('NEKOASOBI_UPLOAD_KEY_ALIAS')");
    expect(out).toContain("keyPassword nekoasobiProp('NEKOASOBI_UPLOAD_KEY_PASSWORD')");
    // 古い名前（CATCHA_UPLOAD_*・catchaProp）は、1 つも残っていない
    expect(out).not.toMatch(/CATCHA_UPLOAD_|catcha/i);
    expect(out).not.toMatch(/\.jks/);
  });

  test('2 回当てても同じ（べき等）', () => {
    const once: string = applyReleaseSigning(TEMPLATE);
    expect(applyReleaseSigning(once)).toBe(once);
    expect(once.split(MARKER).length - 1).toBeGreaterThanOrEqual(1);
  });

  test('設定の名前がないときに、release の作業を失敗させる書き方（GradleException）が入っている', () => {
    const out: string = applyReleaseSigning(TEMPLATE);
    expect(out).toContain('gradle.taskGraph.whenReady');
    expect(out).toContain('GradleException');
    expect(out).toContain('contains("Release")');
  });

  test('debug の署名の設定と、debug の buildType は変えない', () => {
    const out: string = applyReleaseSigning(TEMPLATE);
    expect(out).toContain("storeFile file('debug.keystore')");
    expect(out).toMatch(/debug \{\n\s+signingConfig signingConfigs\.debug\n\s+\}/);
  });

  test('当てはまる形がないとき（雛形が違う）は、黙って通さず、失敗する', () => {
    expect(() => applyReleaseSigning('android { buildTypes { release { minifyEnabled true } } }')).toThrow('signingConfig');
    expect(() => applyReleaseSigning('android { buildTypes { release { signingConfig signingConfigs.debug } } }')).toThrow(
      'signingConfigs',
    );
  });
});
