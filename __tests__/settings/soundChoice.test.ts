/**
 * 種類ごとの音の選び（0.4.0 U10。`PreySetup.soundId`。BR2.2・BR3.1〜BR3.5・BR4.1・BR7.1）。
 * 初めの音・読み（0.3.1 までの保存・壊れた値）・変える決まり（setSound）・初めの値に戻す・写し（soundChoicesOf）・保存して読み直す・0.2 の読み替え。
 * 設定の部品は音のファイルを持たない（純粋な表 `SOUND_IDS` だけを読む）。
 */
import { PREY_KINDS } from '../../src/prey/kinds';
import { scaleDownTo50 } from '../../src/settings/countMath';
import { defaults } from '../../src/settings/defaults';
import { convertLegacy } from '../../src/settings/legacy';
import { normalizeSettings, parseStored, toStored } from '../../src/settings/reader';
import { apply, check, resetKind } from '../../src/settings/rules';
import { isSoundChoice, NO_SOUND, SOUND_IDS, soundChoicesOf } from '../../src/settings/soundIds';
import type { Change, DeviceSettings, PreySetup } from '../../src/settings/types';
import { createIosLikeStorage } from '../helpers/iosLikeStorage';
import { createHarness, storedText, TEST_CATALOG } from '../helpers/settingsHarness';

const parse = (text: string, catalog = TEST_CATALOG) => parseStored(text, catalog);
const setupOf = (s: DeviceSettings, kindId: string): PreySetup => s.preySetups.find((p) => p.kindId === kindId) as PreySetup;
/** 種類ごとの音の選びを、まとめて決めた設定（ほかは初めの値） */
function withSounds(sounds: Record<string, string>): DeviceSettings {
  const base = defaults(TEST_CATALOG);
  return { ...base, preySetups: base.preySetups.map((s) => (s.kindId in sounds ? { ...s, soundId: sounds[s.kindId] } : s)) };
}

describe('U10 初めの音（BR2.2）', () => {
  it('BR2.2: 本物の 7 種類の初めの値は、ボールとけだまが新しい音、ほかは今までの音。「音なし」ではない', () => {
    const initial = Object.fromEntries(defaults(PREY_KINDS).preySetups.map((s) => [s.kindId, s.soundId]));
    expect(initial).toEqual({ mouse: 'mouse-step', bird: 'bird-hop', ball: 'ball-bounce', kedama: 'kedama', string: 'string', tail: 'tail', teaser: 'teaser' });
  });

  it('BR2.2: 初めの音は、種類の一覧（PreyCatalog）の defaultSoundId から決まる（設定の部品に、種類ごとの音を書かない）', () => {
    const renamed = defaults(TEST_CATALOG.map((k) => ({ ...k, defaultSoundId: 'kedama' })));
    for (const s of renamed.preySetups) expect(s.soundId).toBe('kedama');
  });
});

describe('U10 読み手（BR3.2。FD-Q9）', () => {
  it('BR3.2: 音の項目がない保存（0.3.1 までの保存）は、初めの音で、「直した」に数えず、知らせも出さない', () => {
    const { result } = parse(storedText());
    expect(result.status).toBe('ok');
    expect(result.notice).toBe(false);
    expect(result.repairedParts).toEqual([]);
    for (const s of result.settings.preySetups) expect(s.soundId).toBe(TEST_CATALOG.find((k) => k.id === s.kindId)?.defaultSoundId);
  });

  it('BR3.2: 一覧の id と `none` は、そのまま読める（直さない・知らせない）', () => {
    const prey = { mouse: { soundId: 'teaser' }, ball: { soundId: NO_SOUND }, kedama: { soundId: 'kedama' } };
    const { result } = parse(storedText({ prey }));
    expect(result.status).toBe('ok');
    expect(result.repairedParts).toEqual([]);
    expect(setupOf(result.settings, 'mouse').soundId).toBe('teaser');
    expect(setupOf(result.settings, 'ball').soundId).toBe(NO_SOUND);
    expect(setupOf(result.settings, 'kedama').soundId).toBe('kedama');
  });

  it('BR3.2: 一覧にない id は、その種類の初めの音に直し、`<種類>.soundId` を直した所に入れて、知らせを出す。ほかの種類は変えない', () => {
    const { result } = parse(storedText({ prey: { ball: { soundId: 'no-such-sound' }, mouse: { soundId: NO_SOUND } } }));
    expect(setupOf(result.settings, 'ball').soundId).toBe('ball-bounce');
    expect(setupOf(result.settings, 'mouse').soundId).toBe(NO_SOUND);
    expect(result.repairedParts).toEqual(['ball.soundId']);
    expect(result.status).toBe('repaired');
    expect(result.notice).toBe(true);
  });

  it.each([
    ['数', 7],
    ['空の文字列', ''],
    ['null', null],
    ['真偽', true],
    ['オブジェクト', {}],
    ['配列', ['tail']],
    ['__proto__ という文字', '__proto__'],
    ['大文字の id', 'TAIL'],
    ['前後に空白のある id', ' tail'],
  ])('BR3.2: 文字列として一覧にない値（%s）は、初めの音に直し、知らせを出す', (_label, bad) => {
    const { result } = parse(storedText({ prey: { tail: { soundId: bad } } }));
    expect(setupOf(result.settings, 'tail').soundId).toBe('tail');
    expect(result.repairedParts).toEqual(['tail.soundId']);
    expect(result.notice).toBe(true);
  });

  it('BR3.2: 音を直しても、ほかの項目（間・大きさ・速さ）は、いままでどおり読める', () => {
    const { result } = parse(storedText({ prey: { mouse: { intervalSec: 10, spreadSec: 3, sizeScale: 1.5, speedScale: 0.8, soundId: 'nope' } } }));
    expect(setupOf(result.settings, 'mouse')).toMatchObject({ intervalSec: 10, spreadSec: 3, sizeScale: 1.5, speedScale: 0.8, soundId: 'mouse-step' });
  });

  it('BR3.1: 書いて読み直すと、同じ設定（音の選びを含む）。`none` も変わらない。保存の形は、種類ごとに soundId を 1 つ持つ', () => {
    const settings = withSounds({ mouse: 'ball-bounce', ball: NO_SOUND, tail: 'kedama' });
    const stored = toStored(settings);
    expect((stored.prey as Record<string, { soundId: string }>).mouse.soundId).toBe('ball-bounce');
    expect((stored.prey as Record<string, { soundId: string }>).ball.soundId).toBe(NO_SOUND);
    const { result } = parse(JSON.stringify(stored));
    expect(result.status).toBe('ok');
    expect(result.settings).toEqual(settings);
  });

  it('BR3.2: 書く前に整える（normalizeSettings）：メモリの中で壊れた選び（一覧にない値）は、初めの音に直って、直した所の名前が返る', () => {
    const broken = withSounds({ ball: 'ghost' });
    const out = normalizeSettings(broken, TEST_CATALOG);
    expect(setupOf(out.settings, 'ball').soundId).toBe('ball-bounce');
    expect(out.repairedParts).toEqual(['ball.soundId']);
    expect(normalizeSettings(withSounds({ ball: NO_SOUND }), TEST_CATALOG).repairedParts).toEqual([]);
  });
});

describe('U10 音を変える決まり（setSound。BR3.3）', () => {
  const settings = withSounds({});

  it('BR3.3: 一覧の id の全部と `none` を受ける（種類を問わず。選び直しはいつでもできる）', () => {
    for (const kind of TEST_CATALOG) {
      for (const value of [...SOUND_IDS, NO_SOUND]) {
        expect(check(settings, { type: 'setSound', kindId: kind.id, value })).toEqual({ allowed: true, reason: 'none' });
      }
    }
  });

  it.each([['知らない id', 'no-such'], ['空の文字列', ''], ['数', 7], ['null', null], ['undefined', undefined], ['オブジェクト', {}], ['__proto__', '__proto__'], ['大文字', 'Tail']])(
    'BR3.3: 一覧にも `none` にもない値（%s）は、unknown_sound で押せない',
    (_label, value) => {
      expect(check(settings, { type: 'setSound', kindId: 'mouse', value })).toEqual({ allowed: false, reason: 'unknown_sound' });
    },
  );

  it('BR3.3: 知らない種類は unknown_kind（種類を先に見る。音も壊れているときも unknown_kind）。文字列でない種類・__proto__ も同じ', () => {
    expect(check(settings, { type: 'setSound', kindId: 'no-such-kind', value: 'tail' })).toEqual({ allowed: false, reason: 'unknown_kind' });
    expect(check(settings, { type: 'setSound', kindId: 'no-such-kind', value: 'ghost' })).toEqual({ allowed: false, reason: 'unknown_kind' });
    expect(check(settings, { type: 'setSound', kindId: '__proto__', value: 'tail' })).toEqual({ allowed: false, reason: 'unknown_kind' });
    expect(check(settings, { type: 'setSound', kindId: 7 as unknown as string, value: 'tail' })).toEqual({ allowed: false, reason: 'unknown_kind' });
  });

  it('BR3.3: 受けたら、その種類の soundId だけが変わる。ほかの項目・ほかの種類は、同じ値（種類の設定は同じ参照）', () => {
    const next = apply(settings, { type: 'setSound', kindId: 'ball', value: 'teaser' });
    expect(setupOf(next, 'ball')).toEqual({ ...setupOf(settings, 'ball'), soundId: 'teaser' });
    for (const s of settings.preySetups.filter((p) => p.kindId !== 'ball')) expect(setupOf(next, s.kindId)).toBe(s);
    expect(next.preyOrder).toBe(settings.preyOrder);
    expect(next.playPreferences).toBe(settings.playPreferences);
    expect(settings.preySetups.find((p) => p.kindId === 'ball')?.soundId).toBe('ball-bounce'); // 元は変わらない
  });

  it('BR3.3: 押せないとき（知らない音・知らない種類）は、apply が受け取った設定をそのまま（同じ参照で）返す', () => {
    const bad: Change[] = [
      { type: 'setSound', kindId: 'mouse', value: 'ghost' },
      { type: 'setSound', kindId: 'ghost', value: 'tail' },
      { type: 'setSound', kindId: 'mouse', value: 12 },
    ];
    for (const change of bad) expect(apply(settings, change)).toBe(settings);
  });

  it('BR3.3: `none` に変えて、また一覧の音に戻せる', () => {
    const none = apply(settings, { type: 'setSound', kindId: 'kedama', value: NO_SOUND });
    expect(setupOf(none, 'kedama').soundId).toBe(NO_SOUND);
    expect(setupOf(apply(none, { type: 'setSound', kindId: 'kedama', value: 'kedama' }), 'kedama').soundId).toBe('kedama');
  });
});

describe('U10 初めの値に戻す・ほかの操作との独立（BR3.4・BR3.5）', () => {
  it('BR3.4: resetKind は、その種類の音を初めの音に戻す。ほかの種類の音と、「✓」は変えない', () => {
    const settings = withSounds({ ball: NO_SOUND, mouse: 'tail', kedama: 'string' });
    const reset = resetKind(settings, 'ball', TEST_CATALOG);
    expect(setupOf(reset, 'ball').soundId).toBe('ball-bounce');
    expect(setupOf(reset, 'mouse').soundId).toBe('tail');
    expect(setupOf(reset, 'kedama').soundId).toBe('string');
    const mouse = resetKind(settings, 'mouse', TEST_CATALOG);
    expect(setupOf(mouse, 'mouse').soundId).toBe('mouse-step');
    expect(setupOf(mouse, 'ball').soundId).toBe(NO_SOUND);
  });

  it('BR3.4: 知らない種類の resetKind は、同じ参照を返す。端末の設定全体の初めの値（defaults）でも、音は初めの音', () => {
    const settings = withSounds({ ball: NO_SOUND });
    expect(resetKind(settings, 'ghost', TEST_CATALOG)).toBe(settings);
    expect(setupOf(defaults(TEST_CATALOG), 'ball').soundId).toBe('ball-bounce');
  });

  it('BR3.5: 間・ばらつき・大きさ・速さの操作と、順番の段の操作と、同じ割合で減らす決めは、音の選びを変えない', () => {
    let settings = withSounds({ ball: NO_SOUND, mouse: 'teaser' });
    const before = Object.fromEntries(settings.preySetups.map((s) => [s.kindId, s.soundId]));
    const changes: Change[] = [
      { type: 'setInterval', kindId: 'mouse', value: 20 },
      { type: 'setSpread', kindId: 'mouse', value: 2 },
      { type: 'setSize', kindId: 'ball', value: 1.5 },
      { type: 'setSpeed', kindId: 'ball', value: 0.5 },
      { type: 'addStep', kindId: 'ball' },
      { type: 'addStep', kindId: 'mouse' },
      { type: 'moveStepUp', position: 1 },
      { type: 'setStepKind', position: 0, kindId: 'tail' },
      { type: 'removeStep', position: 0 },
    ];
    for (const change of changes) settings = apply(settings, change);
    expect(Object.fromEntries(settings.preySetups.map((s) => [s.kindId, s.soundId]))).toEqual(before);
    const scaled = scaleDownTo50({ ...settings, preySetups: settings.preySetups.map((s) => ({ ...s, count: 20 })) });
    expect(Object.fromEntries(scaled.settings.preySetups.map((s) => [s.kindId, s.soundId]))).toEqual(before);
  });
});

describe('U10 遊びを始める時の選びの写し（soundChoicesOf。BR4.1）', () => {
  it('BR4.1: 種類ごとの選び（一覧の id・`none`）を、種類の id から引ける写しにする。順番に入っていない種類の分も入る', () => {
    const choices = soundChoicesOf(withSounds({ ball: NO_SOUND, mouse: 'teaser' }));
    expect(choices.get('ball')).toBe(NO_SOUND);
    expect(choices.get('mouse')).toBe('teaser');
    expect(choices.get('tail')).toBe('tail');
    expect(choices.size).toBe(TEST_CATALOG.length);
  });

  it('BR4.1: 写しは、あとで設定を変えても変わらない（遊びの間は同じ）。呼ぶたびに新しい写しを作る', () => {
    const settings = withSounds({ ball: 'teaser' });
    const choices = soundChoicesOf(settings);
    const next = apply(settings, { type: 'setSound', kindId: 'ball', value: 'tail' });
    expect(choices.get('ball')).toBe('teaser');
    expect(soundChoicesOf(next).get('ball')).toBe('tail');
    expect(soundChoicesOf(settings)).not.toBe(choices);
  });

  it('BR4.1: メモリの中で壊れた選び（一覧にない値・文字列でない値）は、写しに入れない（鳴らす側が、その種類の初めの音を使う）', () => {
    const settings = withSounds({ ball: 'ghost' });
    const broken = { ...settings, preySetups: settings.preySetups.map((s) => (s.kindId === 'mouse' ? { ...s, soundId: 7 as unknown as string } : s)) };
    const choices = soundChoicesOf(broken);
    expect(choices.has('ball')).toBe(false);
    expect(choices.has('mouse')).toBe(false);
    expect(choices.get('tail')).toBe('tail');
  });

  it('BR7.1: isSoundChoice は、一覧の id と none だけが真', () => {
    for (const ok of [...SOUND_IDS, NO_SOUND]) expect(isSoundChoice(ok)).toBe(true);
    for (const bad of ['', 'nope', 7, null, undefined, {}, [], '__proto__']) expect(isSoundChoice(bad)).toBe(false);
  });
});

describe('U10 保存して読み直す・古い保存・0.2 の読み替え（BR3.1・BR3.2・NFR4）', () => {
  it('BR3.1: 保存して、起こし直して読むと、音の選びが残る', async () => {
    const storage = createIosLikeStorage();
    const settings = withSounds({ ball: NO_SOUND, mouse: 'teaser', kedama: 'tail' });
    const saved = await createHarness({ storage }).store.saveSettings(settings);
    expect(saved.ok).toBe(true);
    const read = await createHarness({ storage: storage.restart() }).store.loadSettings();
    expect(read.status).toBe('ok');
    expect(read.settings).toEqual(settings);
  });

  it('BR3.2: 0.3.1 までの保存（音の項目なし）は、知らせなしで初めの音で読める。読んだ設定を保存の形にすると、音の項目が付く（ほかの項目は変わらない）', () => {
    const text = storedText({ prey: { mouse: { count: 3, intervalSec: 12 } } });
    expect(JSON.parse(text).prey.mouse).not.toHaveProperty('soundId');
    const parsed = parseStored(text, TEST_CATALOG);
    expect(parsed.result.notice).toBe(false);
    const rewritten = JSON.stringify(toStored(parsed.result.settings));
    expect(JSON.parse(rewritten).prey.mouse.soundId).toBe('mouse-step');
    expect(JSON.parse(rewritten).prey.mouse.intervalSec).toBe(12);
    expect(parseStored(rewritten, TEST_CATALOG).result.settings).toEqual(parsed.result.settings);
  });

  it('NFR4: v0.2 の保存の読み替え（legacy）でも、初めの音が入る（知らせなし）', () => {
    const conversion = convertLegacy(JSON.stringify({ preyCounts: { string: 2, tail: 2 }, idleSeconds: 60, soundOn: true, background: 'light', boredSeconds: 30, playCapMinutes: 10 }), TEST_CATALOG);
    expect(conversion.result.notice).toBe(false);
    expect(conversion.result.settings.preySetups).toHaveLength(TEST_CATALOG.length);
    for (const s of conversion.result.settings.preySetups) expect(s.soundId).toBe(TEST_CATALOG.find((k) => k.id === s.kindId)?.defaultSoundId);
  });
});
