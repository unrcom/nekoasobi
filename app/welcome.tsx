/** S0 はじめに。画面の中身は `src/screens/WelcomeScreen.tsx`（route が welcome のときだけ、`RootNavigator` が開く） */
import React from 'react';

import { WelcomeScreen } from '../src/screens/WelcomeScreen';

export default function Welcome() {
  return <WelcomeScreen />;
}
