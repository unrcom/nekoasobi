/**
 * AppState の React の側（PD1）。4 つの context と、読み口の hook 4 つ（`usePlay`・`useAccount`・`useScreen`・`usePorts`）。
 *   PlayContext     settings・debugFlags・playing ＋ updateSettings・setCameraOn・addPlayCount（U4）・toggleCameraDebug・enterPlay・leavePlay
 *   AccountContext  account・operation・result・providers・pendingStatus・showLegacyNotice・loginRestore・storageKinds・rereading・rereadFailed
 *                   ＋ start・restoreAtWelcome・link・restoreIntoLinked・deleteAccount・retryPending・leaveWelcome・rereadAccountState
 *   ScreenContext   ready・route・notices・saveError・saveBlocked・cameraProbeOn
 *   PortsContext    records・log・page・netProbe・platform・versionLabel・readCameraPermission（U4。聞かずに読む）（作ったときの 1 つの値のまま）
 * 中身（controller）は React に依存しない（`appController.ts`）。ここは、束ごとに `useSyncExternalStore` で読み、束の値を `useMemo` で作る。
 * 関数は controller が 1 回だけ作ったものを渡す（参照が変わらない）。provider は、聞き耳（AppState）を 1 つだけ持つ（controller が持つ）。
 * 今の `AppProvider.tsx`・`useApp()`（1 つの context）は、Step 24 でなくなった。`app/_layout.tsx` は、この provider の下に `RootNavigator` を置く。
 */
import React, { createContext, useContext, useEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import { AccessibilityInfo, AppState } from 'react-native';

import { AnnouncerProvider, createAnnouncer, type Announcer } from '../ui/announcer';
import { ScreenPresenceContext } from '../ui/hooks';
import type { AppServices } from './assemble';
import {
  createAppController,
  type AccountState,
  type AppController,
  type ControllerEnv,
  type PlayState,
  type ScreenState,
} from './appController';

type ControllerFns = Pick<
  AppController,
  | 'updateSettings'
  | 'setCameraOn'
  | 'addPlayCount'
  | 'toggleCameraDebug'
  | 'enterPlay'
  | 'leavePlay'
  | 'start'
  | 'restoreAtWelcome'
  | 'link'
  | 'restoreIntoLinked'
  | 'deleteAccount'
  | 'logout'
  | 'switchAccount'
  | 'retryPending'
  | 'leaveWelcome'
  | 'rereadAccountState'
  | 'acknowledgeLoss'
>;

export type PlayValue = PlayState &
  Pick<ControllerFns, 'updateSettings' | 'setCameraOn' | 'addPlayCount' | 'toggleCameraDebug' | 'enterPlay' | 'leavePlay'>;
export type AccountValue = AccountState &
  Pick<
    ControllerFns,
    | 'start'
    | 'restoreAtWelcome'
    | 'link'
    | 'restoreIntoLinked'
    | 'deleteAccount'
    | 'logout'
    | 'switchAccount'
    | 'retryPending'
    | 'leaveWelcome'
    | 'rereadAccountState'
    | 'acknowledgeLoss'
  >;
export type ScreenValue = ScreenState;
export type PortsValue = {
  records: AppServices['records'];
  log: AppServices['log'];
  page: AppServices['page'];
  netProbe: () => Promise<boolean>;
  platform: AppServices['platform'];
  versionLabel: string;
  /** 端末（OS）のカメラの許可の状態を、聞かずに読む（U4。許可は頼まない） */
  readCameraPermission: AppServices['cameraPermission'];
};

const PlayContext = createContext<PlayValue | null>(null);
const AccountContext = createContext<AccountValue | null>(null);
const ScreenContext = createContext<ScreenValue | null>(null);
const PortsContext = createContext<PortsValue | null>(null);

function need<T>(value: T | null, name: string): T {
  if (!value) throw new Error(`${name} must be used inside <AppStateProvider>`);
  return value;
}
export const usePlay = (): PlayValue => need(useContext(PlayContext), 'usePlay');
export const useAccount = (): AccountValue => need(useContext(AccountContext), 'useAccount');
export const useScreen = (): ScreenValue => need(useContext(ScreenContext), 'useScreen');
export const usePorts = (): PortsValue => need(useContext(PortsContext), 'usePorts');

export type AppStateProviderProps = {
  services: AppServices;
  children: React.ReactNode;
  /** 前面・後ろの聞き耳の窓口（初めは React Native の `AppState`。テストは偽物を渡す） */
  appState?: ControllerEnv['appState'];
  /** 読み上げの関数（初めは `AccessibilityInfo.announceForAccessibility`） */
  speak?: (text: string) => void;
};

function useSlice<K extends 'play' | 'account' | 'screen'>(controller: AppController, slice: K) {
  return useSyncExternalStore(
    (listener) => controller.subscribe(slice, listener),
    () => controller.getSlice(slice),
    () => controller.getSlice(slice),
  );
}

export function AppStateProvider({ services, children, appState, speak }: AppStateProviderProps) {
  const holder = useRef<{ controller: AppController; announcer: Announcer } | null>(null);
  if (!holder.current) {
    const env: ControllerEnv = {
      appState: appState ?? {
        get currentState() {
          return AppState.currentState ?? 'active';
        },
        addEventListener: (type, listener) => AppState.addEventListener(type, listener),
      },
    };
    const announcer = createAnnouncer({
      speak: speak ?? ((text) => AccessibilityInfo.announceForAccessibility(text)),
      initialActive: env.appState.currentState === 'active',
      onError: () => services.log.report('unknown_value', { place: 'announce', field: 'speak' }),
    });
    holder.current = { controller: createAppController(services, announcer, env), announcer };
  }
  const { controller, announcer } = holder.current;

  useEffect(() => {
    void controller.boot();
    return () => controller.dispose();
  }, [controller]);

  const fns = useMemo<ControllerFns>(
    () => ({
      updateSettings: controller.updateSettings,
      setCameraOn: controller.setCameraOn,
      addPlayCount: controller.addPlayCount,
      toggleCameraDebug: controller.toggleCameraDebug,
      enterPlay: controller.enterPlay,
      leavePlay: controller.leavePlay,
      start: controller.start,
      restoreAtWelcome: controller.restoreAtWelcome,
      link: controller.link,
      restoreIntoLinked: controller.restoreIntoLinked,
      deleteAccount: controller.deleteAccount,
      logout: controller.logout,
      switchAccount: controller.switchAccount,
      retryPending: controller.retryPending,
      leaveWelcome: controller.leaveWelcome,
      rereadAccountState: controller.rereadAccountState,
      acknowledgeLoss: controller.acknowledgeLoss,
    }),
    [controller],
  );

  const play = useSlice(controller, 'play');
  const account = useSlice(controller, 'account');
  const screen = useSlice(controller, 'screen');

  const playValue = useMemo<PlayValue>(
    () => ({
      ...play,
      updateSettings: fns.updateSettings,
      setCameraOn: fns.setCameraOn,
      addPlayCount: fns.addPlayCount,
      toggleCameraDebug: fns.toggleCameraDebug,
      enterPlay: fns.enterPlay,
      leavePlay: fns.leavePlay,
    }),
    [play, fns],
  );
  const accountValue = useMemo<AccountValue>(
    () => ({
      ...account,
      start: fns.start,
      restoreAtWelcome: fns.restoreAtWelcome,
      link: fns.link,
      restoreIntoLinked: fns.restoreIntoLinked,
      deleteAccount: fns.deleteAccount,
      logout: fns.logout,
      switchAccount: fns.switchAccount,
      retryPending: fns.retryPending,
      leaveWelcome: fns.leaveWelcome,
      rereadAccountState: fns.rereadAccountState,
      acknowledgeLoss: fns.acknowledgeLoss,
    }),
    [account, fns],
  );
  const portsValue = useMemo<PortsValue>(
    () => ({
      records: services.records,
      log: services.log,
      page: services.page,
      netProbe: () => services.net.isOnline(),
      platform: services.platform,
      versionLabel: services.versionLabel,
      readCameraPermission: services.cameraPermission,
    }),
    [services],
  );

  return (
    <PortsContext.Provider value={portsValue}>
      <AnnouncerProvider announcer={announcer}>
        <ScreenPresenceContext.Provider value={controller.setScreenPresence}>
          <PlayContext.Provider value={playValue}>
            <AccountContext.Provider value={accountValue}>
              <ScreenContext.Provider value={screen}>{children}</ScreenContext.Provider>
            </AccountContext.Provider>
          </PlayContext.Provider>
        </ScreenPresenceContext.Provider>
      </AnnouncerProvider>
    </PortsContext.Provider>
  );
}
