// eslint-disable-next-line @typescript-eslint/no-require-imports
const plugin = require('../../plugins/withAndroidBackupRules');

const { applyDataExtractionRules, buildRulesXml, RULES_NAME } = plugin;

function manifest(attrs: Record<string, string> = {}) {
  return { manifest: { application: [{ $: { 'android:allowBackup': 'true', ...attrs } }] } };
}

describe('plugins/withAndroidBackupRules（控えの設定の部品）', () => {
  test('buildRulesXml：cloud-backup と device-transfer の両方で、SecureStore を外す。include は書かない', () => {
    const xml: string = buildRulesXml();
    expect(xml.match(/<exclude domain="sharedpref" path="SecureStore"\/>/g)).toHaveLength(2);
    expect(xml).toContain('<cloud-backup>');
    expect(xml).toContain('<device-transfer>');
    expect(xml).not.toContain('<include');
  });

  test('applyDataExtractionRules：dataExtractionRules を、決まりのファイルに向ける（名前は、新しい名前 nekoasobi_data_extraction_rules。U8）', () => {
    expect(RULES_NAME).toBe('nekoasobi_data_extraction_rules');
    const { manifest: out, warning } = applyDataExtractionRules(manifest());
    expect(out.manifest.application[0].$['android:dataExtractionRules']).toBe('@xml/nekoasobi_data_extraction_rules');
    expect(warning).toBeNull();
  });

  test('2 回当てても同じ（べき等）', () => {
    const once = applyDataExtractionRules(manifest()).manifest;
    const twice = applyDataExtractionRules(JSON.parse(JSON.stringify(once)));
    expect(twice.manifest).toEqual(once);
    expect(twice.warning).toBeNull();
  });

  test('別の値がすでにあるときは、上書きせず、警告を返す', () => {
    const { manifest: out, warning } = applyDataExtractionRules(manifest({ 'android:dataExtractionRules': '@xml/other' }));
    expect(out.manifest.application[0].$['android:dataExtractionRules']).toBe('@xml/other');
    expect(warning).toContain('別の値');
  });

  test('allowBackup を変えない（切らない決まり）', () => {
    const { manifest: out } = applyDataExtractionRules(manifest());
    expect(out.manifest.application[0].$['android:allowBackup']).toBe('true');
  });

  test('application がない manifest では、黙って通さず、失敗する', () => {
    expect(() => applyDataExtractionRules({ manifest: {} })).toThrow('application');
  });

  test('決まりの XML に、値（合言葉・鍵）の形がない', () => {
    expect(buildRulesXml()).not.toMatch(/password|secret|PRIVATE KEY/i);
  });
});
