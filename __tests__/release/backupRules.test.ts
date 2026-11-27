import { checkBackupRules, checkManifestBackup } from '../../release/backupRules';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { buildRulesXml, RULES_NAME } = require('../../plugins/withAndroidBackupRules');

const rules = (cloud: string, device: string) =>
  `<?xml version="1.0" encoding="utf-8"?><data-extraction-rules><cloud-backup>${cloud}</cloud-backup><device-transfer>${device}</device-transfer></data-extraction-rules>`;
const exclude = '<exclude domain="sharedpref" path="SecureStore"/>';

describe('release/backupRules（控えの決まりを読む。T2・G5・R-09）', () => {
  test('見本 1：SecureStore だけを外し、include を書かない（この設計の決まり）→ 通る', () => {
    expect(checkBackupRules(rules(exclude, exclude))).toEqual([]);
  });

  test('見本 2：部品の標準（include sharedpref と SecureStore の exclude）→ 失敗する（database が控えに入らない）', () => {
    const standard = '<include domain="sharedpref" path="."/>' + exclude;
    const issues = checkBackupRules(rules(standard, standard));
    expect(issues).toHaveLength(2);
    expect(issues[0].message).toContain('database を含まない');
  });

  test('見本 3：cloud-backup だけ外し、device-transfer に外す行がない → 失敗する', () => {
    const issues = checkBackupRules(rules(exclude, '<include domain="database" path="."/>'));
    expect(issues).toHaveLength(1);
    expect(issues[0].message).toContain('device-transfer');
  });

  test('見本 4：外す行がない（全部を入れる指定だけ）→ 失敗する', () => {
    const issues = checkBackupRules(rules('', '<include domain="database" path="."/>'));
    expect(issues.map((i) => i.message).join('\n')).toContain('cloud-backup で、sharedpref の SecureStore が外れていない');
    expect(checkBackupRules(rules('', ''))).toHaveLength(2);
  });

  test('拡張子つきの SecureStore.xml だけを外していても通る', () => {
    const xmlOnly = '<exclude domain="sharedpref" path="SecureStore.xml"/>';
    expect(checkBackupRules(rules(xmlOnly, xmlOnly))).toEqual([]);
  });

  test('include を書いても、database を含めば通る', () => {
    const both = '<include domain="database" path="."/><include domain="sharedpref" path="."/>' + exclude;
    expect(checkBackupRules(rules(both, both))).toEqual([]);
  });

  test('XML が壊れている・空の入力でも、落ちずに失敗の知らせを返す。コメントの中の行は数えない', () => {
    expect(checkBackupRules('')).toHaveLength(2);
    expect(checkBackupRules('<data-extraction-rules><cloud-backup>')).toHaveLength(2);
    const commented = `<!-- ${exclude} -->`;
    expect(checkBackupRules(rules(commented, commented))).toHaveLength(2);
  });

  test('plugins/withAndroidBackupRules が書く XML は、この確かめを通る', () => {
    expect(checkBackupRules(buildRulesXml())).toEqual([]);
  });

  test('AndroidManifest：dataExtractionRules が決まりのファイルを指し、allowBackup が false でなければ通る', () => {
    const ok = `<manifest><application android:allowBackup="true" android:dataExtractionRules="@xml/${RULES_NAME}"></application></manifest>`;
    expect(checkManifestBackup(ok)).toEqual({ issues: [], rulesFile: RULES_NAME });
  });

  test('AndroidManifest：allowBackup が false・dataExtractionRules がない・application がない、でそれぞれ失敗する', () => {
    const off = `<manifest><application android:allowBackup="false" android:dataExtractionRules="@xml/x"></application></manifest>`;
    expect(checkManifestBackup(off).issues).toHaveLength(1);
    const none = `<manifest><application android:allowBackup="true"></application></manifest>`;
    expect(checkManifestBackup(none).issues[0].message).toContain('dataExtractionRules');
    expect(checkManifestBackup('<manifest/>').issues).toHaveLength(1);
  });
});
