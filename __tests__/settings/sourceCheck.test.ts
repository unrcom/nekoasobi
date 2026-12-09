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
    // U1（v0.4.0）：新しい 2 ファイル（order.ts・invitation.ts）も、純粋な部品の一覧に足した（保存・ログ・時計・乱数・通信を import しない）
    const pure = ['constants.ts', 'types.ts', 'snap.ts', 'defaults.ts', 'countMath.ts', 'rules.ts', 'reader.ts', 'legacy.ts', 'startup.ts', 'order.ts', 'invitation.ts'];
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

describe('V4 新しい 2 ファイル（order.ts・invitation.ts）は純粋（NFR6.1・NFR1.1。BR3.2・BR7.3）', () => {
  const NEW_FILES = ['order.ts', 'invitation.ts'];

  it('V4-BR3.2: 新しい 2 ファイルが、調べるファイルの一覧にあり、中身がある（一覧が空でないことの確かめ）', () => {
    for (const file of NEW_FILES) {
      expect(FILES).toContain(file);
      expect(code(file).length).toBeGreaterThan(200);
    }
  });

  it('V4-BR3.2: 新しい 2 ファイルが import するのは、定数・刻み合わせ・型だけ（保存・ログ・包み・書き手の列・通信・画面の部品を import しない）', () => {
    for (const file of NEW_FILES) {
      const specs = imports(file);
      expect(specs.length).toBeGreaterThan(0);
      for (const spec of specs) expect({ file, spec, ok: ['./constants', './snap', './types'].includes(spec) }).toMatchObject({ ok: true });
    }
  });

  it('V4-BR3.2: 新しい 2 ファイルに、時計・乱数・ログ・通信・端末の保存の呼び出しがない（Date・Math.random・console・fetch・AsyncStorage・setTimeout・await・async）', () => {
    for (const file of NEW_FILES) {
      const text = code(file);
      for (const pattern of [/\bDate\b/, /Math\.random/, /\bconsole\b/, /\bfetch\b/, /AsyncStorage/, /setTimeout|setInterval/, /\bawait\b/, /\basync\b/, /\bPromise\b/, /\brequire\(/]) {
        expect({ file, pattern: String(pattern), hit: pattern.test(text) }).toMatchObject({ hit: false });
      }
    }
  });

  it('V4-BR7.3: 新しい 2 ファイルは、保存のキーの文字（nekoui.）を持たない。キーは constants.ts だけ（保存のキーは変えていない）', () => {
    for (const file of NEW_FILES) expect(code(file)).not.toMatch(/nekoui\./);
    const constants = readFileSync(join(DIR, 'constants.ts'), 'utf8');
    expect(constants).toMatch(/SETTINGS_KEY_V2 = 'nekoui\.settings\.v2'/);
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
