/**
 * 画面に出る文の走査（0.3.1 Step 16 の (d)。AC1.8.3・AC3.6.1・AC3.6.2・要件の AC1.4.3）。
 * `src/` と `app/` の全部の `.ts`・`.tsx` の、**文字列・テンプレートの文字・JSX の文**（＝実行すると文字になるもの）を、TypeScript の構文の木から取り出す。
 * コメントは木の節ではないので、取り出さない（コメントに残った言葉で、落ちない）。
 * 「画面の文の表（`src/shell/*Texts.ts`・`operationMessages.ts`・`AccountSection.tsx` の定数）」に入れ忘れた文も、ここで見つかる。
 */
import * as fs from 'fs';
import * as path from 'path';
import * as ts from 'typescript';

export const APP_ROOT = path.resolve(__dirname, '../..');

export type Literal = { text: string; line: number };
export type Hit = { file: string; line: number; text: string };

/** 1 つのソースの、文字になるものを全部返す */
export function literalsOf(source: string, fileName: string): Literal[] {
  const kind = fileName.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const sf = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true, kind);
  const out: Literal[] = [];
  const at = (node: ts.Node) => sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
  const visit = (node: ts.Node): void => {
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
      out.push({ text: node.text, line: at(node) });
    } else if (ts.isTemplateExpression(node)) {
      out.push({ text: node.head.text, line: at(node) });
      for (const span of node.templateSpans) out.push({ text: span.literal.text, line: at(span.literal) });
    } else if (ts.isJsxText(node)) {
      const text = node.getText(sf).trim();
      if (text) out.push({ text, line: at(node) });
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return out;
}

/** `dir` の下の `.ts`・`.tsx`（`node_modules` は見ない） */
export function sourceFiles(dir: string): string[] {
  const found: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) found.push(...sourceFiles(full));
    else if (/\.(ts|tsx)$/.test(entry.name) && !entry.name.endsWith('.d.ts')) found.push(full);
  }
  return found;
}

/** `src/`・`app/` の全部の文字のうち、`pattern` に合うもの */
export function findInAppTexts(pattern: RegExp, roots: readonly string[] = ['src', 'app']): Hit[] {
  const hits: Hit[] = [];
  for (const root of roots) {
    for (const file of sourceFiles(path.join(APP_ROOT, root))) {
      for (const lit of literalsOf(fs.readFileSync(file, 'utf8'), file)) {
        if (pattern.test(lit.text)) hits.push({ file: path.relative(APP_ROOT, file), line: lit.line, text: lit.text });
      }
    }
  }
  return hits;
}

/** 実行時の値（文字・並び・入れ子の表）の中の文字を、全部集める（関数は見ない） */
export function stringsIn(value: unknown, seen = new Set<unknown>()): string[] {
  if (typeof value === 'string') return [value];
  if (typeof value !== 'object' || value === null || seen.has(value)) return [];
  seen.add(value);
  return Object.values(value as Record<string, unknown>).flatMap((v) => stringsIn(v, seen));
}
