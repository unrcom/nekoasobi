/**
 * ソースを調べるテスト（SD13。T14・T15）と、部品の向きの決め（logical-components.md の 1.1）。
 * 調べるファイルは、`src/settings/` の中の全部（LC1〜LC8 と、そろえる包み・ログの出し口）。**一覧が空でないことも、このテストで確かめる。**
 */
import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';

const DIR = join(__dirname, '..', '..', 'src', 'settings');
const FILES = readdirSync(DIR).filter((f) => f.endsWith('.ts'));

/** コメントを除いた中身（コメントの中の説明の文字では、調べる項目に当たらないように） */
function code(file: string): string {
  const text = readFileSync(join(DIR, file), 'utf8');
  return text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
}

const imports = (file: string): string[] =>
  [...code(file).matchAll(/from\s+'([^']+)'/g)].map((m) => m[1]);

describe('U3 ソースを調べる（SD13。T14）', () => {
  it('U3-T14: 調べるファイルの一覧が空でなく、決めたファイルがそろっている', () => {
    expect(FILES.length).toBeGreaterThan(10);
    for (const name of ['rules.ts', 'countMath.ts', 'reader.ts', 'startup.ts', 'store.ts', 'writeQueue.ts', 'paddedStore.ts', 'logPort.ts', 'keyValueStorage.ts']) {
      expect(FILES).toContain(name);
    }
  });

  it('U3-T14: import に、supabase・netinfo・カメラの部品・expo の端末の部品がない。fetch・XMLHttpRequest がない（NFR8.1）', () => {
    const banned = [/supabase/i, /netinfo/i, /vision-camera/i, /expo-camera/i, /expo-av/i, /expo-audio/i, /react-native$/, /react-native\//];
    for (const file of FILES) {
      for (const spec of imports(file)) {
        for (const pattern of banned) expect({ file, spec, hit: pattern.test(spec) }).toMatchObject({ hit: false });
      }
      expect({ file, fetch: /\bfetch\s*\(/.test(code(file)) }).toMatchObject({ fetch: false });
      expect({ file, xhr: /XMLHttpRequest/.test(code(file)) }).toMatchObject({ xhr: false });
    }
  });

  it("U3-T14: 'worklet'・Platform.OS・Math.random・Date・toLocaleString がない（NFR2.1・NFR7.1・NFR7.4）", () => {
    for (const file of FILES) {
      const text = code(file);
      expect({ file, hit: /'worklet'|"worklet"/.test(text) }).toMatchObject({ hit: false });
      expect({ file, hit: /Platform\.OS|Platform\.select/.test(text) }).toMatchObject({ hit: false });
      expect({ file, hit: /Math\.random/.test(text) }).toMatchObject({ hit: false });
      expect({ file, hit: /\bDate\b/.test(text) }).toMatchObject({ hit: false });
      expect({ file, hit: /toLocale/.test(text) }).toMatchObject({ hit: false });
    }
  });

  it('U3-T14: console.warn の呼び出しが、ログの出し口（logPort.ts）の 1 か所だけ（NFR11.1）。console のほかの呼び出しもない', () => {
    const calls: string[] = [];
    for (const file of FILES) {
      for (const m of code(file).matchAll(/console\.(\w+)\s*\(/g)) calls.push(`${file}:${m[1]}`);
    }
    expect(calls).toEqual(['logPort.ts:warn']);
  });

  it('U3-T14: AsyncStorage を import するのは、本物を型に合わせる 1 か所（keyValueStorage.ts）だけ（TS3）', () => {
    const holders = FILES.filter((f) => imports(f).some((spec) => spec.includes('async-storage')));
    expect(holders).toEqual(['keyValueStorage.ts']);
  });

  it('U3-T14: 純粋な部品（LC1〜LC4）は、保存・書き手の列・ログ・包みを import しない（向きの決め）', () => {
    const pure = ['constants.ts', 'types.ts', 'snap.ts', 'defaults.ts', 'countMath.ts', 'rules.ts', 'reader.ts', 'legacy.ts', 'startup.ts'];
    const impure = ['keyValueStorage', 'safe', 'logPort', 'paddedStore', 'writeQueue', 'store'];
    for (const file of pure) {
      for (const spec of imports(file)) {
        const base = spec.replace(/^\.\//, '');
        expect({ file, spec, impure: impure.includes(base) }).toMatchObject({ impure: false });
      }
    }
  });

  it('U3-T14: `...raw`・Object.assign で、保存の中身を写す所がない（NFR5.10）', () => {
    for (const file of ['reader.ts', 'legacy.ts']) {
      const text = code(file);
      expect({ file, hit: /Object\.assign/.test(text) }).toMatchObject({ hit: false });
      expect({ file, hit: /\.\.\.\s*(raw|parsed)\b/.test(text) }).toMatchObject({ hit: false });
    }
  });

  it('U3-T14: 今の画面・状態の部品・古い設定の部品（src/data・src/ui・src/state・src/prey）を import しない', () => {
    for (const file of FILES) {
      for (const spec of imports(file)) {
        expect({ file, spec, hit: /\.\.\/(data|ui|state|prey|domain)/.test(spec) }).toMatchObject({ hit: false });
      }
    }
  });
});

describe('U3 触れるキー（T15）', () => {
  it('U3-T15: 保存のキーの文字が、決めた 3 つ（v2・v1・印）と、確かめ用の表示のキー（定数だけ）だけ', () => {
    const text = readFileSync(join(DIR, 'constants.ts'), 'utf8');
    const keys = [...text.matchAll(/'(nekoui\.[\w.]+)'/g)].map((m) => m[1]).sort();
    expect(keys).toEqual(['nekoui.debugFlags.v1', 'nekoui.readfail.v1', 'nekoui.settings.v1', 'nekoui.settings.v2']);
    for (const file of FILES.filter((f) => f !== 'constants.ts')) {
      expect({ file, hit: /'nekoui\./.test(code(file)) }).toMatchObject({ hit: false });
    }
  });
});
