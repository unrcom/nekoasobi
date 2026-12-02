/**
 * 今のプロジェクトのログインの保存のキー（C-S2）。Supabase の既定の決め方と同じ：`sb-<接続先の名前の最初の部分>-auth-token`。
 * 例：`https://abc.supabase.co` → `sb-abc-auth-token`。U6 が、v0.2 の古いログインのキーを探して消すとき、これだけは消さない。
 * 接続先が読めない・https でないときは、作らない（undefined）。投げない。値（住所）は、ログにも画面にも出さない。
 */
export function buildCurrentAuthKey(url: unknown): string | undefined {
  if (typeof url !== 'string') return undefined;
  try {
    const parsed = new URL(url.trim());
    if (parsed.protocol !== 'https:') return undefined;
    const head = parsed.hostname.split('.')[0];
    return head ? `sb-${head}-auth-token` : undefined;
  } catch {
    return undefined;
  }
}
