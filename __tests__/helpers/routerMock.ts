/**
 * expo-router の代わり。画面のテストでは、どの画面へ移ろうとしたかだけを確かめる。
 * 使い方：jest.mock('expo-router', () => require('../helpers/routerMock'));
 */
export const mockRouter = {
  push: jest.fn(),
  replace: jest.fn(),
  back: jest.fn(),
};

/** 画面ごとの navigation（スワイプで戻れるかを切りかえる `setOptions` だけ使う。S9） */
export const mockNavigation = {
  setOptions: jest.fn(),
};

export function useRouter() {
  return mockRouter;
}

export function useNavigation() {
  return mockNavigation;
}

export function resetRouter() {
  mockRouter.push.mockReset();
  mockRouter.replace.mockReset();
  mockRouter.back.mockReset();
  mockNavigation.setOptions.mockReset();
}
