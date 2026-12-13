/**
 * ライセンスの画面（`LicenseScreen`。1.0.0 の U1。FR3.1〜FR3.3）の文。画面のないコード（投げない・保存や時計に触れない）。
 * 画面のファイル（`src/screens/`）には、日本語の文を直接書かない（文は、ここから読む。BR2.4・NFR9.1）。
 * 設定の「ライセンス」の行の名前と読み上げの補足（hint）は `settingsTexts.ts`（`SETTINGS_TEXT.license`・`licenseHint`）。
 * ライセンスの本文（英語）は、一覧に入れない（名前だけ。本文の全文が要るときは、後で足せる形にしておく）。
 */

export const LICENSE_TEXT = {
  /** 戻る先の名前（「< 設定」） */
  back: '設定',
  heading: 'ライセンス',
  /** 音・アイコン・絵・動きは、このアプリの自作（外のライブラリではない）という 1 行（FR3.2） */
  ownWork: '音・アイコン・絵・動きは自作です。',
  /** 一覧の見出し：npm のライブラリ（`licenses.npm.json`） */
  npmHeading: 'ライブラリ',
  /** 一覧の見出し：iOS のネイティブの部品（`licenses.native.json`） */
  nativeHeading: 'ネイティブの部品（iOS）',
} as const;

/** 1 行の版の文（「版 1.2.3」）。読み上げは、名前 → 版 → ライセンス名の順（`licenseRowLabel`） */
export const versionLine = (version: string): string => (version === '' ? '' : `版 ${version}`);

/** 1 行の 2 行目に出す文（「版 1.2.3　MIT」。ないものは飛ばす。ライセンス名が null のときは、「不明」とは書かない） */
export function licenseDetailLine(version: string, license: string | null): string {
  return [versionLine(version), license ?? ''].filter((part) => part !== '').join('　');
}

/** 1 行を 1 つの読み上げのまとまりにする文（名前、版、ライセンス名。読めない・ないものは、飛ばす）。ライセンス名が null のとき、「不明」とは言わない */
export function licenseRowLabel(name: string, version: string, license: string | null): string {
  return [name, versionLine(version), license ?? ''].filter((part) => part !== '').join('、');
}
