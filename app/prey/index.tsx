/** S7 獲物選択（`/prey`）。画面の中身は `src/screens/PreySelectScreen.tsx`（route が home のとき、`RootNavigator` が開く） */
import React from 'react';

import { PreySelectScreen } from '../../src/screens/PreySelectScreen';

export default function PreySelect() {
  return <PreySelectScreen />;
}
