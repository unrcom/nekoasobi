import { MAX_STORED_LENGTH } from '../../src/settings/constants';
import { defaults } from '../../src/settings/defaults';
import { normalizeSettings, parseStored, toStored } from '../../src/settings/reader';
import { padText } from '../../src/settings/paddedStore';
import type { DeviceSettings } from '../../src/settings/types';
import { countsOf, longestSettings, selectedOf, selectedTotal, shortestSettings, storedText, TEST_CATALOG } from '../helpers/settingsHarness';

const parse = (text: string) => parseStored(text, TEST_CATALOG);

describe('U3 読み手（LC3。SD9・BR9.1〜BR9.7）', () => {
  it('U3-BR9.7: すべて読める保存は、ok・知らせなし・保存のとおり', () => {
    const text = storedText({ prey: { mouse: { count: 7, intervalSec: 10, spreadSec: 3, sizeScale: 1.5, speedScale: 0.8 } }, play: { soundOn: false, background: 'light' } });
    const { result } = parse(text);
    expect(result.status).toBe('ok');
    expect(result.notice).toBe(false);
    expect(result.repairedParts).toEqual([]);
    // 0.4.0 U10：音の選び（soundId）が足された。storedText は 0.3.1 までの形（音の項目なし）なので、初めの音で、知らせなしに読める（BR3.2）
    expect(result.settings.preySetups[3]).toEqual({ kindId: 'mouse', selected: true, count: 7, intervalSec: 10, spreadSec: 3, sizeScale: 1.5, speedScale: 0.8, soundId: 'mouse-step' });
    expect(result.settings.playPreferences).toMatchObject({ soundOn: false, background: 'light' });
  });

  it('U3-T04: 形が読めない保存（JSON でない・まとまりでない）は、unreadable・知らせあり・全部初めの値。投げない', () => {
    for (const text of ['{ not json', '[]', '"text"', 'null', '123', 'true', '']) {
      const out = parse(text);
      expect(out.result.status).toBe('unreadable');
      expect(out.result.notice).toBe(true);
      expect(out.result.settings).toEqual(defaults(TEST_CATALOG));
      expect(out.badShape).toBe(true);
    }
  });

  it('U3-T09: 16,384 文字を超える保存は、読まず（JSON.parse を呼ばず）に unreadable', () => {
    const spy = jest.spyOn(JSON, 'parse');
    const out = parse(storedText() + ' '.repeat(MAX_STORED_LENGTH));
    expect(out.result.status).toBe('unreadable');
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });

  it('U3-T09: 保存の見出しの外と中の __proto__・constructor は、設定の形も Object の値も変えない', () => {
    const text =
      '{"__proto__":{"polluted":true},"constructor":{"x":1},' +
      '"prey":{"__proto__":{"polluted":true},"constructor":{"count":9},' +
      '"string":{"selected":true,"count":3,"intervalSec":3,"spreadSec":1,"sizeScale":1,"speedScale":1,"__proto__":{"polluted":true},"constructor":5}},' +
      '"play":{"__proto__":{"polluted":true},"soundOn":false}}';
    const { result } = parse(text);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(Object.prototype).not.toHaveProperty('polluted');
    expect(result.settings.preySetups.map((s) => s.kindId)).toEqual(TEST_CATALOG.map((k) => k.id));
    expect(Object.keys(result.settings.preySetups[0]).sort()).toEqual(['count', 'intervalSec', 'kindId', 'selected', 'sizeScale', 'soundId', 'speedScale', 'spreadSec']);
    // U1（v0.4.0）：cameraOn が足されたので見込みに足した（BR8.2）。ほかの項目（保存の見出しの __proto__ など）は入らない
    expect(Object.keys(result.settings.playPreferences).sort()).toEqual(['absentEndSeconds', 'background', 'boredSeconds', 'cameraOn', 'playCapMinutes', 'soundOn']);
    expect(result.settings.preySetups[0].count).toBe(3);
    expect(result.settings.playPreferences.soundOn).toBe(false);
  });

  it('U3-R01-c: そろえた値（末尾に空白）を読むと、そろえない値と同じ設定になる（ok）。そろえていない古い値も同じに読める', () => {
    const text = storedText({ prey: { bird: { count: 4 } } });
    const plain = parse(text).result;
    const padded = parse(padText(text)).result;
    expect(padded.status).toBe('ok');
    expect(padded.settings).toEqual(plain.settings);
    expect(parse(text + ' '.repeat(3000)).result.settings).toEqual(plain.settings); // 末尾の空白が多くても同じ
  });

  it('U3-BR9.3: 例 5（ネズミの数 −3・小鳥の大きさ 3.0・音 "yes"）は、数 1・2 倍・音オンにして、repaired・知らせあり', () => {
    const { result } = parse(storedText({ prey: { mouse: { count: -3 }, bird: { sizeScale: 3 } }, play: { soundOn: 'yes' } }));
    expect(result.status).toBe('repaired');
    expect(result.notice).toBe(true);
    expect(result.settings.preySetups[3].count).toBe(1);
    expect(result.settings.preySetups[4].sizeScale).toBe(2);
    expect(result.settings.playPreferences.soundOn).toBe(true);
    expect([...result.repairedParts].sort()).toEqual(['bird.sizeScale', 'mouse.count', 'play.soundOn']);
  });

  it('U3-BR9.3: ネズミの間が "abc" なら、ネズミの間だけ初めの値にし、ばらつきが新しい間より長ければ下げる', () => {
    const { result } = parse(storedText({ prey: { mouse: { intervalSec: 'abc', spreadSec: 10 } } }));
    expect(result.status).toBe('repaired');
    expect(result.settings.preySetups[3]).toMatchObject({ intervalSec: 6, spreadSec: 6 });
    expect(result.settings.preySetups[0]).toMatchObject({ intervalSec: 3, spreadSec: 1 }); // ほかの種類はそのまま
  });

  it('U3-BR9.3: 保存に、はねるボールとけだまがないとき、その 2 種類だけ初めの値（「✓」・1 匹）。repaired', () => {
    const raw = JSON.parse(storedText({ prey: { string: { count: 5 } } }));
    delete raw.prey.ball;
    delete raw.prey.kedama;
    const { result } = parse(JSON.stringify(raw));
    expect(result.status).toBe('repaired');
    expect(result.settings.preySetups[0].count).toBe(5);
    expect(result.settings.preySetups[5]).toMatchObject({ kindId: 'ball', selected: true, count: 1 });
    expect(result.settings.preySetups[6]).toMatchObject({ kindId: 'kedama', selected: true, count: 1 });
    expect(result.repairedParts).toEqual(['ball', 'kedama']);
  });

  it('U3-BR9.4: 範囲の外・刻みの外は、いちばん近い値に合わせる（大きさ 3 倍は 2 倍・間 61 秒は 30 秒・45 秒は 60 秒・上限 200 分は 120 分）', () => {
    const { result } = parse(
      storedText({
        prey: { string: { sizeScale: 3, speedScale: 0.1, count: 99, intervalSec: 61, spreadSec: 0.3 } },
        play: { absentEndSeconds: 45, boredSeconds: 20, playCapMinutes: 200 },
      }),
    );
    expect(result.settings.preySetups[0]).toMatchObject({ sizeScale: 2, speedScale: 0.5, count: 20, intervalSec: 30, spreadSec: 0.5 });
    expect(result.settings.playPreferences).toMatchObject({ absentEndSeconds: 60, boredSeconds: 30, playCapMinutes: 120 });
    expect(result.notice).toBe(true);
  });

  it('U3-BR9.4: 上限が 0・小数・"unlimited" のときの扱い（0 は 1 分・2.5 は 3 分・"unlimited" はそのまま）', () => {
    expect(parse(storedText({ play: { playCapMinutes: 0 } })).result.settings.playPreferences.playCapMinutes).toBe(1);
    expect(parse(storedText({ play: { playCapMinutes: 2.5 } })).result.settings.playPreferences.playCapMinutes).toBe(3);
    const unlimited = parse(storedText({ play: { playCapMinutes: 'unlimited' } })).result;
    expect(unlimited.settings.playPreferences.playCapMinutes).toBe('unlimited');
    expect(unlimited.status).toBe('ok');
  });

  it('U3-BR9.5: 「✓」が 1 つもない保存は、7 種類すべてを「✓」にする（数・間などはそのまま）', () => {
    const prey: Record<string, Record<string, unknown>> = {};
    for (const k of TEST_CATALOG) prey[k.id] = { selected: false, count: 3 };
    const { result } = parse(storedText({ prey }));
    expect(Object.values(selectedOf(result.settings))).toEqual([true, true, true, true, true, true, true]);
    expect(Object.values(countsOf(result.settings))).toEqual([3, 3, 3, 3, 3, 3, 3]);
    expect(result.status).toBe('repaired');
    expect(result.repairedParts).toContain('selection');
  });

  it('U3-BR9.5: 7 種類とも「✓」・20 匹の保存（合計 140）は、50 匹にする（紐 8・ほか 7）。repaired', () => {
    const prey: Record<string, Record<string, unknown>> = {};
    for (const k of TEST_CATALOG) prey[k.id] = { count: 20 };
    const out = parse(storedText({ prey }));
    expect(Object.values(countsOf(out.result.settings))).toEqual([8, 7, 7, 7, 7, 7, 7]);
    expect(selectedTotal(out.result.settings)).toBe(50);
    expect(out.result.status).toBe('repaired');
    expect(out.overflowTrimmed).toBe(false);
  });

  it('U3-BR9.5: 「✓」なしの獲物は、数が大きくても合計に入れず、減らさない', () => {
    const prey: Record<string, Record<string, unknown>> = {};
    for (const k of TEST_CATALOG) prey[k.id] = { selected: k.id === 'string', count: 20 };
    const { result } = parse(storedText({ prey }));
    expect(result.status).toBe('ok');
    expect(countsOf(result.settings).bird).toBe(20);
    expect(selectedTotal(result.settings)).toBe(20);
  });

  it('U3-BR9.6: 知らない項目・知らない種類・途切れの長さ（lookGraceSeconds）は、捨てる。それだけでは repaired にならない', () => {
    const raw = JSON.parse(storedText({ play: { lookGraceSeconds: 60, extra: 1 } }));
    raw.prey['old-kind'] = { selected: true, count: 9 };
    raw.prey.string.surprise = 1;
    raw.somethingElse = true;
    const { result } = parse(JSON.stringify(raw));
    expect(result.status).toBe('ok');
    expect(result.notice).toBe(false);
    expect(result.settings.preySetups.map((s) => s.kindId)).toEqual(TEST_CATALOG.map((k) => k.id));
    expect(result.settings.playPreferences).not.toHaveProperty('lookGraceSeconds');
  });

  it('U3-BR9.3: 値の型が違う項目（"yes" の音・数でない数・文字の「✓」）は、その値だけ初めの値にする', () => {
    const { result } = parse(storedText({ prey: { tail: { selected: 'yes', count: '3', sizeScale: null } }, play: { background: 7 } }));
    expect(result.settings.preySetups[1]).toMatchObject({ selected: true, count: 1, sizeScale: 1 });
    expect(result.settings.playPreferences.background).toBe('light'); // 型が違う背景（7）は初めの値。0.3.1 で初めの値が「白」になった
    expect([...result.repairedParts].sort()).toEqual(['play.background', 'tail.count', 'tail.selected', 'tail.sizeScale']);
  });

  it('U3-BR9.3: preyやplayのまとまりが、まとまりでない（文字・配列）ときは、全種類・遊びの設定を初めの値にして repaired', () => {
    const { result } = parse('{"prey":"x","play":[1]}');
    expect(result.status).toBe('repaired');
    expect(result.settings).toEqual(defaults(TEST_CATALOG));
  });

  it('U3-BR9.2: 空のまとまり {} は、全部を初めの値にして repaired（保存がないのとは別。知らせあり）', () => {
    const { result } = parse('{}');
    expect(result.status).toBe('repaired');
    expect(result.notice).toBe(true);
    expect(result.settings).toEqual(defaults(TEST_CATALOG));
  });

  it('U3-BR9.4: 小数の数（2.5 匹）は 3 匹に合わせる。刻みの数の整数で合わせるので、小数の誤差が残らない', () => {
    const { result } = parse(storedText({ prey: { string: { count: 2.5, sizeScale: 0.1 + 0.2 + 0.2 } } }));
    expect(result.settings.preySetups[0].count).toBe(3);
    expect(result.settings.preySetups[0].sizeScale).toBe(0.5);
  });
});

describe('U3 書く前に整える（BR8.2。normalizeSettings・toStored）', () => {
  function settingsWith(patch: (s: DeviceSettings) => DeviceSettings): DeviceSettings {
    return patch(defaults(TEST_CATALOG));
  }

  it('U3-T08: 決まりを満たさない設定（NaN・ばらつき > 間・「✓」なし・合計 140）を、読むのと同じ決まりで整える', () => {
    const bad = settingsWith((s) => ({
      ...s,
      preySetups: s.preySetups.map((x, i) => ({
        ...x,
        selected: false,
        count: i === 0 ? Number.NaN : 20,
        intervalSec: i === 1 ? 4 : x.intervalSec,
        spreadSec: i === 1 ? 9 : x.spreadSec,
      })),
    }));
    const out = normalizeSettings(bad, TEST_CATALOG);
    expect(out.settings.preySetups[0].count).toBe(1); // NaN は初めの値
    expect(out.settings.preySetups[1].spreadSec).toBe(4);
    expect(selectedTotal(out.settings)).toBe(50);
    expect(out.repairedParts).toEqual(expect.arrayContaining(['string.count', 'tail.spreadSec', 'selection', 'total']));
  });

  it('U3-T08: 整える所がなければ、repairedParts は空で、同じ値が返る', () => {
    const s = defaults(TEST_CATALOG);
    const out = normalizeSettings(s, TEST_CATALOG);
    expect(out.repairedParts).toEqual([]);
    expect(out.settings).toEqual(s);
  });

  it('U3-T08: 知らない種類が混ざった設定・足りない種類は、PreyCatalog のとおりにそろえる', () => {
    const odd = settingsWith((s) => ({
      ...s,
      preySetups: [...s.preySetups.slice(0, 5), { ...s.preySetups[0], kindId: 'ghost' }],
    }));
    const out = normalizeSettings(odd, TEST_CATALOG);
    expect(out.settings.preySetups.map((x) => x.kindId)).toEqual(TEST_CATALOG.map((k) => k.id));
    expect(out.repairedParts).toEqual(expect.arrayContaining(['ball', 'kedama']));
  });

  it('U3-T15: 保存の形は、種類の id が見出しで、決まった項目の名前だけ（名前・userId・email がない）', () => {
    const stored = toStored(defaults(TEST_CATALOG));
    // U1（v0.4.0）：順番（order）と回数と印（invitation）が足されたので見込みに足した（BR8.2）
    expect(Object.keys(stored).sort()).toEqual(['invitation', 'order', 'play', 'prey']);
    expect(Object.keys(stored.prey as object)).toEqual(TEST_CATALOG.map((k) => k.id));
    const text = JSON.stringify(stored);
    expect(text).not.toMatch(/userId|email|name/);
    expect(Object.keys((stored.prey as Record<string, object>).string).sort()).toEqual(['count', 'intervalSec', 'selected', 'sizeScale', 'soundId', 'speedScale', 'spreadSec']);
  });

  it('U3-T04: 書いて読み直すと、同じ設定（ok）。範囲いっぱいの値でも変わらない', () => {
    const s = settingsWith((x) => ({
      preySetups: x.preySetups.map((p, i) => ({ ...p, selected: i < 2, count: 20, intervalSec: 30, spreadSec: 30, sizeScale: 2, speedScale: 0.5 })),
      // U1（v0.4.0）：新しい 3 つの項目（順番・カメラ・回数と印）を足した（BR8.2）。順番は「✓」の 2 種類と同じ並びにして、読み直しても同じ
      preyOrder: [{ kindId: 'string', count: 5, displaySeconds: 120 }, { kindId: 'tail', count: 1, displaySeconds: 5 }],
      playPreferences: { playCapMinutes: 'unlimited', absentEndSeconds: 300, boredSeconds: 120, soundOn: false, background: 'light', cameraOn: true },
      cameraInvitation: { playCount: 12, legacyCameraUserMark: 'new' },
    }));
    const read = parse(JSON.stringify(toStored(s))).result;
    expect(read.status).toBe('ok');
    expect(read.settings).toEqual(s);
  });
});

const IDS = TEST_CATALOG.map((k) => k.id);
const step = (kindId: string, count = 1, displaySeconds = 30) => ({ kindId, count, displaySeconds });
const ALL_SEVEN_AT_30 = IDS.map((id) => step(id));

describe('V4 順番を読む：項目の有無で読み方を分ける（BR4.2・BR4.4・BR7.5）', () => {
  it('V4-BR4.2: 順番の項目がない保存（0.3.1 までの形）は、「✓」と数から順番を作る。ok・知らせなし・直した所なし', () => {
    const out = parse(storedText({ prey: { string: { count: 2 }, tail: { selected: false }, mouse: { count: 3 }, bird: { selected: false }, ball: { selected: false } } }));
    expect(out.result.status).toBe('ok');
    expect(out.result.notice).toBe(false);
    expect(out.result.repairedParts).toEqual([]);
    expect(out.result.settings.preyOrder).toEqual([step('string', 2), step('teaser'), step('mouse', 3), step('kedama')]);
  });

  it('V4-BR4.2: 順番の項目が並びなら、段を 1 つずつ読む（並びの順のまま・同じ種類が続いてもよい）', () => {
    const order = [step('bird', 2, 45), step('bird', 3, 5), step('string', 1, 120)];
    const out = parse(storedText({ order }));
    expect(out.result.status).toBe('ok');
    expect(out.result.settings.preyOrder).toEqual(order);
  });

  it('V4-BR4.2: 順番の項目はあるが並びでない（文字・数・まとまり・null）なら、初めの順番にして、直したに数える（order）。知らせあり', () => {
    for (const order of ['x', 5, { 0: step('string') }, null]) {
      const out = parse(storedText({ order }));
      expect(out.result.status).toBe('repaired');
      expect(out.result.notice).toBe(true);
      expect(out.result.repairedParts).toEqual(['order']);
      expect(out.result.settings.preyOrder).toEqual(ALL_SEVEN_AT_30);
    }
  });

  it('V4-BR4.4: 空の並び（[]）は、空のまま読む。初めの順番に戻さない。ok・知らせなし', () => {
    const out = parse(storedText({ order: [] }));
    expect(out.result.status).toBe('ok');
    expect(out.result.notice).toBe(false);
    expect(out.result.settings.preyOrder).toEqual([]);
  });

  it('V4-BR4.4: 空の順番は、「✓」が全部ついた保存でも、「✓」と数から作り直さない（空が正）', () => {
    const out = parse(storedText({ order: [], prey: { string: { count: 5 } } }));
    expect(out.result.settings.preyOrder).toEqual([]);
    expect(out.result.settings.preySetups[0]).toMatchObject({ selected: true, count: 5 });
  });

  it('V4-BR4.4: 書いて読み直すと、空の順番は空のまま（初めの順番にならない）', () => {
    const s = { ...defaults(TEST_CATALOG), preyOrder: [] };
    const read = parse(JSON.stringify(toStored(s))).result;
    expect(read.status).toBe('ok');
    expect(read.settings.preyOrder).toEqual([]);
    expect(toStored(s).order).toEqual([]);
  });

  it('V4-BR7.5: 順番がある保存では、「✓」と数は順番に使わない（順番が正）。「✓」・数の値は、そのまま残る', () => {
    const out = parse(storedText({ prey: { string: { selected: false, count: 9 }, tail: { selected: true, count: 4 } }, order: [step('kedama', 2, 20)] }));
    expect(out.result.status).toBe('ok'); // 数 9 は 20 以下・合計も 50 以下なので、直す所はない
    expect(out.result.settings.preyOrder).toEqual([step('kedama', 2, 20)]);
    expect(out.result.settings.preySetups[0]).toMatchObject({ kindId: 'string', selected: false, count: 9 });
  });

  it('V4-BR7.5: 「✓」が 1 つもない保存でも、順番がある保存なら、順番は変わらない（「✓」の直しは今のまま・順番には使わない）', () => {
    const prey: Record<string, Record<string, unknown>> = {};
    for (const id of IDS) prey[id] = { selected: false, count: 3 };
    const out = parse(storedText({ prey, order: [step('ball', 4, 10)] }));
    expect(out.result.repairedParts).toEqual(['selection']);
    expect(out.result.settings.preyOrder).toEqual([step('ball', 4, 10)]);
    expect(Object.values(selectedOf(out.result.settings)).every(Boolean)).toBe(true); // 今の決まり：全部を「✓」
  });

  it('V4-BR7.5: 合計が 50 を超える数の保存でも、順番の匹数は、保存の段のまま（数の合計の上限は、順番に使わない）', () => {
    const prey: Record<string, Record<string, unknown>> = {};
    for (const id of IDS) prey[id] = { count: 20 };
    const out = parse(storedText({ prey, order: IDS.map((id) => step(id, 5, 120)) }));
    expect(selectedTotal(out.result.settings)).toBe(50); // 古い項目は今のまま減らされる
    expect(out.result.settings.preyOrder.map((s) => s.count)).toEqual([5, 5, 5, 5, 5, 5, 5]);
  });
});

describe('V4 段を 1 つずつ読む：読めない段は落とす（BR4.3・BR1.1・BR1.4）', () => {
  it('V4-BR4.3: 知らない種類・まとまりでない段を落とし、読める段を残す。直した所は order で始まり、知らせあり', () => {
    const out = parse(storedText({ order: [step('string', 2), step('ghost'), 'x', step('tail', 3, 60)] }));
    expect(out.result.status).toBe('repaired');
    expect(out.result.notice).toBe(true);
    expect(out.result.settings.preyOrder).toEqual([step('string', 2), step('tail', 3, 60)]);
    expect(out.result.repairedParts).toEqual(['order.1', 'order.2']);
  });

  it('V4-BR4.3: 全部の段が落ちる並び（1 段以上あった）は、壊れた保存として初めの順番にする。直した所に order が入る', () => {
    const out = parse(storedText({ order: [step('ghost'), { kindId: 3 }] }));
    expect(out.result.settings.preyOrder).toEqual(ALL_SEVEN_AT_30);
    expect(out.result.repairedParts).toContain('order');
    expect(out.result.status).toBe('repaired');
  });

  it('V4-BR4.3: kindId が __proto__・constructor・toString の段は、知らない種類として落ちる。保存の見出しの __proto__ も順番にならない', () => {
    const text = storedText({ order: ['__proto__', 'constructor', 'toString', 'mouse'].map((id) => step(id, 2)) });
    const out = parse(text);
    expect(out.result.settings.preyOrder).toEqual([step('mouse', 2)]);
    expect(out.result.repairedParts).toEqual(['order.0', 'order.1', 'order.2']);
    const proto = parse('{"__proto__":{"order":[{"kindId":"bird"}]},"prey":{},"play":{}}').result;
    expect(proto.settings.preyOrder).toEqual(ALL_SEVEN_AT_30); // 「order」は自分のキーでないので、ない保存として読む
    expect(({} as Record<string, unknown>).kindId).toBeUndefined();
  });

  it('V4-BR4.3: 直した所の名前は、部品の名前と番号だけ（kindId の文字を含まない）', () => {
    const out = parse(storedText({ order: [step('SECRET-KIND-XYZ'), step('string', 99, 'SECRET-SEC' as unknown as number)] }));
    expect(out.result.repairedParts.join(',')).not.toMatch(/SECRET/);
    expect(out.result.repairedParts.every((p) => p.startsWith('order'))).toBe(true);
  });

  it('V4-BR1.1: 15 段の並びは、先頭の 14 段を読む。直した所は order.length。知らせあり', () => {
    const fifteen = Array.from({ length: 15 }, (_, i) => step(IDS[i % 7], 1 + (i % 5), 5 + i * 5));
    const out = parse(storedText({ order: fifteen }));
    expect(out.result.settings.preyOrder).toEqual(fifteen.slice(0, 14));
    expect(out.result.repairedParts).toEqual(['order.length']);
    expect(out.result.status).toBe('repaired');
  });

  it('V4-BR1.1: 14 段ちょうど・1 段だけの並びは、そのまま読む（ok）', () => {
    const fourteen = Array.from({ length: 14 }, (_, i) => step(IDS[i % 7]));
    expect(parse(storedText({ order: fourteen })).result.settings.preyOrder).toHaveLength(14);
    expect(parse(storedText({ order: fourteen })).result.status).toBe('ok');
    expect(parse(storedText({ order: [step('bird')] })).result.settings.preyOrder).toEqual([step('bird')]);
  });

  it('V4-BR1.4: 匹数・時間の範囲の外・刻みの外は、合わせる。数でないときは 1 匹・30 秒。直した所：order.<番号>.count・displaySeconds', () => {
    const out = parse(storedText({ order: [step('string', 0, 3), step('tail', 8, 200), step('bird', 2.5, 62.5), { kindId: 'mouse', count: 'x', displaySeconds: null }] }));
    expect(out.result.settings.preyOrder).toEqual([step('string', 1, 5), step('tail', 5, 120), step('bird', 3, 65), step('mouse', 1, 30)]);
    expect(out.result.repairedParts).toEqual([
      'order.0.count', 'order.0.displaySeconds', 'order.1.count', 'order.1.displaySeconds', 'order.2.count', 'order.2.displaySeconds', 'order.3.count', 'order.3.displaySeconds',
    ]);
  });

  it('V4-BR1.2: 同じ種類が隣り合っても、離れても、落とさずに読む（位置で見分ける。保存に位置はない）', () => {
    const order = [step('string', 1, 10), step('string', 2, 20), step('tail'), step('string', 3, 30)];
    const out = parse(storedText({ order }));
    expect(out.result.settings.preyOrder).toEqual(order);
    expect(JSON.stringify(toStored(out.result.settings).order)).not.toMatch(/position/);
  });

  it('V4-BR1.3: 保存に position の項目があっても読まない（段は kindId・count・displaySeconds の 3 つだけ）', () => {
    const out = parse(storedText({ order: [{ ...step('tail', 2, 15), position: 9, extra: true }] }));
    expect(Object.keys(out.result.settings.preyOrder[0]).sort()).toEqual(['count', 'displaySeconds', 'kindId']);
    expect(out.result.status).toBe('ok');
  });
});

describe('V4 新しい項目がない保存・おかしい保存（BR4.5・BR6.1・BR7.1・BR7.4）', () => {
  it('V4-BR4.5: 0.3.1 までの保存（順番・カメラ・回数と印がない）は、ok・知らせなし。カメラ OFF・回数 0・印「まだ決めていない」', () => {
    const out = parse(storedText());
    expect(out.result.status).toBe('ok');
    expect(out.result.notice).toBe(false);
    expect(out.result.repairedParts).toEqual([]);
    expect(out.result.settings.playPreferences.cameraOn).toBe(false);
    expect(out.result.settings.cameraInvitation).toEqual({ playCount: 0, legacyCameraUserMark: 'unmarked' });
  });

  it('V4-BR4.5: 新しい項目がおかしい保存（順番が並びでない・カメラが "yes"・回数が文字・印が知らない値）は、初めの値にして、直したに数える。知らせあり', () => {
    const out = parse(storedText({ order: 'x', play: { cameraOn: 'yes' }, invitation: { playCount: 'many', legacyMark: 'maybe' } }));
    expect(out.result.status).toBe('repaired');
    expect(out.result.notice).toBe(true);
    expect(out.result.repairedParts).toEqual(['play.cameraOn', 'invitation.playCount', 'invitation.legacyMark', 'order']);
    expect(out.result.settings.playPreferences.cameraOn).toBe(false);
    expect(out.result.settings.cameraInvitation).toEqual({ playCount: 0, legacyCameraUserMark: 'unmarked' });
    expect(out.result.settings.preyOrder).toEqual(ALL_SEVEN_AT_30);
  });

  it('V4-BR4.5: 新しい項目が全部あって、おかしくない保存は、ok・知らせなし', () => {
    const out = parse(storedText({ order: [step('bird', 4, 90)], play: { cameraOn: true }, invitation: { playCount: 11, legacyMark: 'new' } }));
    expect(out.result.status).toBe('ok');
    expect(out.result.repairedParts).toEqual([]);
    expect(out.result.settings.cameraInvitation).toEqual({ playCount: 11, legacyCameraUserMark: 'new' });
    expect(out.result.settings.playPreferences.cameraOn).toBe(true);
  });

  it('V4-BR4.5: 0.3.1 の保存の今の 5 つの値の穴埋め（ない値は直したに数える）は、今のまま。カメラだけが、ないときに知らせなし', () => {
    const raw = JSON.parse(storedText());
    delete raw.play.soundOn;
    delete raw.play.cameraOn;
    const out = parse(JSON.stringify(raw));
    expect(out.result.repairedParts).toEqual(['play.soundOn']);
    expect(out.result.settings.playPreferences.soundOn).toBe(true);
  });

  it('V4-BR6.1: カメラは、真偽ならそのまま読む（ON も OFF も）。直した所なし', () => {
    for (const cameraOn of [true, false]) {
      const out = parse(storedText({ play: { cameraOn } }));
      expect(out.result.settings.playPreferences.cameraOn).toBe(cameraOn);
      expect(out.result.status).toBe('ok');
    }
  });

  it('V4-BR6.1: カメラが真偽でない（文字・数・null・まとまり）なら、OFF にして、直したに数える（play.cameraOn）', () => {
    for (const cameraOn of ['true', 1, 0, null, {}, []]) {
      const out = parse(storedText({ play: { cameraOn } }));
      expect(out.result.settings.playPreferences.cameraOn).toBe(false);
      expect(out.result.repairedParts).toEqual(['play.cameraOn']);
      expect(out.result.notice).toBe(true);
    }
  });

  it('V4-BR6.1: 保存の見出しの __proto__ の中の cameraOn は、カメラの値にならない（自分のキーだけを読む）', () => {
    const out = parse('{"prey":{},"play":{"__proto__":{"cameraOn":true}}}');
    expect(out.result.settings.playPreferences.cameraOn).toBe(false);
    expect(({} as Record<string, unknown>).cameraOn).toBeUndefined();
  });

  it('V4-BR6.1: 書くとき、カメラは play の中の cameraOn として書く（置き場と名前は entities.md のとおり）', () => {
    const s = { ...defaults(TEST_CATALOG), playPreferences: { ...defaults(TEST_CATALOG).playPreferences, cameraOn: true } };
    expect((toStored(s).play as Record<string, unknown>).cameraOn).toBe(true);
    expect(parse(JSON.stringify(toStored(s))).result.settings.playPreferences.cameraOn).toBe(true);
  });

  it('V4-BR7.1: 0.3.1 の保存で、「✓」が 1 つもないときは、今の読む決まりで全部を「✓」にしてから、順番を作る（数のまま）', () => {
    const prey: Record<string, Record<string, unknown>> = {};
    IDS.forEach((id, i) => (prey[id] = { selected: false, count: i + 1 }));
    const out = parse(storedText({ prey }));
    expect(out.result.settings.preyOrder).toEqual(IDS.map((id, i) => step(id, Math.min(5, i + 1))));
    expect(out.result.repairedParts).toEqual(['selection']);
  });

  it('V4-BR7.1: 0.3.1 の保存で、数が 6 以上の種類は、順番では 5 匹になる（古い数はそのまま残る）', () => {
    const out = parse(storedText({ prey: { string: { count: 6 }, tail: { count: 20 }, mouse: { count: 5 } } }));
    expect(out.result.settings.preyOrder.slice(0, 4)).toEqual([step('string', 5), step('tail', 5), step('teaser', 1), step('mouse', 5)]);
    expect(out.result.settings.preySetups[1].count).toBe(20);
  });

  it('V4-BR7.1: 0.3.1 の保存で、合計が 50 を超えるときは、今の決まりで減らした数から順番を作る', () => {
    const prey: Record<string, Record<string, unknown>> = {};
    IDS.forEach((id) => (prey[id] = { count: 8 })); // 合計 56 → 50 に減らす（先頭の紐が 8、ほかが 7）。順番は 5 に切りつめる
    const out = parse(storedText({ prey }));
    expect(out.result.repairedParts).toEqual(['total']);
    expect(out.result.settings.preySetups.map((s) => s.count)).toEqual([8, 7, 7, 7, 7, 7, 7]);
    expect(out.result.settings.preyOrder.map((s) => s.count)).toEqual([5, 5, 5, 5, 5, 5, 5]);
  });

  it('V4-BR7.4: 0.3.1 の保存を読んで順番を作っただけなら、ok のまま・知らせなし（引き継ぎは「直した」に数えない）', () => {
    const out = parse(storedText({ prey: { bird: { selected: false } } }));
    expect(out.result.status).toBe('ok');
    expect(out.result.notice).toBe(false);
    expect(out.result.settings.preyOrder).toHaveLength(6);
  });

  it('V4-BR7.4: 0.3.1 の保存の中に直す所があれば、今までどおり知らせが出る（順番は、それでも作られる）。直した所に order は入らない', () => {
    const out = parse(storedText({ prey: { mouse: { count: -3 } } }));
    expect(out.result.status).toBe('repaired');
    expect(out.result.notice).toBe(true);
    expect(out.result.repairedParts).toEqual(['mouse.count']);
    expect(out.result.settings.preyOrder).toHaveLength(7);
  });
});

describe('V4 回数と印・保存の形・初めの値（BR5.1・BR5.2・BR4.6・BR4.7・BR4.9）', () => {
  it('V4-BR5.1: 回数と印を読む（範囲の外の回数は範囲に合わせて、直したに数える）', () => {
    const ok = parse(storedText({ invitation: { playCount: 25, legacyMark: 'legacy' } })).result;
    expect(ok.settings.cameraInvitation).toEqual({ playCount: 25, legacyCameraUserMark: 'legacy' });
    expect(ok.status).toBe('ok');
    const big = parse(storedText({ invitation: { playCount: 1e9, legacyMark: 'new' } })).result;
    expect(big.settings.cameraInvitation.playCount).toBe(99999);
    expect(big.repairedParts).toEqual(['invitation.playCount']);
  });

  it('V4-BR5.2: 印の 3 つの値は、書いて読み直しても同じ。知らない値は「まだ決めていない」', () => {
    for (const mark of ['unmarked', 'legacy', 'new'] as const) {
      const s = { ...defaults(TEST_CATALOG), cameraInvitation: { playCount: 3, legacyCameraUserMark: mark } };
      expect(parse(JSON.stringify(toStored(s))).result.settings.cameraInvitation.legacyCameraUserMark).toBe(mark);
    }
    expect(parse(storedText({ invitation: { playCount: 1, legacyMark: 'LEGACY' } })).result.settings.cameraInvitation.legacyCameraUserMark).toBe('unmarked');
  });

  it('V4-BR4.6: 書く前に整える：15 段の順番は 14 段に、知らない種類の段は落として、直した所の名前（order で始まる）を返す', () => {
    const s: DeviceSettings = { ...defaults(TEST_CATALOG), preyOrder: Array.from({ length: 15 }, (_, i) => step(IDS[i % 7])) };
    const cut = normalizeSettings(s, TEST_CATALOG);
    expect(cut.settings.preyOrder).toHaveLength(14);
    expect(cut.repairedParts).toEqual(['order.length']);
    const ghost = normalizeSettings({ ...s, preyOrder: [step('ghost'), step('tail')] }, TEST_CATALOG);
    expect(ghost.settings.preyOrder).toEqual([step('tail')]);
    expect(ghost.repairedParts).toEqual(['order.0']);
  });

  it('V4-BR4.6: 整える所がない順番（空を含む）は、そのまま返る。直した所なし。空は、書くときも order: [] のまま', () => {
    for (const preyOrder of [[], [step('bird', 5, 120)], ALL_SEVEN_AT_30]) {
      const s: DeviceSettings = { ...defaults(TEST_CATALOG), preyOrder };
      const out = normalizeSettings(s, TEST_CATALOG);
      expect(out.settings).toEqual(s);
      expect(out.repairedParts).toEqual([]);
    }
  });

  it('V4-BR4.6: 範囲の外の匹数・時間・回数・おかしなカメラの値も、書く前に、読むのと同じ決まりで整える', () => {
    const s = {
      ...defaults(TEST_CATALOG),
      preyOrder: [step('bird', 9, 7)],
      playPreferences: { ...defaults(TEST_CATALOG).playPreferences, cameraOn: 'yes' as unknown as boolean },
      cameraInvitation: { playCount: -4, legacyCameraUserMark: 'x' as unknown as 'new' },
    };
    const out = normalizeSettings(s, TEST_CATALOG);
    expect(out.settings.preyOrder).toEqual([step('bird', 5, 5)]);
    expect(out.settings.playPreferences.cameraOn).toBe(false);
    expect(out.settings.cameraInvitation).toEqual({ playCount: 0, legacyCameraUserMark: 'unmarked' });
    expect(out.repairedParts).toEqual(expect.arrayContaining(['order.0.count', 'order.0.displaySeconds', 'play.cameraOn', 'invitation.playCount', 'invitation.legacyMark']));
  });

  it('V4-BR4.7: いちばん大きい設定（14 段・カメラ ON・回数は上限・印）の保存の文字は 16,384 文字に収まり、読み直すと同じ設定（ok）', () => {
    const s = longestSettings();
    const text = JSON.stringify(toStored(s));
    expect(text.length).toBeLessThanOrEqual(MAX_STORED_LENGTH);
    expect(padText(text).length).toBeLessThanOrEqual(MAX_STORED_LENGTH);
    const read = parse(padText(text)).result;
    expect(read.status).toBe('ok');
    expect(read.settings).toEqual(s);
    expect(s.preyOrder).toHaveLength(14);
  });

  it('V4-BR4.7: 順番の 1 段は、約 55 文字（見積もり）。14 段で 1,000 文字を超えない', () => {
    const one = JSON.stringify(toStored({ ...defaults(TEST_CATALOG), preyOrder: [step('kedama', 5, 120)] }).order);
    expect(one.length).toBeLessThan(70);
    const fourteen = JSON.stringify(toStored(longestSettings()).order);
    expect(fourteen.length).toBeLessThan(1000);
  });

  it('V4-BR4.7: 保存の上限を超える文字は、新しい項目があっても、読まずに unreadable（今の決まり）', () => {
    const out = parse(storedText({ order: ALL_SEVEN_AT_30 }) + ' '.repeat(MAX_STORED_LENGTH));
    expect(out.result.status).toBe('unreadable');
    expect(out.badShape).toBe(true);
  });

  it('V4-BR4.9: 読めなかった保存（JSON でない・まとまりでない）は、順番・カメラ・回数・印も、全部、初めの値になる', () => {
    for (const text of ['{ not json', '[]', 'null']) {
      const out = parse(text).result;
      expect(out.status).toBe('unreadable');
      expect(out.settings).toEqual(defaults(TEST_CATALOG));
      expect(out.settings.preyOrder).toEqual(ALL_SEVEN_AT_30);
      expect(out.settings.cameraInvitation).toEqual({ playCount: 0, legacyCameraUserMark: 'unmarked' });
      expect(out.settings.playPreferences.cameraOn).toBe(false);
    }
  });

  it('V4-BR4.9: 順番だけが読めないときは、順番だけが初めの順番（カメラ・回数・印は、保存のまま）', () => {
    const out = parse(storedText({ order: 'broken', play: { cameraOn: true }, invitation: { playCount: 9, legacyMark: 'legacy' } })).result;
    expect(out.settings.preyOrder).toEqual(ALL_SEVEN_AT_30);
    expect(out.settings.playPreferences.cameraOn).toBe(true);
    expect(out.settings.cameraInvitation).toEqual({ playCount: 9, legacyCameraUserMark: 'legacy' });
  });

  it('V4-BR4.9: 空のまとまり {} は、順番も初めの順番になる（「✓」と数の初めの値から作った順番と同じ）', () => {
    expect(parse('{}').result.settings).toEqual(defaults(TEST_CATALOG));
    expect(parse('{}').result.settings.preyOrder).toEqual(defaults(TEST_CATALOG).preyOrder);
  });

  it('V4-BR4.1: 新しい項目を足した保存の形は、prey・order・play・invitation の 4 つだけ。決めた名前（置き場）で書く', () => {
    const stored = toStored(shortestSettings());
    expect(Object.keys(stored).sort()).toEqual(['invitation', 'order', 'play', 'prey']);
    expect(Object.keys(stored.invitation as object).sort()).toEqual(['legacyMark', 'playCount']);
    const longOrder = toStored(longestSettings()).order as Record<string, unknown>[];
    for (const entry of longOrder) expect(Object.keys(entry).sort()).toEqual(['count', 'displaySeconds', 'kindId']);
  });

  it('V4-BR4.1: 新しい保存は、映像・アカウントの項目を持たない（保存の形に、決めた項目しかない）', () => {
    const text = JSON.stringify(toStored(longestSettings()));
    expect(text).not.toMatch(/userId|email|video|image|frame|token/i);
  });
});
