/**
 * 猫じゃらしの動きの部品（FR1.1・FR1.3）。動きは toyMotion.ts の関数をそのまま使う。
 * 状態：止まる・素早く飛ぶ・小刻みに揺れる・捕まって止まっている・引っ込む・隠れている・伸びて出てくる（teaser.phase）
 */
import type { Behavior } from '../types';
import { appearToyState, createToyState, stepToyState, syncToySize, toyTouchArea, type ToyAgentState } from './strand';
import {
  distanceToToy,
  // worklet にした部品のメソッドと同じ名前にならないよう、別の名前で使う
  hitRadius as toyHitRadius,
  isToyOnScreen,
  isToyVisible,
  leaveTeaser,
  startle as startleToy,
} from './toyMotion';

export const teaserBehavior: Behavior<ToyAgentState> = {
  create(ctx) {
    'worklet';
    return createToyState('teaser', ctx);
  },
  appear(state, field, now, rand, bodySize) {
    'worklet';
    appearToyState(state, field, now, rand, bodySize);
  },
  step(state, field, now, dt, rand, bodySize) {
    'worklet';
    return stepToyState(state, field, now, dt, rand, bodySize);
  },
  startle(state, from, field, now, _rand, bodySize) {
    'worklet';
    syncToySize(state, bodySize);
    startleToy(state.toy, from, field, now);
    return null;
  },
  // U2（順番の去る動き。BR3.3）：触られたときの「引っ込む」と同じ局面にする。捕まえた止まりは付けず、音の合図は返さない
  leave(state, _field, _now, _rand, bodySize) {
    'worklet';
    syncToySize(state, bodySize);
    leaveTeaser(state.toy);
    return null;
  },
  isOnScreen(state, field) {
    'worklet';
    return isToyOnScreen(state.toy, field);
  },
  isVisible(state) {
    'worklet';
    return isToyVisible(state.toy);
  },
  touchArea(state, bodySize) {
    'worklet';
    return toyTouchArea(state, bodySize);
  },
  distanceTo(state, p) {
    'worklet';
    return distanceToToy(state.toy, p);
  },
  hitRadius(state, bodySize) {
    'worklet';
    syncToySize(state, bodySize);
    return toyHitRadius(state.toy);
  },
};
