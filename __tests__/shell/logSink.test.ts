/**
 * UT-16: ログの出し口（SD8。NFR11.1〜NFR11.3）。
 * 文が `[app]` で始まる・同じ組は 1 回だけ・clear で覚えが消える・出し口が投げても結果が変わらない・
 * 値は決まった名前だけ（40 文字で切る・オブジェクトは出さない）・出し口ごと作り直すと覚えが消える。
 * ソースを調べる部分：`console.warn` を呼ぶのは `src/shell/logSink.ts` の 1 か所だけ。調べるファイルの一覧が空でないことも見る。
 */
import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';

import { createLogSink } from '../../src/shell/logSink';

function collector() {
  const lines: string[] = [];
  return { lines, out: (line: string) => void lines.push(line) };
}

describe('UT-16: ログの出し口', () => {
  it('UT-16: 文は [app] と出来事の名前で始まり、付けた値は決まった名前の順に並ぶ', () => {
    const c = collector();
    const sink = createLogSink(c.out);
    sink.report('unknown_value', { place: 'readAccount', field: 'phase', value: 'zzz' });
    sink.report('state_unreadable');
    expect(c.lines).toEqual(['[app] unknown_value place=readAccount field=phase value=zzz', '[app] state_unreadable']);
  });

  it('UT-16: 同じ「出来事・place・kind・field」の組は 1 回だけ。組が違えば別に出す（値の中身は組に入れない）', () => {
    const c = collector();
    const sink = createLogSink(c.out);
    sink.report('unknown_value', { place: 'a', field: 'x', value: '1' });
    sink.report('unknown_value', { place: 'a', field: 'x', value: '2' }); // 値だけが違う → 同じ組
    sink.report('unknown_value', { place: 'a', field: 'y', value: '1' });
    sink.report('unknown_value', { place: 'b', field: 'x', value: '1' });
    expect(c.lines).toHaveLength(3);
  });

  it('UT-16: clear で、その出来事の覚えが消え、次の失敗はまた出る。ほかの出来事の覚えは残る', () => {
    const c = collector();
    const sink = createLogSink(c.out);
    sink.report('save_failed_after_leave', { kind: 'settings' });
    sink.report('save_failed_after_leave', { kind: 'settings' });
    sink.report('state_unreadable');
    sink.clear('save_failed_after_leave');
    sink.report('save_failed_after_leave', { kind: 'settings' });
    sink.report('state_unreadable');
    expect(c.lines.filter((l) => l.includes('save_failed_after_leave'))).toHaveLength(2);
    expect(c.lines.filter((l) => l.includes('state_unreadable'))).toHaveLength(1);
  });

  it('UT-16: 起きたごとに出す出来事（page_open_failed・reset_failed）は、同じ組でも毎回出る', () => {
    const c = collector();
    const sink = createLogSink(c.out);
    sink.report('page_open_failed', { place: 'terms' });
    sink.report('page_open_failed', { place: 'terms' });
    sink.report('reset_failed');
    sink.report('reset_failed');
    expect(c.lines).toHaveLength(4);
  });

  it('UT-16: 出し口が投げても、report は何も投げず、結果を変えない。投げたあとも同じ組は出し口をまた呼ばない（覚えを先に更新）', () => {
    let calls = 0;
    const sink = createLogSink(() => {
      calls += 1;
      throw new Error('sink down');
    });
    expect(() => sink.report('state_unreadable')).not.toThrow();
    expect(() => sink.report('state_unreadable')).not.toThrow();
    expect(calls).toBe(1);
    expect(sink.report('state_unreadable')).toBeUndefined();
    // 毎回出す出来事は、出し口が投げ続けても、呼び手に伝わらない
    expect(() => sink.report('page_open_failed')).not.toThrow();
    expect(() => sink.report('page_open_failed')).not.toThrow();
    expect(calls).toBe(3);
  });

  it('UT-16: 値の文字は 40 文字で切る。型の外から来たオブジェクトは、中身を出さない', () => {
    const c = collector();
    const sink = createLogSink(c.out);
    sink.report('unknown_value', { field: 'phase', value: 'x'.repeat(100) });
    expect(c.lines[0]).toBe(`[app] unknown_value field=phase value=${'x'.repeat(40)}…`);
    const bad = { place: { email: 'someone@example.com' } } as unknown as Parameters<typeof sink.report>[1];
    sink.report('request_dropped', bad);
    expect(c.lines[1]).toBe('[app] request_dropped place=[?]');
    expect(c.lines.join('\n')).not.toContain('example.com');
  });

  it('UT-16: 決めた名前の外の項目は、出さない（アドレス・ID などを渡しても行に入らない）', () => {
    const c = collector();
    const sink = createLogSink(c.out);
    const sneaky = { place: 'p', linkedEmail: 'someone@example.com', userId: 'u-123' } as unknown as Parameters<typeof sink.report>[1];
    sink.report('busy_returned', sneaky);
    expect(c.lines).toEqual(['[app] busy_returned place=p']);
  });

  it('UT-16: 出し口ごと作り直すと、覚えが消える（端末に保存しない）', () => {
    const c = collector();
    createLogSink(c.out).report('state_unreadable');
    createLogSink(c.out).report('state_unreadable');
    expect(c.lines).toHaveLength(2);
  });

  it('UT-16: （型）決めた名前の外の項目・オブジェクトの値・決めていない出来事は、型で断られる', () => {
    const sink = createLogSink(() => undefined);
    // @ts-expect-error linkedEmail は付けられない項目
    sink.report('unknown_value', { linkedEmail: 'someone@example.com' });
    // @ts-expect-error オブジェクトは値にできない
    sink.report('unknown_value', { place: { a: 1 } });
    // @ts-expect-error 決めていない出来事の名前
    sink.report('some_other_event');
    expect(true).toBe(true);
  });
});

describe('U8-UT-05: U8 の出来事（SD6。7 つ）', () => {
  const EVENTS = [
    'save_threw',
    'unknown_save_outcome',
    'look_time_clamped',
    'unknown_look_value',
    'stale_result_ignored',
    'orientation_lock_failed',
    'camera_permission_request_failed',
  ] as const;

  it('U8-UT-05: 7 つとも [app] と名前で始まる文で出る。値は決まった名前の項目だけ（clientId・記録の中身は、型でも入らない）', () => {
    const c = collector();
    const sink = createLogSink(c.out);
    for (const event of EVENTS) sink.report(event, { place: 'play', kind: 'Error' });
    expect(c.lines).toEqual(EVENTS.map((e) => `[app] ${e} place=play kind=Error`));
    // 決めた名前の外の項目（clientId など）を型の外から渡しても、出ない
    const c2 = collector();
    createLogSink(c2.out).report('save_threw', { place: 'play', clientId: 'secret-id', memo: 'secret-memo' } as never);
    expect(c2.lines).toEqual(['[app] save_threw place=play']);
    expect(c2.lines.join()).not.toMatch(/secret/);
  });

  it('U8-UT-05: save_threw は起きるたびに出る。ほかの 6 つは、同じ組なら 1 回だけ（clear で、また出る）', () => {
    const c = collector();
    const sink = createLogSink(c.out);
    sink.report('save_threw', { kind: 'Error' });
    sink.report('save_threw', { kind: 'Error' });
    expect(c.lines).toHaveLength(2);
    for (const event of EVENTS.filter((e) => e !== 'save_threw')) {
      const d = collector();
      const s = createLogSink(d.out);
      s.report(event, { place: 'play' });
      s.report(event, { place: 'play' });
      expect(d.lines).toHaveLength(1);
      s.clear(event);
      s.report(event, { place: 'play' });
      expect(d.lines).toHaveLength(2);
    }
  });

  it('U8-UT-05: 出し口が投げても、7 つとも report は投げない', () => {
    const sink = createLogSink(() => {
      throw new Error('out-threw');
    });
    for (const event of EVENTS) expect(() => sink.report(event, { place: 'play' })).not.toThrow();
  });
});

describe('UT-16: ソースを調べる（src/shell）', () => {
  const DIR = join(__dirname, '..', '..', 'src', 'shell');
  const FILES = readdirSync(DIR).filter((f) => /\.tsx?$/.test(f));
  const code = (file: string) =>
    readFileSync(join(DIR, file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');

  it('UT-16: 調べるファイルの一覧が空でなく、logSink.ts が入っている', () => {
    expect(FILES.length).toBeGreaterThan(0);
    expect(FILES).toContain('logSink.ts');
  });

  it('UT-16: console の呼び出しが、logSink.ts の console.warn の 1 か所だけ（NFR11.1）', () => {
    const calls: string[] = [];
    for (const file of FILES) {
      for (const m of code(file).matchAll(/console\.(\w+)\s*\(/g)) calls.push(`${file}:${m[1]}`);
    }
    expect(calls).toEqual(['logSink.ts:warn']);
  });
});
