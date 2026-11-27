/**
 * worklet の変換後の文字を読む道具（U4。`__tests__/prey/workletClosure.test.ts` と同じ考え）。
 * アプリと同じ babel の設定で変換し、UI スレッドへ渡る文字（`__initData.code`）から、
 * worklet の名前・引数・閉じ込みの変数の名前を取り出す。
 */
import { transformSync } from '@babel/core';
import { readFileSync } from 'fs';
import { join } from 'path';

export const APP_DIR = join(__dirname, '../..');

export type Worklet = { name: string; params: string; closure: string[] };

export function transformSource(file: string): string {
  const out = transformSync(readFileSync(file, 'utf8'), {
    filename: file,
    configFile: join(APP_DIR, 'babel.config.js'),
    babelrc: false,
    caller: { name: 'metro', bundler: 'metro', platform: 'ios' } as never,
  });
  return out?.code ?? '';
}

/** `(function 名前(引数){const[a,b]=this.__closure; …` を読む（引数の中の丸かっこの深さを数える）。 */
export function parseWorkletCode(code: string): Worklet | null {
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
  const closure = /^\{const\[([^\]]*)\]=this\.__closure;/.exec(code.slice(i));
  return { name: head[1], params, closure: closure ? closure[1].split(',').filter(Boolean) : [] };
}

export function workletsOfFile(file: string): Worklet[] {
  const found: Worklet[] = [];
  for (const m of transformSource(file).matchAll(/code:"((?:[^"\\]|\\.)*)",location:/g)) {
    const parsed = parseWorkletCode(JSON.parse(`"${m[1]}"`) as string);
    if (parsed) found.push(parsed);
  }
  return found;
}

/** 引数の部分に、閉じ込みの変数の名前が出ているもの（名前の前後が、名前の一部でない所）を返す。 */
export function closureNamesInParams(worklet: Pick<Worklet, 'params' | 'closure'>): string[] {
  return worklet.closure.filter((name) => {
    const escaped = name.replace(/[$]/g, '\\$&');
    return new RegExp(`(^|[^A-Za-z0-9_$.])${escaped}(?![A-Za-z0-9_$])`).test(worklet.params);
  });
}
