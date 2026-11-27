/**
 * Android の控えの決まり（`data_extraction_rules`）を読む関数（U10。T2・G5。レビューの R-09 の直し）。
 *
 * 「`sharedpref` の SecureStore が、雲の控え（cloud-backup）と機種の移し（device-transfer）の両方で外れている」と、
 * 「`<include>` を書くなら `database` も含む（または `<include>` がない）」を見る。
 * 部品（expo-secure-store）の標準の決まりは、`sharedpref` だけを `<include>` するので、AsyncStorage（SQLite の
 * `database`）が控えに入らない。それを見つけて失敗にする。
 */
import type { Issue } from './configCheck';

const SECTIONS = ['cloud-backup', 'device-transfer'] as const;
/** 外す入れ物の名前。部品は拡張子なしで書く。拡張子つきでも外れていれば通す（目的は、解けない値を戻さないこと）。 */
const SECURE_STORE_PATHS = ['SecureStore', 'SecureStore.xml'];

type Rule = { kind: 'include' | 'exclude'; domain: string; path: string };

function attr(text: string, name: string): string {
  const m = new RegExp(`\\b${name}\\s*=\\s*"([^"]*)"`).exec(text);
  return m ? m[1] : '';
}

function parseSection(xml: string, section: string): Rule[] | undefined {
  const withoutComments = xml.replace(/<!--[\s\S]*?-->/g, '');
  const body = new RegExp(`<${section}\\b[^>]*?(?:/>|>([\\s\\S]*?)</${section}>)`).exec(withoutComments);
  if (!body) return undefined;
  const rules: Rule[] = [];
  const re = /<(include|exclude)\b([^>]*?)\/?>/g;
  let m: RegExpExecArray | null;
  const inner = body[1] ?? '';
  while ((m = re.exec(inner)) !== null) {
    rules.push({ kind: m[1] as Rule['kind'], domain: attr(m[2], 'domain'), path: attr(m[2], 'path') });
  }
  return rules;
}

/** 控えの決まりの XML を見る。ずれがなければ空の配列。 */
export function checkBackupRules(xml: string): Issue[] {
  const issues: Issue[] = [];
  for (const section of SECTIONS) {
    const rules = parseSection(xml, section);
    if (rules === undefined) {
      issues.push({ rule: 'backupRules', message: `${section} の決まりが読めない（書いていないか、XML が壊れている）` });
      continue;
    }
    const excluded = rules.some(
      (r) => r.kind === 'exclude' && r.domain === 'sharedpref' && SECURE_STORE_PATHS.includes(r.path),
    );
    if (!excluded) {
      issues.push({ rule: 'backupRules', message: `${section} で、sharedpref の SecureStore が外れていない` });
    }
    const includes = rules.filter((r) => r.kind === 'include');
    if (includes.length > 0 && !includes.some((r) => r.domain === 'database')) {
      issues.push({
        rule: 'backupRules',
        message: `${section} が include を書いているのに database を含まない（AsyncStorage の記録が控えに入らない）`,
      });
    }
  }
  return issues;
}

/**
 * AndroidManifest の確かめ：`android:allowBackup` が `false` でない。`android:dataExtractionRules` が、
 * 決まりのファイル（`@xml/<名前>`）を指している。指す先の名前は、呼ぶ側が返り値で受け取る。
 */
export function checkManifestBackup(manifestXml: string): { issues: Issue[]; rulesFile?: string } {
  const issues: Issue[] = [];
  const application = /<application\b[^>]*>/.exec(manifestXml)?.[0] ?? '';
  if (application === '') {
    return { issues: [{ rule: 'manifest', message: 'AndroidManifest に application の要素がない' }] };
  }
  if (attr(application, 'android:allowBackup') === 'false') {
    issues.push({ rule: 'manifest', message: 'android:allowBackup が false になっている（切らない決まり）' });
  }
  const rules = attr(application, 'android:dataExtractionRules');
  const m = /^@xml\/(.+)$/.exec(rules);
  if (!m) {
    issues.push({ rule: 'manifest', message: 'android:dataExtractionRules が、@xml/ の決まりのファイルを指していない' });
    return { issues };
  }
  return { issues, rulesFile: m[1] };
}
