/**
 * 確かめ画面：診断ありのビルド（`ios-build.sh device --probe`。`__DEV__` は偽・`EXPO_PUBLIC_ORIENTATION_PROBE=1`）。危ない部品が、今までどおり出る（BR3.2）。
 * 本体は `__tests__/helpers/tempCheckBuild.tsx`。
 */
import { defineTempCheckBuildTests, setBuild } from '../helpers/tempCheckBuild';

jest.mock('expo-router', () => require('../helpers/routerMock'));
jest.mock('../../src/state/AppStateProvider', () => ({ useAccount: () => ({ account: { phase: 'anonymous' }, loginRestore: 'none' }) }));
jest.mock('expo-secure-store', () => ({
  AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 1,
  getItemAsync: jest.fn(async () => null),
  setItemAsync: jest.fn(async () => undefined),
  deleteItemAsync: jest.fn(async () => undefined),
}));

setBuild('診断あり');
defineTempCheckBuildTests('診断あり');
