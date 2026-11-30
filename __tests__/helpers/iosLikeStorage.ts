/**
 * 「iOS の写し」の偽物の保存（U3 の GF。LC10。`infrastructure-design/cicd-pipeline.md` の 2 章 M1〜M8・4 章 GF）。
 * 本物の AsyncStorage 2.2.0 の iOS の動き（`node_modules/@react-native-async-storage/async-storage/ios/RNCAsyncStorage.mm`）を、
 * 読んだソースのとおりに写したもの。版が変わったら、行を読み直すまで使わない（G0 で版を確かめる）。
 *
 * 動き（行番号は 2.2.0）：
 *  M1  値が 1,024 文字以下なら表（manifest）の中に入れる。超えるなら別のファイルに書き、表にはそのキーを「ファイルにある」(null) と入れる（21・625〜641・499〜503）
 *  M2  縮むとき：ファイルにあった値を 1,024 文字以下に書きかえると、古いファイルを先に消し、表はメモリの中だけを書きかえる。
 *      表をディスクに書くのは、頼みの組を全部処理したあと（750 の _writeManifest）。間で止まる・表を書けないと、ディスクの表は「ファイルにある」のまま、ファイルはもうない（625〜633・750）
 *  M3  ファイルに書くとき、書けたかを見る前に、メモリの覚え（NSCache）に新しい値を入れる。書けなかったときも、同じ起動の読みは新しい値を返しうる（635〜636）
 *  M4  読むとき：表のキーが null のとき、覚えにあればそれを返す。なければファイルを読む。ファイルを読めない・UTF-8 でないとき（まちがい）も、
 *      ファイルが本当にないとき（まちがいなし）も、メモリの表から、そのキーを取り除く。次の読みは、まちがいなしの null になる（594〜605・RCTReadFile 82〜108）
 *  M5  新しいキーの最初の書き込み・短い値の書き込み・キーの取り除きは、表全体をディスクに書く。ほかのキーの読みの失敗で表から抜けたキーは、抜けたままディスクに残る（750・853）
 *  M6  起こし直すと、覚えは空で、ディスクの表とファイルから始まる（231）
 */
import type { KeyValueStorage } from '../../src/settings/keyValueStorage';

export const INLINE_LIMIT = 1024;

export type StorageCall = { op: 'getItem' | 'setItem' | 'removeItem'; key: string; length?: number };

type Disk = { manifest: Map<string, string | null>; files: Map<string, string> };

export type IosLikeStorage = KeyValueStorage & {
  /** コード（テスト対象）からの呼び出しの順の記録 */
  calls: StorageCall[];
  /** 偽物の中の、表をディスクに書いた回数 */
  manifestWrites: () => number;
  /** 失敗の作り方 */
  faults: {
    /** 表のディスク書き込みを失敗させる（M2） */
    manifestWrite: boolean;
    /** ファイルの書き込みを失敗させる（覚えには入る。M3） */
    fileWrite: boolean;
    /** このキーの読みを、表に触れずに失敗させる */
    rejectGet: Set<string>;
    /** このキーの書き込みを、何も変えずに失敗させる */
    rejectSet: Set<string>;
    /** このキーの取り除きを、何も変えずに失敗させる */
    rejectRemove: Set<string>;
    /** 呼ぶとすぐ投げる（約束を作る前に投げる） */
    throwSync: boolean;
    /** ファイルを読めない（まちがい。M4） */
    unreadableFiles: Set<string>;
  };
  /** ファイルを黙って消す（ディスクの表には残る） */
  loseFile(key: string): void;
  /** 止めておいて、手で終わらせる。呼ぶと、これ以降の呼び出しが、返された関数を呼ぶまで待つ */
  hold(): () => void;
  /** 起こし直す（M6）：ディスクの表とファイルから、覚えが空の新しい偽物を作る */
  restart(): IosLikeStorage;
  /** ディスクの中身 */
  disk: {
    manifest(): Record<string, string | null>;
    file(key: string): string | undefined;
  };
  /** メモリの表にそのキーがあるか */
  memoryManifestHas(key: string): boolean;
};

export function createIosLikeStorage(snapshot?: Disk): IosLikeStorage {
  const disk: Disk = snapshot
    ? { manifest: new Map(snapshot.manifest), files: new Map(snapshot.files) }
    : { manifest: new Map(), files: new Map() };
  const memManifest = new Map(disk.manifest); // メモリの表
  const cache = new Map<string, string>(); // 覚え（NSCache）。起こし直すと空（M6）
  const calls: StorageCall[] = [];
  let manifestWriteCount = 0;
  let gate: Promise<void> = Promise.resolve();

  const faults: IosLikeStorage['faults'] = {
    manifestWrite: false,
    fileWrite: false,
    rejectGet: new Set(),
    rejectSet: new Set(),
    rejectRemove: new Set(),
    throwSync: false,
    unreadableFiles: new Set(),
  };

  const writeManifest = () => {
    if (faults.manifestWrite) throw new Error('manifest write failed');
    disk.manifest = new Map(memManifest);
    manifestWriteCount += 1;
  };

  const storage: IosLikeStorage = {
    calls,
    faults,
    manifestWrites: () => manifestWriteCount,

    getItem(key) {
      calls.push({ op: 'getItem', key });
      if (faults.throwSync) throw new Error('sync throw');
      const waitFor = gate;
      return (async () => {
        await waitFor;
        if (faults.rejectGet.has(key)) throw new Error('get failed');
        const entry = memManifest.get(key);
        if (entry === undefined) return null;
        if (typeof entry === 'string') return entry; // 表の中の値（M1）
        if (cache.has(key)) return cache.get(key) as string;
        const file = disk.files.get(key);
        if (file === undefined) {
          memManifest.delete(key); // M4：ファイルが本当にない（まちがいなし）。表から取り除く
          return null;
        }
        if (faults.unreadableFiles.has(key)) {
          memManifest.delete(key); // M4：ファイルを読めない（まちがい）。表から取り除く
          throw new Error('file read failed');
        }
        cache.set(key, file);
        return file;
      })();
    },

    setItem(key, value) {
      calls.push({ op: 'setItem', key, length: value.length });
      if (faults.throwSync) throw new Error('sync throw');
      const waitFor = gate;
      return (async () => {
        await waitFor;
        if (faults.rejectSet.has(key)) throw new Error('set failed');
        const previous = memManifest.get(key);
        const wasInFile = previous === null;
        const existed = previous !== undefined;
        if (value.length <= INLINE_LIMIT) {
          if (wasInFile) {
            disk.files.delete(key); // M2：古いファイルを先に消す
            cache.delete(key);
          }
          memManifest.set(key, value);
          writeManifest(); // M5：短い値の書き込みは、表全体をディスクに書く
          return;
        }
        cache.set(key, value); // M3：書けたかを見る前に、覚えに入れる
        if (faults.fileWrite) throw new Error('file write failed');
        disk.files.set(key, value);
        memManifest.set(key, null);
        if (!wasInFile) writeManifest(); // 新しいキー・表の中の値からの書きかえは、表を書く（M5）。ファイルへの上書きは、表を書かない
        void existed;
      })();
    },

    removeItem(key) {
      calls.push({ op: 'removeItem', key });
      if (faults.throwSync) throw new Error('sync throw');
      const waitFor = gate;
      return (async () => {
        await waitFor;
        if (faults.rejectRemove.has(key)) throw new Error('remove failed');
        memManifest.delete(key);
        disk.files.delete(key);
        cache.delete(key);
        writeManifest(); // M5
      })();
    },

    loseFile(key) {
      disk.files.delete(key);
      cache.delete(key);
    },

    hold() {
      let release!: () => void;
      gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      return release;
    },

    restart() {
      return createIosLikeStorage(disk);
    },

    disk: {
      manifest: () => Object.fromEntries(disk.manifest),
      file: (key) => disk.files.get(key),
    },

    memoryManifestHas: (key) => memManifest.has(key),
  };
  return storage;
}

/** コード（テスト対象）からの書き込み（setItem）の順を、キーだけで取り出す */
export function setOrder(storage: IosLikeStorage): string[] {
  return storage.calls.filter((c) => c.op === 'setItem').map((c) => c.key);
}

/** 呼び出しの回数（キーと操作ごと） */
export function countCalls(storage: IosLikeStorage, op: StorageCall['op'], key: string): number {
  return storage.calls.filter((c) => c.op === op && c.key === key).length;
}
