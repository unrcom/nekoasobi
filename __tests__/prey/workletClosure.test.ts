/**
 * worklet の「引数の初めの値」が、閉じ込みの変数を読まないことの見張り（BR7.3。ビルド 13 の落ちから）。
 *
 * worklets の変換は、UI スレッドで使う変数を、関数の本体の先頭で `const [a, b] = this.__closure;` として取り出す。
 * 引数の初めの値（`labels = NOTE_LABELS`）は、本体が始まる前に評価されるので、UI スレッドでは ReferenceError になる。
 * Jest では、worklet はふつうの関数として動くので、これが見えない。そこで、アプリと同じ babel の設定で変換し、
 * UI スレッドへ渡る文字（`__initData.code`）を読んで、引数の部分に閉じ込みの変数の名前が出ないことを見る。
 * 見る範囲：src/prey の下の全部と、src/ui/PlayField.tsx（一時のコードには頼らない）。
 */
import { transformSync } from '@babel/core';
import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';

const APP_DIR = join(__dirname, '../..');

type Worklet = { file: string; name: string; params: string; closure: string[] };

/** 変換のあとの文字から、UI スレッドへ渡る worklet の文字（`code:"…"`）を全部取り出す。 */
export function workletsOf(file: string, transformed: string): Worklet[] {
  const found: Worklet[] = [];
  for (const m of transformed.matchAll(/code:"((?:[^"\\]|\\.)*)",location:/g)) {
    const code = JSON.parse(`"${m[1]}"`) as string;
    const parsed = parseWorkletCode(code);
    if (parsed) found.push({ file, ...parsed });
  }
  return found;
}

/** `(function 名前(引数){const[a,b]=this.__closure; …` を読む（引数の中の丸かっこの深さを数える）。 */
export function parseWorkletCode(code: string): Omit<Worklet, 'file'> | null {
  const head = /^\(function ([A-Za-z0-9_$]*)\(/.exec(code);
  if (!head) return null;
  let depth = 1;
  let i = head[0].length;
  const start = i;
  for (; i < code.length && depth > 0; i += 1) {
    if (code[i] === '(') depth += 1;
    else if (code[i] === ')') depth -= 1;
  }
  const params = code.slice(start, i - 1);
  const rest = code.slice(i);
  const closure = /^\{const\[([^\]]*)\]=this\.__closure;/.exec(rest);
  return { name: head[1], params, closure: closure ? closure[1].split(',').filter(Boolean) : [] };
}

/** 引数の部分に、閉じ込みの変数の名前が出ているもの（名前の前後が、名前の一部でない所）を返す。 */
export function closureNamesInParams(worklet: Pick<Worklet, 'params' | 'closure'>): string[] {
  return worklet.closure.filter((name) => {
    const escaped = name.replace(/[$]/g, '\\$&');
    return new RegExp(`(^|[^A-Za-z0-9_$.])${escaped}(?![A-Za-z0-9_$])`).test(worklet.params);
  });
}

function listSources(): string[] {
  const dir = join(APP_DIR, 'src/prey');
  const files = readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile() && /\.tsx?$/.test(e.name))
    .map((e) => join(e.parentPath ?? (e as unknown as { path: string }).path, e.name));
  return [...files, join(APP_DIR, 'src/ui/PlayField.tsx')];
}

function transform(file: string): string {
  const out = transformSync(readFileSync(file, 'utf8'), {
    filename: file,
    configFile: join(APP_DIR, 'babel.config.js'),
    babelrc: false,
    // アプリ（Metro）が使う変換と同じにする。babel-preset-expo が読む項目（bundler・platform）は、型にないので、型を通す
    caller: { name: 'metro', bundler: 'metro', platform: 'ios' } as never,
  });
  return out?.code ?? '';
}

describe('BR7.3: worklet の引数の初めの値は、閉じ込みの変数を読まない', () => {
  const worklets = listSources().flatMap((file) => workletsOf(file, transform(file)));

  it('BR7.3: reads every worklet of src/prey and PlayField.tsx (the count is not small)', () => {
    expect(worklets.length).toBeGreaterThan(150);
    expect(worklets.some((w) => w.name.startsWith('drainNotes'))).toBe(true);
    expect(worklets.some((w) => w.name.startsWith('stepWorld'))).toBe(true);
    expect(worklets.some((w) => w.file.endsWith('PlayField.tsx'))).toBe(true);
  });

  it('BR7.3: no worklet uses a variable it takes from the closure in its parameter list (default values)', () => {
    const bad = worklets
      .map((w) => ({ where: `${w.file.replace(APP_DIR, '')} ${w.name}(${w.params})`, names: closureNamesInParams(w) }))
      .filter((w) => w.names.length > 0)
      .map((w) => `${w.where} ← ${w.names.join(',')}`);
    expect(bad).toEqual([]);
  });

  it('BR7.3: the checking function finds a default value that reads a closure variable, and does not find a plain parameter', () => {
    const bad = parseWorkletCode('(function drainNotes_x(world,labels=NOTE_LABELS){const[NOTE_LABELS,warnedOf]=this.__closure;return 1;})')!;
    expect(bad.params).toBe('world,labels=NOTE_LABELS');
    expect(closureNamesInParams(bad)).toEqual(['NOTE_LABELS']);
    const nested = parseWorkletCode('(function f(a,b=g(MOTION.size,(1+2)),c=Math.random){const[MOTION,g]=this.__closure;})')!;
    expect(closureNamesInParams(nested).sort()).toEqual(['MOTION', 'g']);
    const fine = parseWorkletCode('(function ok(world,labels){const[NOTE_LABELS,warnedOf]=this.__closure;const names=labels??NOTE_LABELS;})')!;
    expect(closureNamesInParams(fine)).toEqual([]);
    // 名前の一部（NOTE_LABELS_2）や、ほかの物のプロパティ（x.NOTE_LABELS）は、数えない
    expect(closureNamesInParams({ params: 'a=NOTE_LABELS_2,b=x.NOTE_LABELS', closure: ['NOTE_LABELS'] })).toEqual([]);
    // 閉じ込みがなければ、何も見つけない
    expect(parseWorkletCode('(function none(a=1){return a;})')!.closure).toEqual([]);
  });
});
