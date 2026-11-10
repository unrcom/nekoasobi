import { screen } from '@testing-library/react-native';
import React from 'react';

import GuideScreen from '../../app/guide';
import { makeHarness, renderWithApp } from '../helpers/appHarness';
import { resetRouter } from '../helpers/routerMock';

jest.mock('expo-router', () => require('../helpers/routerMock'));

beforeEach(() => {
  resetRouter();
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

describe('S2a 遊ぶ前の案内', () => {
  it('tells the owner the device can be placed on the floor or propped up (FR8.1)', async () => {
    await renderWithApp(<GuideScreen />, makeHarness());
    expect(screen.getByTestId('guide-placement')).toHaveTextContent(/床に置いても、立てかけても/);
  });
});
