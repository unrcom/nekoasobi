/**
 * `ios/` とそろった `app.json` の見本を、試験の中で作る共通の部品（1.0.0 の U5。NFR4.2・NFR1.4）。
 *
 * `scripts/check-ios-config.mjs`（`ios/` と `app.json` のそろいの検査）の試験と、その検査を `scripts/ios-build.sh` が呼ぶので、
 * 一時の場所に `ios-build.sh` を写して動かす既存の試験（`probeGuard`・`checkNoTempDanger`・`checkNoMeasure`）が使う。
 * 見本の値は、公開の値（bundle id・版・ビルド番号）と、作り物の Google の scheme だけ。本物の `app.json`・`ios/`・`.env*` は読まない。
 * `*.test.ts` ではないので、Jest は試験として拾わない。
 */
import * as fs from 'fs';
import * as path from 'path';

import { EXPECTED_BUNDLE_ID, EXPO_NAME, EXPO_SCHEME, EXPO_SLUG } from '../../release/configCheck';

export const SAMPLE_VERSION = '1.0.0';
export const SAMPLE_BUILD = '49';
/** 作り物の Google の URL scheme（本物のクライアント ID ではない）。`app.json` と `Info.plist` の両方に、同じ値を入れる。 */
export const SAMPLE_GOOGLE_SCHEME = 'com.googleusercontent.apps.SAMPLE-CLIENT-ID-NOT-REAL';
/** 作り物の Google の iOS 用クライアント ID（上の URL scheme と対になる形。本物ではない）。 */
export const SAMPLE_GOOGLE_CLIENT_ID = 'SAMPLE-CLIENT-ID-NOT-REAL.apps.googleusercontent.com';
export const GOOGLE_PLUGIN = '@react-native-google-signin/google-signin';

/** 見本の `.env.prod.local` の中身（偽の接続先と、見本の `app.json` の URL scheme に合う偽のクライアント ID）。`extra` を後ろに足せる。 */
export function sampleEnvProd(extra = ''): string {
  return `EXPO_PUBLIC_SUPABASE_URL=https://example.invalid\nEXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID=${SAMPLE_GOOGLE_CLIENT_ID}\n${extra}`;
}

export const PBX_REL = `ios/${EXPO_NAME}.xcodeproj/project.pbxproj`;
export const PLIST_REL = `ios/${EXPO_NAME}/Info.plist`;

/** 名前・bundle id・版・ビルド番号・Google の scheme がそろった `app.json` の見本。`edit` で 1 か所だけずらせる。 */
export function sampleAppJson(edit?: (expo: Record<string, any>) => void): { expo: Record<string, any> } {
  const expo: Record<string, any> = {
    name: EXPO_NAME,
    slug: EXPO_SLUG,
    scheme: EXPO_SCHEME,
    version: SAMPLE_VERSION,
    ios: { bundleIdentifier: EXPECTED_BUNDLE_ID, buildNumber: SAMPLE_BUILD },
    plugins: ['expo-router', [GOOGLE_PLUGIN, { iosUrlScheme: SAMPLE_GOOGLE_SCHEME }]],
  };
  edit?.(expo);
  return { expo };
}

/** `project.pbxproj` の見本。アプリの部品の Debug・Release に PRODUCT_BUNDLE_IDENTIFIER があり、プロジェクト全体の Debug・Release にはない（本物と同じ形）。 */
export function pbxprojText(debugId: string | null = EXPECTED_BUNDLE_ID, releaseId: string | null = EXPECTED_BUNDLE_ID): string {
  const block = (id: string, name: 'Debug' | 'Release', bundle: string | null) =>
    [
      `\t\t${id} /* ${name} */ = {`,
      '\t\t\tisa = XCBuildConfiguration;',
      '\t\t\tbuildSettings = {',
      '\t\t\t\tCURRENT_PROJECT_VERSION = 1;',
      '\t\t\t\tMARKETING_VERSION = 1.0;',
      ...(bundle === null ? [] : [`\t\t\t\tPRODUCT_BUNDLE_IDENTIFIER = ${bundle};`]),
      '\t\t\t\tPRODUCT_NAME = "$(TARGET_NAME)";',
      '\t\t\t};',
      `\t\t\tname = ${name};`,
      '\t\t};',
    ].join('\n');
  return [
    '// !$*UTF8*$!',
    '{',
    '\tobjects = {',
    '',
    '/* Begin XCBuildConfiguration section */',
    block('13B07F941A680F5B00A75B9A', 'Debug', debugId),
    block('13B07F951A680F5B00A75B9A', 'Release', releaseId),
    block('83CBBA201A601CBA00E9B192', 'Debug', null),
    block('83CBBA211A601CBA00E9B192', 'Release', null),
    '/* End XCBuildConfiguration section */',
    '\t};',
    '}',
    '',
  ].join('\n');
}

export type PlistOptions = {
  /** URL scheme の 2 つの束（`CFBundleURLTypes` の中の `CFBundleURLSchemes`）。既定は、本物と同じ並び。 */
  schemes?: string[][];
  /** `CFBundleVersion`（ビルド番号）。`null` なら、項目を書かない。 */
  buildVersion?: string | null;
  /** `CFBundleShortVersionString`（版）。`null` なら、項目を書かない。 */
  shortVersion?: string | null;
};

/** `Info.plist` の見本。 */
export function plistText(options: PlistOptions = {}): string {
  const schemes = options.schemes ?? [[EXPO_SCHEME, EXPECTED_BUNDLE_ID], [SAMPLE_GOOGLE_SCHEME]];
  const buildVersion = options.buildVersion === undefined ? SAMPLE_BUILD : options.buildVersion;
  const shortVersion = options.shortVersion === undefined ? SAMPLE_VERSION : options.shortVersion;
  const urlTypes = schemes
    .map((group) =>
      [
        '\t\t<dict>',
        '\t\t\t<key>CFBundleURLSchemes</key>',
        '\t\t\t<array>',
        ...group.map((s) => `\t\t\t\t<string>${s}</string>`),
        '\t\t\t</array>',
        '\t\t</dict>',
      ].join('\n'),
    )
    .join('\n');
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<plist version="1.0">',
    '<dict>',
    '\t<key>CFBundleIdentifier</key>',
    '\t<string>$(PRODUCT_BUNDLE_IDENTIFIER)</string>',
    ...(shortVersion === null ? [] : ['\t<key>CFBundleShortVersionString</key>', `\t<string>${shortVersion}</string>`]),
    '\t<key>CFBundleURLTypes</key>',
    '\t<array>',
    urlTypes,
    '\t</array>',
    ...(buildVersion === null ? [] : ['\t<key>CFBundleVersion</key>', `\t<string>${buildVersion}</string>`]),
    '</dict>',
    '</plist>',
    '',
  ].join('\n');
}

/** 調べる場所に、`app.json` と `ios/` の 2 ファイルの見本を置く（そろった形）。ずらしたいときは、あとで上書きする。 */
export function writeSampleApp(dir: string, options: { pbx?: string; plist?: string; app?: unknown } = {}): void {
  fs.writeFileSync(path.join(dir, 'app.json'), JSON.stringify(options.app ?? sampleAppJson()));
  for (const [rel, text] of [
    [PBX_REL, options.pbx ?? pbxprojText()],
    [PLIST_REL, options.plist ?? plistText()],
  ]) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), text);
  }
}
