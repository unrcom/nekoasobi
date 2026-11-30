/**
 * 端末の保存の口（LC8。TS1・TS3）。`getItem`・`setItem`・`removeItem` だけの型。
 * U3 のほかの所は、この型だけを通る。本物の AsyncStorage を渡すのは、アプリを起こす所（U7）で、`createAsyncStorageAdapter` を使う。
 * AsyncStorage を import するのは、このファイルの 1 か所だけ（TS3）。テストは偽物を渡す（`__tests__/helpers/iosLikeStorage.ts`）。
 */
import AsyncStorage from '@react-native-async-storage/async-storage';

export type KeyValueStorage = {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
};

/** 本物の AsyncStorage を、型に合わせる */
export function createAsyncStorageAdapter(): KeyValueStorage {
  return {
    getItem: (key) => AsyncStorage.getItem(key),
    setItem: (key, value) => AsyncStorage.setItem(key, value),
    removeItem: (key) => AsyncStorage.removeItem(key),
  };
}
