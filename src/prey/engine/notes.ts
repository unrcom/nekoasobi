/**
 * 警告の受け渡しの「出す側」（PreyEngine。N1〜N5・D11・GR13）。
 * 世界を JS のスレッドで作って UI スレッドへ渡すと、世界の warned.notes と、獲物の状態・部品の状態の notes は、
 * 別々の写しになる（渡すときの写しは、出てくる所ごとに新しい物を作るため）。そのため、各操作の最初に、
 * 入れ直し済みか（boundTo が notes と同じ物か）を見て、違えば bindNotes で入れ直す。入れ直した入れ物の参照を boundTo に覚えるので、
 * 世界を読んで書き戻したときの写しの世界も、boundTo !== notes になって、また 1 回入れ直す（数で覚えると、写しで 1 のまま届き、入れ直しが飛ぶ）。
 * 各操作の最後に、記録があれば drainNotes で端末のログに出す。
 */
import { isModifiedState } from '../behaviors/modifiers';
import { NOTE_LABELS } from '../kinds/noteLabels';
import type { World } from '../types';
import { show, warnedOf } from './guards';

/**
 * 獲物の状態（かぶせた種類は、鎖の部品の own と、いちばん中の状態）の notes を、世界の warned.notes へ入れ直す。
 * notes を持つ持ち物だけに入れ、持たない状態（今の 5 種類・probe など）は飛ばす。新しい配列や物は作らない（添字の for と鎖の while だけ）。
 */
export function bindNotes(world: World): void {
  'worklet';
  const warned = warnedOf(world);
  const n = warned.notes;
  for (let i = 0; i < world.agents.length; i += 1) {
    let s: unknown = world.agents[i].state;
    while (s !== null && typeof s === 'object') {
      if (isModifiedState(s)) {
        // 部品をかぶせた状態：own に入れて、内側へ
        const own = s.own as { notes?: unknown } | null;
        if (own !== null && typeof own === 'object' && 'notes' in own) own.notes = n;
        s = s.inner;
      } else {
        // いちばん中の状態
        if ('notes' in s) (s as { notes?: unknown }).notes = n;
        break;
      }
    }
  }
  warned.boundTo = n;
}

/**
 * 記録を、順に端末のログへ 1 回ずつ出し、count を 0 に戻す。seen は戻さない（同じ code は、このあと並びに入らない）。
 * 文は `${名前} 受け取った値=${値}`。表にない code は `note#<code>`。投げない。
 */
export function drainNotes(world: World, labels?: readonly string[]): void {
  'worklet';
  // 表の初めの値は、引数の初めの値（`labels = NOTE_LABELS`）にしない：worklet では、閉じ込みの変数を本体の先頭で取り出すので、
  // 引数の初めの値の中では、まだ読めない（UI スレッドで ReferenceError になる。ビルド 13 の落ち）。本体の中で読む
  const names = labels ?? NOTE_LABELS;
  const n = warnedOf(world).notes;
  const count = n.count;
  for (let i = 0; i < count; i += 1) {
    const code = n.codes[i];
    const label = names[code] ?? `note#${code}`;
    console.warn(`${label} 受け取った値=${show(n.got[i])}`);
  }
  n.count = 0;
}
