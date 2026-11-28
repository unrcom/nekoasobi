/**
 * LookDetectionHost（つなぎの作り。BR6.1）のテスト。vision-camera・見分けの部品（橋）は模して、
 * 許可を聞く 1 か所・映像を出さない・終えたあとの返事・箱の返し方を見る。
 * 見分けの部品そのものは模して「動いたこと」にしない：橋が返す答えの形を作って渡し、決まりが受け取れるかを見る。
 */
import { act, render, type RenderResult } from '@testing-library/react-native';
import React from 'react';

import { capabilityFor } from '../../src/domain/lookDetection';
import type { LookFeed } from '../../src/domain/lookSession';
import { LookDetectionHost, type LookDetectionControls } from '../../src/ui/LookDetection';

const mockCamera = jest.fn((_props: Record<string, unknown>) => null);
const mockRequestPermission = jest.fn();
const mockFrameOutputProps: Array<{ onFrame: (frame: unknown) => void; pixelFormat?: string }> = [];
const mockDetect = jest.fn();
const mockCapability = jest.fn();
const mockAvailable = jest.fn();

jest.mock('react-native-vision-camera', () => ({
  Camera: (props: Record<string, unknown>) => mockCamera(props),
  useCameraDevice: () => ({ id: 'front-1' }),
  useFrameOutput: (props: { onFrame: (frame: unknown) => void; pixelFormat?: string }) => {
    mockFrameOutputProps.push(props);
    return { kind: 'frame-output' };
  },
  getCameraDevice: () => ({ id: 'front-1' }),
  VisionCamera: {
    requestCameraPermission: () => mockRequestPermission(),
    createDeviceFactory: async () => ({}),
  },
}));

jest.mock('../../modules/look-detector', () => ({
  capability: () => mockCapability(),
  detect: (...args: unknown[]) => mockDetect(...args),
  isLookDetectorAvailable: () => mockAvailable(),
}));

type Probe = { feed: LookFeed; controls: LookDetectionControls };

function Harness({ enabled = true, previewVisible = false, probe }: { enabled?: boolean; previewVisible?: boolean; probe: { current: Probe | null } }) {
  return (
    <LookDetectionHost enabled={enabled} previewVisible={previewVisible} previewStyle={{ flex: 1 }}>
      {(feed, controls) => {
        probe.current = { feed, controls };
        return null;
      }}
    </LookDetectionHost>
  );
}

function fakeFrame(overrides: Partial<{ hasNativeBuffer: boolean }> = {}) {
  return {
    hasNativeBuffer: overrides.hasNativeBuffer ?? true,
    orientation: 'up',
    isMirrored: true,
    getNativeBuffer: jest.fn(() => ({ pointer: { toString: () => '12345' } })),
    dispose: jest.fn(),
  };
}

const goodAnswer = { cat: { present: true, looking: 'no' }, human: { present: false, looking: 'no' }, ms: 120 };

/** 時計を少し進めて、頼んだことが片づくのを待つ（act の中で）。 */
async function settle(ms = 30) {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });
}

async function renderHost(options: { previewVisible?: boolean } = {}) {
  const probe: { current: Probe | null } = { current: null };
  let view: RenderResult | null = null;
  await act(async () => {
    view = await render(<Harness probe={probe} previewVisible={options.previewVisible} />);
  });
  await settle();
  return { probe, view: view as unknown as RenderResult };
}

async function ask(probe: { current: Probe | null }) {
  await act(async () => {
    probe.current?.controls.requestPermission();
  });
  await settle();
}

beforeEach(() => {
  jest.clearAllMocks();
  mockFrameOutputProps.length = 0;
  mockAvailable.mockReturnValue(true);
  mockCapability.mockResolvedValue({ ok: true, capability: capabilityFor('ios') });
  mockRequestPermission.mockResolvedValue(true);
  mockDetect.mockResolvedValue(goodAnswer);
});

describe('LookDetectionHost：部品がない・許可（BR2.1〜BR2.6・SD7）', () => {
  it('見分けの部品がないときは、許可を聞かず、カメラも開かず、unsupported（no_native_module）になる', async () => {
    mockAvailable.mockReturnValue(false);
    const { probe } = await renderHost();
    expect(probe.current?.feed.status).toBe('unsupported');
    expect(probe.current?.feed.unsupportedReason).toBe('no_native_module');
    await ask(probe);
    expect(mockRequestPermission).not.toHaveBeenCalled();
    expect(mockCamera).not.toHaveBeenCalled();
  });

  it('許可は、頼まれたときに 1 回だけ聞く。ready になる前に頼まれたら、ready になってすぐ聞く', async () => {
    const { probe } = await renderHost();
    await ask(probe);
    await ask(probe);
    expect(probe.current?.feed.status).toBe('running');
    expect(mockRequestPermission).toHaveBeenCalledTimes(1);
    expect(probe.current?.feed.capability).toEqual(capabilityFor('ios'));
  });

  it('頼まれなければ、ready のまま許可を聞かない', async () => {
    const { probe } = await renderHost();
    expect(probe.current?.feed.status).toBe('ready');
    expect(mockRequestPermission).not.toHaveBeenCalled();
  });

  it('許可を断られたら denied になり、カメラを開かない', async () => {
    mockRequestPermission.mockResolvedValue(false);
    const { probe } = await renderHost();
    await ask(probe);
    expect(probe.current?.feed.status).toBe('denied');
    expect(mockCamera).not.toHaveBeenCalled();
  });
});

describe('LookDetectionHost：画面が開いた直後の頼み', () => {
  it('回ができる前（子の効果が先に動く）に頼まれた許可も、捨てずに、ready になったらすぐ聞く', async () => {
    const probe: { current: Probe | null } = { current: null };
    function AskOnMount() {
      return (
        <LookDetectionHost enabled>
          {(feed, controls) => {
            probe.current = { feed, controls };
            return <RequestOnMount controls={controls} />;
          }}
        </LookDetectionHost>
      );
    }
    function RequestOnMount({ controls }: { controls: LookDetectionControls }) {
      React.useEffect(() => {
        controls.requestPermission();
      }, [controls]);
      return null;
    }
    await act(async () => {
      await render(<AskOnMount />);
    });
    await settle();
    expect(mockRequestPermission).toHaveBeenCalledTimes(1);
    expect(probe.current?.feed.status).toBe('running');
  });
});

describe('LookDetectionHost：映像（BR5.2）', () => {
  async function runWith(previewVisible: boolean) {
    const { probe } = await renderHost({ previewVisible });
    await ask(probe);
    expect(mockCamera).toHaveBeenCalled();
    return mockCamera.mock.calls[mockCamera.mock.calls.length - 1][0] as { style: Record<string, unknown> };
  }

  it('previewVisible が false のときは、映像を画面に出さない（見えない大きさ・透明）', async () => {
    const props = await runWith(false);
    expect(props.style).toMatchObject({ width: 1, height: 1, opacity: 0 });
  });

  it('previewVisible が true（確かめ画面）のときだけ、渡された大きさで映像を出す', async () => {
    const props = await runWith(true);
    expect(props.style).toEqual({ flex: 1 });
  });
});

describe('LookDetectionHost：コマと返事（BR3.1〜BR3.4）', () => {
  async function runningHost() {
    const ctx = await renderHost();
    await ask(ctx.probe);
    expect(ctx.probe.current?.feed.status).toBe('running');
    const onFrame = mockFrameOutputProps[mockFrameOutputProps.length - 1].onFrame;
    return { ...ctx, onFrame };
  }

  it('取るコマは、箱を取り出してすぐ dispose し、番号の文字列を見分けの部品へ渡す。返事は今の結果になる', async () => {
    const { probe, onFrame } = await runningHost();
    const frame = fakeFrame();
    await act(async () => {
      onFrame(frame);
    });
    await settle();
    expect(frame.getNativeBuffer).toHaveBeenCalledTimes(1);
    expect(frame.dispose).toHaveBeenCalledTimes(1);
    expect(mockDetect).toHaveBeenCalledWith('12345', 'up', true);
    expect(probe.current?.feed.observation).toMatchObject({ cat: 'visible', human: 'absent' });
    expect(probe.current?.feed.debug.detectCount).toBe(1);
  });

  it('箱を取らないコマ（500 ms たっていない・箱がない）は、dispose() だけして、箱を取り出さない', async () => {
    const { onFrame } = await runningHost();
    await act(async () => {
      onFrame(fakeFrame());
    });
    const tooSoon = fakeFrame();
    const noBuffer = fakeFrame({ hasNativeBuffer: false });
    await act(async () => {
      onFrame(tooSoon);
      onFrame(noBuffer);
    });
    expect(tooSoon.getNativeBuffer).not.toHaveBeenCalled();
    expect(tooSoon.dispose).toHaveBeenCalledTimes(1);
    expect(noBuffer.getNativeBuffer).not.toHaveBeenCalled();
    expect(noBuffer.dispose).toHaveBeenCalledTimes(1);
    expect(mockDetect).toHaveBeenCalledTimes(1);
  });

  it('誤りは、名前だけで数えられ、結果は作られない（running のまま）', async () => {
    mockDetect.mockRejectedValue(new Error('frame_failed ' + 'x'.repeat(300)));
    const { probe, onFrame } = await runningHost();
    await act(async () => {
      onFrame(fakeFrame());
    });
    await settle();
    expect(probe.current?.feed.debug.errorCount).toBe(1);
    expect(probe.current?.feed.debug.lastError).toBe('frame_failed');
    expect(probe.current?.feed.status).toBe('running');
    expect(probe.current?.feed.observation).toBeNull();
  });

  it('終えたあと（enabled が false）に来た返事は、使わない', async () => {
    let resolve: (value: unknown) => void = () => undefined;
    mockDetect.mockReturnValue(new Promise((r) => (resolve = r)));
    const { probe, view } = await renderHost();
    await ask(probe);
    expect(probe.current?.feed.status).toBe('running');
    const onFrame = mockFrameOutputProps[mockFrameOutputProps.length - 1].onFrame;
    await act(async () => {
      onFrame(fakeFrame());
    });
    await act(async () => {
      await view.rerender(<Harness probe={probe} enabled={false} />);
    });
    await settle();
    expect(probe.current?.feed.status).toBe('off');
    await act(async () => {
      resolve(goodAnswer);
    });
    await settle();
    expect(probe.current?.feed.status).toBe('off');
    expect(probe.current?.feed.observation).toBeNull();
  });
});
