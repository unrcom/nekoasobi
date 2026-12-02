/**
 * U8-UT-18（SD7・NFR1.3）：確かめ用の表示（CameraDebugOverlay）は、文字だけを描く（`View` と `Text` だけ）。誤りの文は 120 文字で切れる。
 */
import { act, screen } from '@testing-library/react-native';
import React from 'react';
import { AppState } from 'react-native';

import PlayScreen from '../../app/play';
import { clearLatestResult } from '../../src/state/resultStore';
import { makeHarness, renderWithApp } from '../helpers/appHarness';
import { resetRouter } from '../helpers/routerMock';
import { createU8AppState } from '../helpers/u8/fakeAppState';
import { feed } from '../helpers/u8/fakeLookFeed';
import { lookHost } from '../helpers/u8/fakeLookHost';

jest.mock('expo-router', () => require('../helpers/routerMock'));
jest.mock('../../src/ui/LookDetection', () => require('../helpers/u8/fakeLookHost'));

beforeEach(() => {
  jest.useFakeTimers();
  resetRouter();
  clearLatestResult();
  lookHost.reset();
});
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

type Node = { type: unknown; props: Record<string, unknown>; children: Array<Node | string> };

/** 木を歩いて、host の部品の種類（View・Text など）を全部集める */
function hostTypes(node: Node | string, out = new Set<string>()): Set<string> {
  if (typeof node === 'string') return out;
  if (typeof node.type === 'string') out.add(node.type);
  for (const child of node.children) hostTypes(child, out);
  return out;
}

describe('U8-UT-18: 確かめ用の表示は文字だけ', () => {
  it('U8-UT-18: オンで描くと、部品の種類が View と Text だけ。誤りの文は 120 文字で切れる', async () => {
    const h = makeHarness();
    h.flags.loaded = { cameraDebugOn: true };
    jest.spyOn(AppState, 'addEventListener').mockImplementation(createU8AppState().addEventListener as never);
    await renderWithApp(<PlayScreen />, h);
    const base = feed('running');
    await act(async () => lookHost.set({ ...base, debug: { ...base.debug, errorCount: 1, lastError: 'x'.repeat(300) as never } }));
    const overlay = screen.getByTestId('play-camera-debug');
    const types = hostTypes(overlay as never);
    expect([...types].sort()).toEqual(['Text', 'View']);
    const errorLine = screen.getByText(/^誤り: /);
    const text = String((errorLine.props.children as unknown) ?? '');
    expect(text.length).toBe('誤り: '.length + 120);
  });

  it('U8-UT-18: オフ（既定）では、確かめ用の表示が出ない', async () => {
    await renderWithApp(<PlayScreen />, makeHarness());
    expect(screen.queryByTestId('play-camera-debug')).toBeNull();
  });
});
