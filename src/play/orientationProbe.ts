/**
 * 向きの診断（確かめ用。Build and Test の戻り 1・2。起動して最初の遊びの固定を、実機で見るため）。
 * 診断が入っているビルドでだけ、遊びの始めに、次の 6 つの値を集めて、画面の隅に出す（`probeFlag.ts` がオフなら、何も呼ばない）。
 * 「部品の…」は、expo-screen-orientation が覚えている値で、OS や画面の本当の様子ではない（確認の指摘 R-12・R-19）。
 *   遊び               起動してから何回目の遊びか（1 回目が「起動して最初」）
 *   部品の向き（始め）  遊びを始めたとき、部品が答えた向き（起動直後は当て推量のおそれ。固定には使わず、見せるためだけに読む）
 *   頼んだ固定          窓の形から決めて頼んだ固定。縦（上下どちらも可）を断られて、縦（上）で頼み直したときは、「A→B」と出す
 *   頼んだあとの部品の固定 頼みが済んだ直後に、部品が答えた固定（OS の本当の様子ではない。頼んだ値と同じでも、画面が固定された証拠にはならない）
 *   1 秒後の部品の向き   頼みの 1 秒後に、部品が答えた向き
 *   失敗               固定の頼みが失敗したか。失敗の名前と、あれば部品のまちがいの `code`（本文は入れない）。頼み直しがあったときは、その旨
 * 集めるのが失敗しても、遊びは変えない（値は「?」にする）。
 */
import * as ScreenOrientation from 'expo-screen-orientation';

export type ProbeValues = {
  play: number;
  read: string;
  requested: string;
  after: string;
  later: string;
  failed: string;
};

let playCounter = 0;

/** 起動してから何回目の遊びか（この関数を呼ぶたびに 1 つ上がる） */
export function nextPlayNumber(): number {
  playCounter += 1;
  return playCounter;
}

/** 数の値から、列挙の名前を引く（部品の本物は両方向に引ける。偽物は片方向なので、値で探す） */
export function nameOf(table: Record<string, string | number>, value: unknown): string {
  const found = Object.entries(table).find(([, v]) => v === value);
  return found ? found[0] : `?${String(value)}`;
}

/**
 * 表示の名前。「部品の…」は、expo-screen-orientation が覚えている値で、OS や画面の本当の様子ではない
 * （確認の指摘 R-12）。固定の決めには使っていない（窓の形だけで決める。Step 26）。
 */
export function probeLines(v: ProbeValues): string[] {
  return [
    `遊び ${v.play} 回目（起動から）`,
    `部品の向き（始め）${v.read}`,
    `頼んだ固定 ${v.requested}`,
    `頼んだあとの部品の固定 ${v.after}`,
    `1 秒後の部品の向き ${v.later}`,
    `失敗 ${v.failed}`,
  ];
}

export const PROBE_LATER_MS = 1000;

/** まちがいの名前と、あれば `code`（文字のとき）。本文は入れない */
export function errorLabel(error: unknown): string {
  if (!(error instanceof Error)) return 'unknown';
  const name = error.name.length > 0 ? error.name : 'unknown';
  const code = (error as { code?: unknown }).code;
  return typeof code === 'string' && code.length > 0 ? `${name}/${code}` : name;
}

/**
 * 固定の頼み（`locking`）に合わせて、値を集める。投げない・待たせない（遊びの流れには、結果を渡さない）。
 * 値は、集まるたびに `onValues` へ渡す（最初は「?」）。
 */
export function trackProbe(
  start: { play: number; reading: Promise<ScreenOrientation.Orientation>; requested: ScreenOrientation.OrientationLock },
  locking: Promise<{ requested: ScreenOrientation.OrientationLock; fellBack: boolean }>,
  onValues: (values: ProbeValues) => void,
): void {
  let values: ProbeValues = {
    play: start.play,
    read: '?',
    requested: nameOf(ScreenOrientation.OrientationLock as unknown as Record<string, number>, start.requested),
    after: '?',
    later: '?',
    failed: '?',
  };
  const push = (patch: Partial<ProbeValues>) => {
    values = { ...values, ...patch };
    try {
      onValues(values);
    } catch {
      // 診断の表示の失敗は、遊びに持ち込まない
    }
  };
  push({});
  start.reading.then(
    (read) => push({ read: nameOf(ScreenOrientation.Orientation as unknown as Record<string, number>, read) }),
    () => push({ read: '読めない' }),
  );
  const lockNames = ScreenOrientation.OrientationLock as unknown as Record<string, number>;
  locking
    .then(
      (lock) => {
        if (!lock.fellBack) return { failed: 'なし', requested: values.requested };
        const first = values.requested;
        return { failed: '断られ、頼み直した（縦（上））', requested: `${first}→${nameOf(lockNames, lock.requested)}` };
      },
      (error: unknown) => ({ failed: errorLabel(error), requested: values.requested }),
    )
    .then(async ({ failed, requested }) => {
      push({ failed, requested });
      try {
        const after = await ScreenOrientation.getOrientationLockAsync();
        push({ after: nameOf(ScreenOrientation.OrientationLock as unknown as Record<string, number>, after) });
      } catch {
        push({ after: '読めない' });
      }
      await new Promise<void>((resolve) => setTimeout(resolve, PROBE_LATER_MS));
      try {
        const later = await ScreenOrientation.getOrientationAsync();
        push({ later: nameOf(ScreenOrientation.Orientation as unknown as Record<string, number>, later) });
      } catch {
        push({ later: '読めない' });
      }
    })
    .catch(() => undefined);
}
