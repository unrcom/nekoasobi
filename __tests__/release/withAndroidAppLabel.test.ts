// eslint-disable-next-line @typescript-eslint/no-require-imports
const withAndroidAppLabel = require('../../plugins/withAndroidAppLabel');

const { applyAppLabel } = withAndroidAppLabel;

const strings = () => ({
  resources: {
    string: [
      { $: { name: 'app_name' }, _: 'nekoasobi' },
      { $: { name: 'other' }, _: '別の項目' },
    ],
  },
});

describe('plugins/withAndroidAppLabel（Android の表示の名前。Q-E の ①）', () => {
  test('app_name が label になる', () => {
    const out = applyAppLabel(strings(), 'ネコあそび');
    expect(out.resources.string.find((s: any) => s.$.name === 'app_name')._).toBe('ネコあそび');
  });

  test('すでにある app_name を置きかえ、ほかの項目は変えない。項目が増えない', () => {
    const out = applyAppLabel(strings(), 'ネコあそび');
    expect(out.resources.string).toHaveLength(2);
    expect(out.resources.string.find((s: any) => s.$.name === 'other')._).toBe('別の項目');
  });

  test('app_name がないときは、足す', () => {
    const out = applyAppLabel({ resources: { string: [] } }, 'ネコあそび');
    expect(out.resources.string).toEqual([{ $: { name: 'app_name' }, _: 'ネコあそび' }]);
    expect(applyAppLabel({ resources: {} }, 'x').resources.string).toHaveLength(1);
  });

  test('2 回当てても同じ（べき等）', () => {
    const once = applyAppLabel(strings(), 'ネコあそび');
    const twice = applyAppLabel(JSON.parse(JSON.stringify(once)), 'ネコあそび');
    expect(twice).toEqual(once);
  });

  test('label がない・空のときは失敗する（部品の呼び出しも、関数も）', () => {
    expect(() => applyAppLabel(strings(), '')).toThrow('label');
    expect(() => applyAppLabel(strings(), undefined)).toThrow('label');
    expect(() => withAndroidAppLabel({}, {})).toThrow('label');
    expect(() => withAndroidAppLabel({}, undefined)).toThrow('label');
  });

  test('label の中の引用符は Android の決まりで逃がし、&・< は触らない（XML の書き出しが逃がす。二重にしない）', () => {
    const out = applyAppLabel(strings(), `A&B <C> "D" 'E'`);
    const value = out.resources.string.find((s: any) => s.$.name === 'app_name')._;
    expect(value).toBe('A&B <C> \\"D\\" \\\'E\\\'');
  });
});
