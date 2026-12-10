/** S9b ログアウトの確認（U5）。画面の中身は `src/screens/LogoutConfirmScreen.tsx`（route が home のとき、`RootNavigator` が開く） */
import React from 'react';

import { LogoutConfirmScreen } from '../src/screens/LogoutConfirmScreen';

export default function Logout() {
  return <LogoutConfirmScreen />;
}
