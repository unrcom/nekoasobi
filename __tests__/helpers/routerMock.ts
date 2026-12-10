/**
 * expo-router の代わり。画面のテストでは、どの画面へ移ろうとしたかだけを確かめる。
 * 使い方：jest.mock('expo-router', () => require('../helpers/routerMock'));
 */
export const mockRouter = {
  push: jest.fn(),
  replace: jest.fn(),
  back: jest.fn(),
};

/** `focus` の聞き手（U5：S9 が、S9b から戻って前に出たとき、「ログアウト」をもう一度開けるようにする）。`emitFocus()` で呼ぶ */
const focusListeners = new Set<() => void>();

/** 画面ごとの navigation（スワイプで戻れるかを切りかえる `setOptions` と、前に出たことを聞く `addListener('focus', …)`）。S9・S9b */
export const mockNavigation = {
  setOptions: jest.fn(),
  addListener(event: string, listener: () => void) {
    if (event === 'focus') focusListeners.add(listener);
    return () => void focusListeners.delete(listener);
  },
};

/** 画面が前に出た（S9b を閉じて S9 に戻った）ことを、聞き手に知らせる */
export function emitFocus(): void {
  for (const listener of [...focusListeners]) listener();
}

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
  focusListeners.clear();
}
