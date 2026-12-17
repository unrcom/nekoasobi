/**
 * 1.0.0 の U5（コードの確認 R-04・R-05・設計の確認の指摘。NFR1.1）：切り替えの手順の文書（`docs/release/bundle-id-switch.md`）の、文字の確かめ。
 * 文書の中の命令（``` で囲んだ所）は、そのまま打てる形でなければならない。環境変数は、空なら打たれずに止まる形（`"${名前:?}"`）。
 * 本物・試しには何も打たない。文書を読むだけ。
 */
import * as fs from 'fs';
import * as path from 'path';

const doc = fs.readFileSync(path.resolve(__dirname, '../../../../docs/release/bundle-id-switch.md'), 'utf8');

/** ``` で囲んだ所の行だけ（命令） */
function commandLines(): string[] {
  const out: string[] = [];
  let inside = false;
  for (const line of doc.split('\n')) {
    if (line.startsWith('```')) inside = !inside;
    else if (inside) out.push(line);
  }
  return out;
}

describe('docs/release/bundle-id-switch.md（手順の文書の文字の確かめ）', () => {
  const lines = commandLines();

  test('命令が、ちゃんと取れている（囲みが閉じている・空でない）', () => {
    expect(doc.split('\n').filter((l) => l.startsWith('```')).length % 2).toBe(0);
    expect(lines.length).toBeGreaterThan(20);
  });

  test('命令の中の環境変数は、全部 ${名前:?} の形（空なら止まる）。${} なしの $名前 が残っていない', () => {
    const bare = lines.filter((l) => /\$[A-Za-z_]/.test(l.replace(/\$\{[A-Za-z_0-9]+:\?\}/g, '')));
    expect(bare).toEqual([]);
    // ${名前} だけ（:? なし）も、残っていない
    expect(lines.filter((l) => /\$\{[A-Za-z_0-9]+\}/.test(l))).toEqual([]);
  });

  test('--project-ref に渡す物は、すべて ${SUPABASE_PROJECT_REF_…:?}。GOOGLE_CLIENT_IDS に入れる値は、すべて ${GOOGLE_CLIENT_IDS_…:?}', () => {
    const refs = lines.filter((l) => l.includes('--project-ref'));
    expect(refs.length).toBeGreaterThan(10);
    for (const l of refs) expect(l).toMatch(/--project-ref "\$\{SUPABASE_PROJECT_REF_(TEST|PROD):\?\}"/);
    const google = lines.filter((l) => l.includes('GOOGLE_CLIENT_IDS='));
    expect(google.length).toBeGreaterThanOrEqual(4);
    for (const l of google) expect(l).toMatch(/GOOGLE_CLIENT_IDS="\$\{GOOGLE_CLIENT_IDS_(TEST|PROD)_(NEXT|PREV):\?\}"/);
  });

  test('戻し方の 1 行がある：APPLE_CLIENT_ID を古い値だけに（試し・本物）・GOOGLE_CLIENT_IDS を …_PREV に（試し・本物）', () => {
    const joined = lines.join('\n');
    expect(joined).toMatch(/APPLE_CLIENT_ID='[^,']+' --project-ref "\$\{SUPABASE_PROJECT_REF_TEST:\?\}"/);
    expect(joined).toMatch(/APPLE_CLIENT_ID='[^,']+' --project-ref "\$\{SUPABASE_PROJECT_REF_PROD:\?\}"/);
    expect(joined).toContain('GOOGLE_CLIENT_IDS="${GOOGLE_CLIENT_IDS_TEST_PREV:?}"');
    expect(joined).toContain('GOOGLE_CLIENT_IDS="${GOOGLE_CLIENT_IDS_PROD_PREV:?}"');
  });

  test('向き先を替える 1 行がある：試しの push の前（試し）と、本物の確かめ・push の前（本物）。S3 の通る条件に「向き先は本物です。S3 の印があります」', () => {
    const joined = lines.join('\n');
    expect(joined).toContain('supabase link --project-ref "${SUPABASE_PROJECT_REF_TEST:?}"');
    expect(joined).toContain('supabase link --project-ref "${SUPABASE_PROJECT_REF_PROD:?}"');
    // 本物の push の前（同じ囲みの 1 つ前の link）
    const push = joined.indexOf('config-push.sh push', joined.indexOf('touch supabase/.temp/config-push-s3-ok'));
    const lastLink = joined.lastIndexOf('supabase link --project-ref "${SUPABASE_PROJECT_REF_PROD:?}"', push);
    expect(lastLink).toBeGreaterThan(joined.indexOf('touch supabase/.temp/config-push-s3-ok'));
    expect(doc).toContain('向き先は本物です。S3 の印があります');
  });

  test('U2 の P0〜P5 が本物で済んでいる前の条件が、1 章の最初の行と、本物の配り直しの命令の直前にある', () => {
    const firstRow = doc.split('\n').find((l) => l.startsWith('| U5-1 |')) ?? '';
    expect(firstRow).toContain('P0〜P5');
    const prodDeploy = doc.indexOf('GOOGLE_CLIENT_IDS="${GOOGLE_CLIENT_IDS_PROD_NEXT:?}"');
    const condition = doc.lastIndexOf('P0〜P5', prodDeploy);
    expect(prodDeploy - condition).toBeLessThan(600);
  });

  test('Google の一覧：「今の一覧の全部を並びそのまま残し、いちばん後ろに足す」と書いてあり、「古い ID と新しい ID の両方」の言い方が残っていない', () => {
    expect(doc).toContain('並びを変えずに');
    expect(doc).toContain('いちばん後ろ');
    expect(doc).toContain('Web');
    expect(doc).not.toContain('古い ID と新しい ID');
    expect(doc).not.toContain('古い ID は残す');
  });

  test('作る前の条件に、3 か所（iosUrlScheme・Info.plist の Google の URL scheme・環境ファイル）と、「3 か所とも古いままでも検査は通る」が、試しの章と S1 の章にある', () => {
    const six = doc.slice(doc.indexOf('## 6.'), doc.indexOf('## 7.'));
    const seven = doc.slice(doc.indexOf('## 7.'), doc.indexOf('## 8.'));
    for (const part of [six, seven]) {
      expect(part).toContain('iosUrlScheme');
      expect(part).toContain('Info.plist');
      expect(part).toContain('EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID');
      expect(part).toContain('古いままでも');
    }
  });

  test('8 章・9 章の、本物に入口の関数を配り直す各命令の前に、P0〜P5 の条件がある（章の頭から、その命令まで）', () => {
    for (const [from, to] of [['## 8.', '## 9.'], ['## 9.', '## 10.']] as const) {
      const part = doc.slice(doc.indexOf(from), doc.indexOf(to));
      expect(part.length).toBeGreaterThan(0);
      const deploy = part.indexOf('functions deploy account-ops --project-ref "${SUPABASE_PROJECT_REF_PROD:?}"');
      expect(deploy).toBeGreaterThan(0);
      // 章の頭から、最初の配り直しの命令までの間に、P0〜P5 の条件がある
      expect(part.slice(0, deploy)).toContain('P0〜P5');
      // 2 つ目以降の配り直しの命令（戻し方など）も、同じ章の中の P0〜P5 の条件のあとにある
      let at = deploy;
      while (at >= 0) {
        expect(part.lastIndexOf('P0〜P5', at)).toBeGreaterThanOrEqual(0);
        at = part.indexOf('functions deploy account-ops --project-ref "${SUPABASE_PROJECT_REF_PROD:?}"', at + 1);
      }
    }
  });

  test('…_NEXT の説明：上の …_PREV の全部を、並びを変えずに先に書き、あとに新しい iOS 用の ID を 1 つ足した物。「新しい ID だけ」の言い方が残っていない', () => {
    const row = doc.split('\n').find((l) => l.includes('`GOOGLE_CLIENT_IDS_TEST_NEXT`')) ?? '';
    expect(row).toContain('`…_PREV` の全部を、並びを変えずに先に書き');
    expect(row).toContain('新しい iOS 用の ID を 1 つ足した');
    expect(row).not.toMatch(/新しい (iOS 用の )?ID だけ/);
    expect(doc).not.toMatch(/…_NEXT[^\n]*だけ(を入れる|にする)/);
  });

  test('4 章：控えが本物の今の値と同じかを、値を出さずに確かめる段があり（試しで先に）、要約の作りが「確かめていない」と書いてある。入れる段は「S0 の確かめより前、かつ S1 の前」', () => {
    const four = doc.slice(doc.indexOf('## 4.'), doc.indexOf('## 5.'));
    expect(four).toContain('控えが、本物の今の値と同じかを、値を出さずに確かめる');
    expect(four).toContain('read -r GOOGLE_CLIENT_IDS_PROD_PREV && export GOOGLE_CLIENT_IDS_PROD_PREV');
    expect(four).toContain('printf %s "${GOOGLE_CLIENT_IDS_PROD_PREV:?}" | shasum -a 256');
    expect(four).toContain('supabase secrets list --project-ref "${SUPABASE_PROJECT_REF_PROD:?}"');
    expect(four).toContain('合わなければ止まります');
    expect(four).toContain('同じ作りかは、確かめていません');
    expect(four).toContain('先に、**試し**');
    expect(four).toContain('控えが本物と同じかは確かめていない');
    expect(four).toContain('S0 の確かめより前、かつ S1 の前');
  });

  test('6 章：前の条件に SUPABASE_PROJECT_REF_PROD と U2 の T2〜T4。3 か所目を値を出さずに比べる 1 行と、「まだ打っていません」', () => {
    const six = doc.slice(doc.indexOf('## 6.'), doc.indexOf('## 7.'));
    expect(six).toContain('SUPABASE_PROJECT_REF_PROD');
    expect(six).toContain('T2〜T4');
    expect(six).toContain('.env.trial.local');
    expect(six).toContain('check-google-client.mjs');
    expect(six).toContain('まだ打っていません');
  });

  test('11 章：試しの戻しに、向き先を試しにする link と「向き先は本物ではありません（試し）」を見る段がある', () => {
    const eleven = doc.slice(doc.indexOf('## 11.'), doc.indexOf('## 12.'));
    expect(eleven).toContain('supabase link --project-ref "${SUPABASE_PROJECT_REF_TEST:?}"');
    expect(eleven).toContain('向き先は本物ではありません（試し）');
  });

  test('7 章の 2：新しい ID が入ったことを、値を出さずに見る方法（secrets list の要約が変わった・足したあとの一覧の要約と同じ）が書いてある', () => {
    const seven = doc.slice(doc.indexOf('## 7.'), doc.indexOf('## 8.'));
    expect(seven).toContain('値を出さずに見る');
    expect(seven).toContain('printf %s "${GOOGLE_CLIENT_IDS_PROD_NEXT:?}" | shasum -a 256');
    expect(seven).toContain('S1 の前に見る');
  });

  test('文書に、鍵・秘密・本物のクライアント ID の形がない', () => {
    expect(doc).not.toMatch(/service_role|sb_secret_|BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY|eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/);
    expect(doc).not.toMatch(/googleusercontent\.apps\.[A-Za-z0-9]/);
    expect(doc).not.toMatch(/[0-9]{8,}-[a-z0-9]{20,}\.apps/);
  });
});
