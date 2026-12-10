/**
 * Android の控えの決まりを書く設定の部品（U10。SD1 の (b)。T2・G5）。
 *
 * - `res/xml/` に控えの決まりのファイルを書く。
 *   `cloud-backup`（雲の控え）と `device-transfer`（機種の移し）の両方で、`<include>` を書かず（標準のまま全部を入れる）、
 *   SecureStore の置き場所（暗号の鍵）だけを外す。AsyncStorage（設定・送れていない記録・暗号にしたログインの値）は、
 *   控えに入る。鍵のない端末では暗号が解けないので、使い終わったログインの値が戻っても使えない（NFR3.5）。
 * - `AndroidManifest.xml` の `android:dataExtractionRules` を、そのファイルに向ける。`android:allowBackup` は切らない。
 *
 * 前提：`app.json` で `["expo-secure-store", { "configureAndroidBackup": false }]` にしておく
 * （部品の標準の決まりは、`sharedpref` だけを `<include>` するため、AsyncStorage の `database` が控えに入らない）。
 * 値（合言葉など）は持たない。
 */
const fs = require('fs');
const path = require('path');

const RULES_NAME = 'nekoasobi_data_extraction_rules';

/** 控えの決まりの XML（infrastructure-specification.md の 4 章の決め）。 */
function buildRulesXml() {
  return [
    '<?xml version="1.0" encoding="utf-8"?>',
    '<data-extraction-rules>',
    '  <cloud-backup>',
    '    <exclude domain="sharedpref" path="SecureStore"/>',
    '    <exclude domain="sharedpref" path="SecureStore.xml"/>',
    '  </cloud-backup>',
    '  <device-transfer>',
    '    <exclude domain="sharedpref" path="SecureStore"/>',
    '    <exclude domain="sharedpref" path="SecureStore.xml"/>',
    '  </device-transfer>',
    '</data-extraction-rules>',
    '',
  ].join('\n');
}

/**
 * manifest（expo が読んだ形）の `application` に、決まりのファイルを向ける。
 * すでに別の値があるときは、上書きせず、警告の文を返す。
 * @returns {{ manifest: any, warning: string | null }}
 */
function applyDataExtractionRules(manifest, ruleName = RULES_NAME) {
  const application = manifest && manifest.manifest && manifest.manifest.application && manifest.manifest.application[0];
  if (!application) {
    throw new Error('withAndroidBackupRules: AndroidManifest に application の要素がない');
  }
  application.$ = application.$ || {};
  const wanted = `@xml/${ruleName}`;
  const current = application.$['android:dataExtractionRules'];
  if (current !== undefined && current !== wanted) {
    return {
      manifest,
      warning:
        'withAndroidBackupRules: android:dataExtractionRules に別の値がすでにある。書きかえない（expo-secure-store の configureAndroidBackup を false にしているか確かめる）',
    };
  }
  application.$['android:dataExtractionRules'] = wanted;
  return { manifest, warning: null };
}

function withAndroidBackupRules(config) {
  const { withAndroidManifest, withDangerousMod } = require('expo/config-plugins');

  config = withAndroidManifest(config, (cfg) => {
    const { warning } = applyDataExtractionRules(cfg.modResults);
    if (warning) console.warn(warning);
    return cfg;
  });

  config = withDangerousMod(config, [
    'android',
    async (cfg) => {
      const dir = path.join(cfg.modRequest.platformProjectRoot, 'app', 'src', 'main', 'res', 'xml');
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, `${RULES_NAME}.xml`), buildRulesXml());
      return cfg;
    },
  ]);

  return config;
}

module.exports = withAndroidBackupRules;
module.exports.RULES_NAME = RULES_NAME;
module.exports.buildRulesXml = buildRulesXml;
module.exports.applyDataExtractionRules = applyDataExtractionRules;
