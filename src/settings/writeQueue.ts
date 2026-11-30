/**
 * 書き手の列（LC6。SD6・0 章の読み方。BR8.3）。書き込みは、store の中の 1 本の列で、1 つずつ行う。
 * 頼みは 3 種類：
 *   保存   ：まだ書き始めていない、すぐ後ろの保存の頼みだけを置きかえる。置きかえられた呼び手にも、書いた結果を返す
 *   消す   ：置きかえない・割り込まない。列の最後に並び、並んだときに、まだ書き始めていない保存を捨てる（superseded_by_reset）
 *   専用   ：読み替えの書き込み（exclusive）。置きかえない
 * **消す頼みを呼んでから、その結果が返るまでの間に来た保存の頼みは、書かない**（ok = false・superseded_by_reset。0 章の読み方。R-02）。
 * 結果が返ったあとに来た保存は、ふつうに書く。消すのが失敗した・投げたときも、窓は閉じる（finally）。
 * lastSaved は、この store が最後に書けた設定（保存が書けたとき・読み替えが書けたとき・消せたとき）。
 */
import type { LogPort } from './logPort';
import type { DeviceSettings, SaveOutcome } from './types';

export type WriteResult = { ok: true } | { ok: false; error: string };

type Waiter = (outcome: SaveOutcome) => void;
type Job =
  | { kind: 'save'; settings: DeviceSettings; waiters: Waiter[] }
  | { kind: 'reset'; waiter: Waiter }
  | { kind: 'raw'; run: () => Promise<unknown>; resolve: (value: unknown) => void; reject: (error: unknown) => void };

export type WriteQueue = {
  save(settings: DeviceSettings): Promise<SaveOutcome>;
  reset(): Promise<SaveOutcome>;
  /** 読み替えの書き込みなど、置きかえない書き込みを、列の順で 1 つ行う */
  exclusive<T>(run: () => Promise<T>): Promise<T>;
  lastSaved(): DeviceSettings | undefined;
  setLastSaved(settings: DeviceSettings): void;
};

export function createWriteQueue(deps: {
  write(settings: DeviceSettings): Promise<WriteResult>;
  remove(): Promise<WriteResult>;
  /** 消せたときの初めの値 */
  initial(): DeviceSettings;
  log: LogPort;
}): WriteQueue {
  const pending: Job[] = [];
  let running = false;
  let resetWindow = 0;
  let lastSaved: DeviceSettings | undefined;

  const superseded = (): SaveOutcome => ({ ok: false, lastSaved: deps.initial(), error: 'superseded_by_reset' });

  const runJob = async (job: Job): Promise<void> => {
    if (job.kind === 'save') {
      let result: WriteResult;
      try {
        result = await deps.write(job.settings);
      } catch {
        result = { ok: false, error: 'threw' };
      }
      let outcome: SaveOutcome;
      if (result.ok) {
        lastSaved = job.settings;
        deps.log.clearFailing('save_failed');
        outcome = { ok: true, lastSaved: job.settings };
      } else {
        deps.log.emitWhileFailing('save_failed', result.error, { cause: result.error });
        outcome = { ok: false, lastSaved, error: result.error };
      }
      job.waiters.forEach((w) => w(outcome));
      return;
    }
    if (job.kind === 'reset') {
      let result: WriteResult;
      try {
        result = await deps.remove();
      } catch {
        result = { ok: false, error: 'threw' };
      }
      if (result.ok) {
        lastSaved = deps.initial();
        job.waiter({ ok: true, lastSaved });
      } else {
        deps.log.emit('reset_failed', { cause: result.error });
        job.waiter({ ok: false, lastSaved: deps.initial(), error: result.error });
      }
      return;
    }
    try {
      job.resolve(await job.run());
    } catch (e) {
      job.reject(e);
    }
  };

  const pump = async (): Promise<void> => {
    if (running) return;
    running = true;
    try {
      while (pending.length > 0) {
        const job = pending.shift() as Job;
        await runJob(job);
      }
    } finally {
      running = false;
    }
  };

  return {
    save(settings) {
      if (resetWindow > 0) return Promise.resolve(superseded());
      return new Promise<SaveOutcome>((resolve) => {
        const last = pending[pending.length - 1];
        if (last && last.kind === 'save') {
          last.settings = settings; // まだ書き始めていない、すぐ後ろの保存だけを置きかえる（BR8.3）
          last.waiters.push(resolve);
        } else {
          pending.push({ kind: 'save', settings, waiters: [resolve] });
        }
        void pump();
      });
    },

    async reset() {
      resetWindow += 1;
      try {
        // まだ書き始めていない保存は捨てる。書いている保存は、消す頼みの前に終わる
        for (let i = pending.length - 1; i >= 0; i -= 1) {
          const job = pending[i];
          if (job.kind === 'save') {
            pending.splice(i, 1);
            job.waiters.forEach((w) => w(superseded()));
          }
        }
        return await new Promise<SaveOutcome>((resolve) => {
          pending.push({ kind: 'reset', waiter: resolve });
          void pump();
        });
      } finally {
        resetWindow -= 1; // 成功・失敗・投げた、のどれでも窓を閉じる
      }
    },

    exclusive<T>(run: () => Promise<T>): Promise<T> {
      return new Promise<T>((resolve, reject) => {
        pending.push({ kind: 'raw', run, resolve: resolve as (v: unknown) => void, reject });
        void pump();
      });
    },

    lastSaved: () => lastSaved,
    setLastSaved(settings) {
      lastSaved = settings;
    },
  };
}
