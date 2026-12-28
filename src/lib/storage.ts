import { Storage } from 'expo-sqlite/kv-store';

export function load<T>(key: string, fallback: T): T {
  try {
    const raw = Storage.getItemSync(key);
    return raw == null ? fallback : (JSON.parse(raw) as T);
  } catch {
    return fallback;
  }
}

export function save(key: string, value: unknown): void {
  Storage.setItemSync(key, JSON.stringify(value));
}
