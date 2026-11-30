/**
 * 警告の文の元になる表（N5・D5。U2-SD3）。値の名前の番号 code（0〜63）→ 名前の文字。
 * code ＝ 種類の並びの番号（0 から）× 8 ＋ 値の番号（0〜7）。種類の並びは PREY_KINDS の並び（string・tail・teaser・mouse・bird・ball・kedama）で、
 * 56 個。種類の id は、種類の定義（PREY_KINDS）から引く（名前 name は使わない。NFR5.1。id を二重に持たない）。
 * 表にない code は、drainNotes が `note#<code>` として出す。
 */
import { PREY_KIND_IDS } from './index';

/** 値の名前（U2-SD3 の表の並び。値の番号 0〜7） */
export const NOTE_VALUE_NAMES: readonly string[] = ['bodyScale', 'dt', 'now', 'touchedAt', 'field', 'visibleRect', 'rand', 'touchPoint'];

/** 直し方の短い言い方（U2-SD4 の表。値の番号と同じ並び） */
export const NOTE_FIXES: readonly string[] = [
  '1 を使った',
  '0 を使った（そのコマは進めない）',
  'そのコマは状態を変えずに返した',
  '触られていないものとして描いた',
  'そのコマは状態を変えずに返した（出るときは範囲の外の幅か高さを 1 として計算した）',
  '世界の広さを見えている広さとして使った',
  '0 以上 1 未満に収めた',
  '今の体の向きを使った',
];

export const NOTE_LABELS: readonly string[] = PREY_KIND_IDS.flatMap((id) => NOTE_VALUE_NAMES.map((name, i) => `${id}.${name} 範囲の外 → ${NOTE_FIXES[i]}`));
