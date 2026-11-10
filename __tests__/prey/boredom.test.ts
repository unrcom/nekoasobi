import {
  BORED_MULTIPLIER,
  boredMultiplierOf,
  INITIAL_BOREDOM_STATE,
  observeBoredom,
} from '../../src/prey/boredom';
import { NO_BORED_MULTIPLIER } from '../../src/prey/types';

const T0 = 1_000_000;
const BORED_SECONDS = 10;

describe('boredom (FR6.1)', () => {
  it('applies the 2x speed / 1.5x size multiplier once the cat has been visible-only for boredSeconds', () => {
    let s = observeBoredom(INITIAL_BOREDOM_STATE, T0, true);
    expect(boredMultiplierOf(s, T0 + 5_000, BORED_SECONDS, true)).toEqual(NO_BORED_MULTIPLIER);
    expect(boredMultiplierOf(s, T0 + 10_000, BORED_SECONDS, true)).toEqual(BORED_MULTIPLIER);
    // ネコがまた見たら元に戻る
    s = observeBoredom(s, T0 + 10_000, false);
    expect(boredMultiplierOf(s, T0 + 10_000, BORED_SECONDS, true)).toEqual(NO_BORED_MULTIPLIER);
  });
});

describe('boredom (FR6.2)', () => {
  it('never applies the multiplier when the device cannot tell whether the cat is looking', () => {
    const s = observeBoredom(INITIAL_BOREDOM_STATE, T0, true);
    expect(boredMultiplierOf(s, T0 + 30_000, BORED_SECONDS, false)).toEqual(NO_BORED_MULTIPLIER);
  });
});
