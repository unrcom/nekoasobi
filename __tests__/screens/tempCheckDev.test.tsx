/**
 * 確かめ画面：開発用のビルド（`__DEV__` が真。診断の印はなし）。危ない部品が、今までどおり出る（BR3.2）。本体は `__tests__/helpers/tempCheckBuild.tsx`。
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

setBuild('開発用');
defineTempCheckBuildTests('開発用');
