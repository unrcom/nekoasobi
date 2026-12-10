/**
 * 出来た物（`npx expo prebuild --clean` で作り直した `android/`）を読む確かめ（T2・G5・G7。cicd-pipeline.md の 4.2）。
 *
 * - `RELEASE_CHECK=1` のとき：`android/` がなければ**失敗する**（飛ばさない）。ある場合は、実際に確かめる。
 * - `RELEASE_CHECK` がないとき：飛ばす（`npm test` を邪魔しない。飛ばしたことは code-summary.md に書く）。
 */
import * as fs from 'fs';
import * as path from 'path';
import { checkBackupRules, checkManifestBackup } from '../../release/backupRules';

const root = path.resolve(__dirname, '../..');
const androidApp = path.join(root, 'android', 'app');
const manifestPath = path.join(androidApp, 'src', 'main', 'AndroidManifest.xml');
const gradlePath = path.join(androidApp, 'build.gradle');

const enabled = process.env.RELEASE_CHECK === '1';
const maybe = enabled ? describe : describe.skip;

maybe('出来た android/（RELEASE_CHECK=1）', () => {
  test('android/ がある（なければ失敗する。飛ばさない）', () => {
    expect(fs.existsSync(androidApp)).toBe(true);
    expect(fs.existsSync(manifestPath)).toBe(true);
  });

  test('AndroidManifest：allowBackup が false でなく、dataExtractionRules が決まりのファイルを指す。決まりが T2 を通る', () => {
    const manifest = fs.readFileSync(manifestPath, 'utf8');
    const { issues, rulesFile } = checkManifestBackup(manifest);
    expect(issues).toEqual([]);
    // 古い名前（catcha_...）の決まりのファイルが残っていない（U8。名前を直したあとの、作り直した android/ の名前）
    expect(rulesFile).toBe('nekoasobi_data_extraction_rules');
    const rulesPath = path.join(androidApp, 'src', 'main', 'res', 'xml', `${rulesFile}.xml`);
    expect(fs.existsSync(rulesPath)).toBe(true);
    expect(checkBackupRules(fs.readFileSync(rulesPath, 'utf8'))).toEqual([]);
  });

  test('build.gradle：release が debug の鍵を指さない（G7）', () => {
    const gradle = fs.readFileSync(gradlePath, 'utf8');
    // signingConfigs の release ではなく、buildTypes の release を見る
    const buildTypes = gradle.slice(gradle.indexOf('buildTypes'));
    const release = /release\s*\{[\s\S]*?\n\s{8}\}/.exec(buildTypes)?.[0] ?? '';
    expect(release).not.toBe('');
    expect(release).not.toMatch(/signingConfig\s+signingConfigs\.debug/);
    expect(release).toMatch(/signingConfig\s+signingConfigs\.release/);
  });

  test('build.gradle：署名の設定の名前が新しい名前（NEKOASOBI_UPLOAD_*）で、古い名前（CATCHA_UPLOAD_*）は残っていない（U8。値は読まない）', () => {
    const gradle = fs.readFileSync(gradlePath, 'utf8');
    for (const key of ['STORE_FILE', 'STORE_PASSWORD', 'KEY_ALIAS', 'KEY_PASSWORD']) {
      expect(gradle).toContain(`NEKOASOBI_UPLOAD_${key}`);
    }
    expect(gradle).not.toContain('CATCHA_UPLOAD_');
  });
});

if (!enabled) {
  test.skip('RELEASE_CHECK=1 のときだけ、出来た android/ を読む', () => undefined);
}
