/** S8 獲物個別設定（`/prey/<種類>`）。画面の中身は `src/screens/PreySettingsScreen.tsx`（route が home のとき、`RootNavigator` が開く） */
import React from 'react';

import { PreySettingsScreen } from '../../src/screens/PreySettingsScreen';

export default function PreySettings() {
  return <PreySettingsScreen />;
}
