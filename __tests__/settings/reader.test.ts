import { MAX_STORED_LENGTH } from '../../src/settings/constants';
import { defaults } from '../../src/settings/defaults';
import { normalizeSettings, parseStored, toStored } from '../../src/settings/reader';
import { padText } from '../../src/settings/paddedStore';
import type { DeviceSettings } from '../../src/settings/types';
import { countsOf, selectedOf, selectedTotal, storedText, TEST_CATALOG } from '../helpers/settingsHarness';

const parse = (text: string) => parseStored(text, TEST_CATALOG);

describe('U3 読み手（LC3。SD9・BR9.1〜BR9.7）', () => {
  it('U3-BR9.7: すべて読める保存は、ok・知らせなし・保存のとおり', () => {
    const text = storedText({ prey: { mouse: { count: 7, intervalSec: 10, spreadSec: 3, sizeScale: 1.5, speedScale: 0.8 } }, play: { soundOn: false, background: 'light' } });
    const { result } = parse(text);
    expect(result.status).toBe('ok');
    expect(result.notice).toBe(false);
    expect(result.repairedParts).toEqual([]);
    expect(result.settings.preySetups[3]).toEqual({ kindId: 'mouse', selected: true, count: 7, intervalSec: 10, spreadSec: 3, sizeScale: 1.5, speedScale: 0.8 });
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
    expect(Object.keys(result.settings.preySetups[0]).sort()).toEqual(['count', 'intervalSec', 'kindId', 'selected', 'sizeScale', 'speedScale', 'spreadSec']);
    expect(Object.keys(result.settings.playPreferences).sort()).toEqual(['absentEndSeconds', 'background', 'boredSeconds', 'playCapMinutes', 'soundOn']);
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
    expect(Object.keys(stored).sort()).toEqual(['play', 'prey']);
    expect(Object.keys(stored.prey as object)).toEqual(TEST_CATALOG.map((k) => k.id));
    const text = JSON.stringify(stored);
    expect(text).not.toMatch(/userId|email|name/);
    expect(Object.keys((stored.prey as Record<string, object>).string).sort()).toEqual(['count', 'intervalSec', 'selected', 'sizeScale', 'speedScale', 'spreadSec']);
  });

  it('U3-T04: 書いて読み直すと、同じ設定（ok）。範囲いっぱいの値でも変わらない', () => {
    const s = settingsWith((x) => ({
      preySetups: x.preySetups.map((p, i) => ({ ...p, selected: i < 2, count: 20, intervalSec: 30, spreadSec: 30, sizeScale: 2, speedScale: 0.5 })),
      playPreferences: { playCapMinutes: 'unlimited', absentEndSeconds: 300, boredSeconds: 120, soundOn: false, background: 'light' },
    }));
    const read = parse(JSON.stringify(toStored(s))).result;
    expect(read.status).toBe('ok');
    expect(read.settings).toEqual(s);
  });
});
