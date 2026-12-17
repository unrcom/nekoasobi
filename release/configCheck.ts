/**
 * 出荷の設定のそろいを見る関数（U10。NFR10.2・T1）。
 *
 * 値は引数で受ける（ファイルを読むのは、呼ぶ側のテスト）。どの関数も、ずれの知らせ（Issue）の配列を返し、
 * ずれがなければ空の配列を返す。知らせの文には、場所と決まりだけを書き、値そのもの（秘密を含む）は書かない。
 * アプリの束には入れない（`apps/catcha/release/` はアプリのコードの外）。
 */

/** 守る値（NFR10.2・FR12）。1.0.0 は、製品版の初版（U5。FR10.5）。 */
export const EXPECTED_VERSION = '1.0.0';
/**
 * iOS の bundle id（U5。FR2.1・NFR1.2）。`app.json` の `ios.bundleIdentifier` が、この値であることを見る。
 * `scripts/check-app-names.mjs` の期待と同じ値（試験で見張る）。公開の値で、秘密ではない。
 * Android の `package`（`com.llamune.nekoasobi`）は、別の項目で、この単位では触らない。
 */
export const EXPECTED_BUNDLE_ID = 'com.llamune.nekoasobi';
/** ホーム画面と、ストアに出す名前（FR12.1）。 */
export const DISPLAY_NAME = 'ネコあそび';
/**
 * `expo.name`。`@expo/config-plugins` の `sanitizedName` が `nekoasobi` を返す値にしておく。
 * 日本語にすると iOS のフォルダの名前が `app` になるため（Q-E の ①）。
 * `scripts/check-app-names.mjs` の期待と同じ値（試験で見張る）。
 */
export const EXPO_NAME = 'nekoasobi';
/** `expo.slug`（U8。名前を新しい名前にそろえる）。 */
export const EXPO_SLUG = 'nekoasobi';
/** `expo.scheme`（U8。外から開く住所の頭。古い名前は残さない）。 */
export const EXPO_SCHEME = 'nekoasobi';
export const MIN_SDK_VERSION = 31;
export const ANDROID_LABEL_PLUGIN = './plugins/withAndroidAppLabel';
export const ANDROID_BACKUP_PLUGIN = './plugins/withAndroidBackupRules';
export const ANDROID_SIGNING_PLUGIN = './plugins/withAndroidReleaseSigning';

export type Issue = { rule: string; message: string };

type Json = Record<string, unknown>;

function obj(value: unknown): Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Json) : {};
}

/** `app.json` の `expo` の部分（`{ expo: {...} }` でも、中身だけでも受ける）。 */
export function expoOf(appJson: unknown): Json {
  const top = obj(appJson);
  return 'expo' in top ? obj(top.expo) : top;
}

/** plugins の中から、名前に当たる項目を探す。なければ `undefined`、設定なしの書き方なら `{}`、設定ありならその設定。 */
export function findPlugin(expo: Json, name: string): Json | undefined {
  const list = Array.isArray(expo.plugins) ? expo.plugins : [];
  for (const entry of list) {
    if (typeof entry === 'string' && entry === name) return {};
    if (Array.isArray(entry) && entry[0] === name) return obj(entry[1]);
  }
  return undefined;
}

/** 知らせに出す版の形（版は秘密ではない。文字でない・ないときは「なし」。長いものは切る）。 */
function showVersion(value: unknown): string {
  if (typeof value !== 'string') return 'なし';
  return value.length > 40 ? `${value.slice(0, 40)}…` : value;
}

/**
 * 版：`app.json` の版・`package.json` の版・守る版（`EXPECTED_VERSION`。FR12.3）の 3 者が同じ（U4。NFR4.4・FR10.5）。
 * ずれたら、どれがずれたか（名前）が分かる 1 つの知らせにする。`EXPECTED_VERSION` を `1.0.0` にしたのは U5。
 */
export function checkVersion(appJson: unknown, packageJson: unknown): Issue[] {
  const app = expoOf(appJson).version;
  const pkg = obj(packageJson).version;
  const guard: string = EXPECTED_VERSION;
  const [appShown, pkgShown] = [showVersion(app), showVersion(pkg)];
  if (app === guard && pkg === guard) return [];
  if (app === pkg) {
    // 2 つのファイルは同じで、守る版（EXPECTED_VERSION）と違う
    return [{ rule: 'version', message: `app.json と package.json の version（どちらも ${appShown}）が、守る版（EXPECTED_VERSION：${guard}）と違う` }];
  }
  if (app === guard) {
    return [{ rule: 'version', message: `package.json の version（${pkgShown}）だけが違う（app.json と守る版 EXPECTED_VERSION は ${guard}）` }];
  }
  if (pkg === guard) {
    return [{ rule: 'version', message: `app.json の version（${appShown}）だけが違う（package.json と守る版 EXPECTED_VERSION は ${guard}）` }];
  }
  return [{ rule: 'version', message: `3 つとも違う：app.json の version（${appShown}）・package.json の version（${pkgShown}）・守る版 EXPECTED_VERSION（${guard}）` }];
}

/**
 * bundle id（U5。FR2.1・NFR1.2）：`app.json` の `ios.bundleIdentifier` が、守る値（`EXPECTED_BUNDLE_ID`）と同じ。
 * ない・文字でない・違う、のどれも止める。値は公開の値なので、知らせに出す（長いものは切る）。
 */
export function checkBundleId(appJson: unknown): Issue[] {
  const actual = obj(expoOf(appJson).ios).bundleIdentifier;
  if (actual === EXPECTED_BUNDLE_ID) return [];
  return [
    {
      rule: 'bundleId',
      message: `ios.bundleIdentifier（${showVersion(actual)}）が、守る bundle id（EXPECTED_BUNDLE_ID：${EXPECTED_BUNDLE_ID}）と違う`,
    },
  ];
}

/** ビルド番号：`ios.buildNumber`（文字）と `android.versionCode`（数）が、同じ数（project.md）。 */
export function checkBuildNumbers(appJson: unknown): Issue[] {
  const expo = expoOf(appJson);
  const build = obj(expo.ios).buildNumber;
  const code = obj(expo.android).versionCode;
  const issues: Issue[] = [];
  if (typeof build !== 'string' || !/^[1-9][0-9]*$/.test(build)) {
    issues.push({ rule: 'buildNumber', message: 'ios.buildNumber が、正の整数の文字になっていない' });
  }
  if (typeof code !== 'number' || !Number.isInteger(code) || code < 1) {
    issues.push({ rule: 'buildNumber', message: 'android.versionCode が、正の整数の数になっていない' });
  }
  if (issues.length === 0 && Number(build) !== code) {
    issues.push({ rule: 'buildNumber', message: 'ios.buildNumber と android.versionCode が同じ数でない' });
  }
  return issues;
}

/**
 * 名前（FR12.1。Q-E の ①）：`expo.name` は `nekoasobi`、表示の名前は iOS の `CFBundleDisplayName` と
 * Android の部品の `label` で、どちらも「ネコあそび」。`expo.slug`・`expo.scheme` も `nekoasobi`（U8）。
 */
export function checkName(appJson: unknown): Issue[] {
  const expo = expoOf(appJson);
  const issues: Issue[] = [];
  if (expo.name !== EXPO_NAME) {
    issues.push({ rule: 'name', message: `expo.name が ${EXPO_NAME} でない（日本語にすると iOS のフォルダの名前が app になる）` });
  }
  if (expo.slug !== EXPO_SLUG) {
    issues.push({ rule: 'name', message: `expo.slug が ${EXPO_SLUG} でない` });
  }
  if (expo.scheme !== EXPO_SCHEME) {
    issues.push({ rule: 'name', message: `expo.scheme が ${EXPO_SCHEME} でない` });
  }
  const iosDisplay = obj(obj(expo.ios).infoPlist).CFBundleDisplayName;
  if (iosDisplay !== DISPLAY_NAME) {
    issues.push({ rule: 'name', message: `ios.infoPlist.CFBundleDisplayName が「${DISPLAY_NAME}」でない` });
  }
  const label = findPlugin(expo, ANDROID_LABEL_PLUGIN);
  if (label === undefined) {
    issues.push({ rule: 'name', message: `plugins に ${ANDROID_LABEL_PLUGIN} がない` });
  } else if (label.label !== DISPLAY_NAME) {
    issues.push({ rule: 'name', message: `${ANDROID_LABEL_PLUGIN} の label が「${DISPLAY_NAME}」でない` });
  }
  if (iosDisplay !== undefined && label !== undefined && iosDisplay !== label.label) {
    issues.push({ rule: 'name', message: 'iOS の表示の名前と Android の label が食い違っている' });
  }
  return issues;
}

/** Android の対応の版（NFR7.1）。 */
export function checkMinSdk(appJson: unknown): Issue[] {
  const props = findPlugin(expoOf(appJson), 'expo-build-properties');
  if (props === undefined) return [{ rule: 'minSdk', message: 'plugins に expo-build-properties がない' }];
  if (obj(props.android).minSdkVersion !== MIN_SDK_VERSION) {
    return [{ rule: 'minSdk', message: `expo-build-properties の android.minSdkVersion が ${MIN_SDK_VERSION} でない` }];
  }
  return [];
}

/** 向きと画面（NFR7.3）。iPad で遊びの間の向きの固定を効かせるため、全画面で使う（requireFullScreen が true。0.3.1・B-11） */
export function checkOrientation(appJson: unknown): Issue[] {
  const expo = expoOf(appJson);
  const issues: Issue[] = [];
  if (expo.orientation !== 'default') issues.push({ rule: 'orientation', message: 'orientation が default でない' });
  if (obj(expo.ios).supportsTablet !== true) issues.push({ rule: 'orientation', message: 'ios.supportsTablet が true でない' });
  if (obj(expo.ios).requireFullScreen !== true) issues.push({ rule: 'orientation', message: 'ios.requireFullScreen が true でない' });
  return issues;
}

/**
 * 控えの設定（この設計の SD1 の (b)。T1）：`expo-secure-store` の項目があり、`configureAndroidBackup` が `false`。
 * 自前の控えの部品が plugins にある。`android.allowBackup` が `false` でない。
 */
export function checkBackupConfig(appJson: unknown): Issue[] {
  const expo = expoOf(appJson);
  const issues: Issue[] = [];
  const store = findPlugin(expo, 'expo-secure-store');
  if (store === undefined) {
    issues.push({ rule: 'backup', message: 'plugins に expo-secure-store の項目がない' });
  } else if (store.configureAndroidBackup !== false) {
    issues.push({ rule: 'backup', message: 'expo-secure-store の configureAndroidBackup が false でない（自前の控えの決まりを使うため）' });
  }
  if (findPlugin(expo, ANDROID_BACKUP_PLUGIN) === undefined) {
    issues.push({ rule: 'backup', message: `plugins に ${ANDROID_BACKUP_PLUGIN} がない` });
  }
  if (obj(expo.android).allowBackup === false) {
    issues.push({ rule: 'backup', message: 'android.allowBackup が false になっている（切らない決まり）' });
  }
  return issues;
}

/** 署名の読み込みの部品が plugins にある（G7）。 */
export function checkSigningConfig(appJson: unknown): Issue[] {
  return findPlugin(expoOf(appJson), ANDROID_SIGNING_PLUGIN) === undefined
    ? [{ rule: 'signing', message: `plugins に ${ANDROID_SIGNING_PLUGIN} がない` }]
    : [];
}

/** Apple のサインイン・暗号の申告・カメラとマイクの許可の文（NFR8.7・NFR8.9・NFR1.3）。 */
export function checkIosDeclarations(appJson: unknown): Issue[] {
  const expo = expoOf(appJson);
  const ios = obj(expo.ios);
  const plist = obj(ios.infoPlist);
  const issues: Issue[] = [];
  if (ios.usesAppleSignIn !== true) issues.push({ rule: 'ios', message: 'ios.usesAppleSignIn が true でない' });
  if (plist.ITSAppUsesNonExemptEncryption !== false) {
    issues.push({ rule: 'ios', message: 'ITSAppUsesNonExemptEncryption が false でない' });
  }
  if (typeof plist.NSCameraUsageDescription !== 'string' || plist.NSCameraUsageDescription.length === 0) {
    issues.push({ rule: 'ios', message: 'NSCameraUsageDescription がない' });
  }
  if ('NSMicrophoneUsageDescription' in plist) {
    issues.push({ rule: 'ios', message: 'NSMicrophoneUsageDescription がある（マイクの許可を出さない決まり）' });
  }
  return issues;
}

/** 秘密の鍵の形（NFR3.1）。知らせには、見つけた場所と形の名前だけを書き、値は書かない。 */
const SECRET_SHAPES: { name: string; pattern: RegExp }[] = [
  { name: 'service_role', pattern: /service_role/ },
  { name: 'sb_secret_', pattern: /sb_secret_/ },
  { name: 'PRIVATE KEY', pattern: /BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY/ },
  // 古い形の鍵（U4。NFR1.2・FR7.4）：`eyJ` で始まり、`.` で区切った 3 つに分かれた形（各部は英数字・`-`・`_`）。
  // 文字の `service_role` が見えない形でも、役（`role`）には関わらず、見つけたら止める。
  { name: 'jwt', pattern: /eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/ },
];

export function checkSecrets(files: Record<string, string>): Issue[] {
  const issues: Issue[] = [];
  for (const [where, text] of Object.entries(files)) {
    for (const shape of SECRET_SHAPES) {
      if (shape.pattern.test(text)) {
        issues.push({ rule: 'secret', message: `${where} に秘密の鍵の形（${shape.name}）がある` });
      }
    }
  }
  return issues;
}

/** 落ちた知らせ・使い方の数・広告のために外へ送る部品の名前の形（NFR11.1）。 */
const TELEMETRY_PACKAGES =
  /sentry|crashlytics|firebase|amplitude|mixpanel|segment|appsflyer|adjust|google-mobile-ads|admob|facebook|bugsnag|datadog|posthog/i;

/** `package.json` の依存に、外へ送る部品がない（NFR11.1）。部品の名前だけを返し、版などは書かない。 */
export function checkNoTelemetry(packageJson: unknown): Issue[] {
  const pkg = obj(packageJson);
  const names = [...Object.keys(obj(pkg.dependencies)), ...Object.keys(obj(pkg.devDependencies))];
  return names
    .filter((name) => TELEMETRY_PACKAGES.test(name))
    .map((name) => ({ rule: 'telemetry', message: `依存に、外へ送る部品の形の名前がある：${name}` }));
}

/** アイコンの項目が指すファイルがある（FR12.2）。 */
export function checkIcons(appJson: unknown, exists: (path: string) => boolean): Issue[] {
  const expo = expoOf(appJson);
  const ios = obj(expo.ios);
  const adaptive = obj(obj(expo.android).adaptiveIcon);
  const iosIcon = obj(ios.icon);
  const wanted: [string, unknown][] = [
    ['icon', expo.icon],
    ['ios.icon.light', iosIcon.light],
    ['ios.icon.dark', iosIcon.dark],
    ['ios.icon.tinted', iosIcon.tinted],
    ['android.adaptiveIcon.foregroundImage', adaptive.foregroundImage],
    ['android.adaptiveIcon.monochromeImage', adaptive.monochromeImage],
  ];
  const issues: Issue[] = [];
  for (const [key, value] of wanted) {
    if (typeof value !== 'string' || value.length === 0) {
      issues.push({ rule: 'icon', message: `${key} がない` });
    } else if (!exists(value)) {
      issues.push({ rule: 'icon', message: `${key} が指すファイルがない` });
    }
  }
  if (typeof adaptive.backgroundColor !== 'string' || adaptive.backgroundColor.length === 0) {
    issues.push({ rule: 'icon', message: 'android.adaptiveIcon.backgroundColor がない' });
  }
  return issues;
}

/** 全部を、まとめて見る。 */
export function checkAll(args: {
  appJson: unknown;
  packageJson: unknown;
  files: Record<string, string>;
  exists: (path: string) => boolean;
}): Issue[] {
  const { appJson, packageJson, files, exists } = args;
  return [
    ...checkVersion(appJson, packageJson),
    ...checkBundleId(appJson),
    ...checkBuildNumbers(appJson),
    ...checkName(appJson),
    ...checkMinSdk(appJson),
    ...checkOrientation(appJson),
    ...checkBackupConfig(appJson),
    ...checkSigningConfig(appJson),
    ...checkIosDeclarations(appJson),
    ...checkSecrets(files),
    ...checkNoTelemetry(packageJson),
    ...checkIcons(appJson, exists),
  ];
}
