/**
 * Android の release の署名を読み込む設定の部品（U10。NFR3.2・NFR3.3・G7）。
 *
 * Expo の雛形の `android/app/build.gradle` は、release でも debug の鍵で署名する。これを、アップロードの鍵に変える。
 * - 署名の値は、本人の手元の設定（`~/.gradle/gradle.properties`）か、シェルの環境変数から読む。
 *   このリポジトリに入るのは、設定の**名前**だけで、値は持たない。
 * - 設定の名前が足りないとき、release の作業（`bundleRelease`・`assembleRelease`・`installRelease` など）は、
 *   debug の鍵に落ちず、失敗する。
 */
const UPLOAD_KEYS = [
  'NEKOASOBI_UPLOAD_STORE_FILE',
  'NEKOASOBI_UPLOAD_STORE_PASSWORD',
  'NEKOASOBI_UPLOAD_KEY_ALIAS',
  'NEKOASOBI_UPLOAD_KEY_PASSWORD',
];

const MARKER = '// nekoasobi release signing';

const RELEASE_SIGNING_CONFIG = [
  '        release {',
  `            ${MARKER}（値は ~/.gradle/gradle.properties か環境変数から読む。ここには名前だけを書く）`,
  `            def nekoasobiProp = { String name -> findProperty(name) ?: System.getenv(name) }`,
  `            if (UPLOAD_KEYS_ALL_SET) {`,
  `                storeFile file(nekoasobiProp('${UPLOAD_KEYS[0]}'))`,
  `                storePassword nekoasobiProp('${UPLOAD_KEYS[1]}')`,
  `                keyAlias nekoasobiProp('${UPLOAD_KEYS[2]}')`,
  `                keyPassword nekoasobiProp('${UPLOAD_KEYS[3]}')`,
  '            }',
  '        }',
]
  .join('\n')
  .replace(
    'UPLOAD_KEYS_ALL_SET',
    UPLOAD_KEYS.map((k) => `nekoasobiProp('${k}')`).join(' && '),
  );

const FAIL_IF_MISSING = [
  '',
  `${MARKER}：release の作業で、設定の名前が足りないときは、debug の鍵に落とさず、失敗する`,
  'gradle.taskGraph.whenReady { graph ->',
  "    def nekoasobiProp = { String name -> findProperty(name) ?: System.getenv(name) }",
  `    def nekoasobiMissing = ${JSON.stringify(UPLOAD_KEYS).replace(/"/g, "'")}.findAll { !nekoasobiProp(it) }`,
  '    def nekoasobiReleaseTask = graph.allTasks.any { it.project == project && it.name.contains("Release") }',
  '    if (nekoasobiReleaseTask && !nekoasobiMissing.isEmpty()) {',
  '        throw new GradleException("release の署名の設定が足りない: " + nekoasobiMissing.join(", ") + "（~/.gradle/gradle.properties に書く）")',
  '    }',
  '}',
  '',
].join('\n');

/**
 * `build.gradle` の文字列に、release の署名を当てる。
 * - `buildTypes.release` の `signingConfig signingConfigs.debug` を `signingConfigs.release` にする。
 * - `signingConfigs` に `release` を足す。
 * - 末尾に、設定の名前が足りないときに失敗する書き方を足す。
 * 2 回当てても同じ。当てはまる形がないときは、黙って通さず、失敗する。
 */
function applyReleaseSigning(gradle) {
  if (gradle.includes(MARKER)) return gradle;

  const releaseBlock = /(buildTypes\s*\{[\s\S]*?\n\s*release\s*\{[\s\S]*?)signingConfig signingConfigs\.debug/;
  if (!releaseBlock.test(gradle)) {
    throw new Error('withAndroidReleaseSigning: buildTypes の release に「signingConfig signingConfigs.debug」が見つからない（雛形の形が変わった）');
  }
  let out = gradle.replace(releaseBlock, '$1signingConfig signingConfigs.release');

  const signingConfigs = /signingConfigs\s*\{\n/;
  if (!signingConfigs.test(out)) {
    throw new Error('withAndroidReleaseSigning: signingConfigs の書き方が見つからない（雛形の形が変わった）');
  }
  out = out.replace(signingConfigs, (m) => `${m}${RELEASE_SIGNING_CONFIG}\n`);

  return out.endsWith('\n') ? out + FAIL_IF_MISSING : `${out}\n${FAIL_IF_MISSING}`;
}

function withAndroidReleaseSigning(config) {
  const { withAppBuildGradle } = require('expo/config-plugins');
  return withAppBuildGradle(config, (cfg) => {
    if (cfg.modResults.language !== 'groovy') {
      throw new Error('withAndroidReleaseSigning: build.gradle が groovy でない（Kotlin の書き方には、まだ対応していない）');
    }
    cfg.modResults.contents = applyReleaseSigning(cfg.modResults.contents);
    return cfg;
  });
}

module.exports = withAndroidReleaseSigning;
module.exports.UPLOAD_KEYS = UPLOAD_KEYS;
module.exports.MARKER = MARKER;
module.exports.applyReleaseSigning = applyReleaseSigning;
