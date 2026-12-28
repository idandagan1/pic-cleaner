import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';

import PhotoScanner, { type PermissionStatus, type PhotoAsset, type Progress } from '../../modules/photo-scanner';
import { buildCategories, type Category } from './categories';
import { load, save } from './storage';

const KEPT_KEY = 'kept';
const PENDING_KEY = 'pending';
const FREED_KEY = 'freedBytes';
const DUPLICATES_KEY = 'duplicateGroups';

type Library = {
  permission: PermissionStatus;
  requestPermission: () => Promise<void>;
  assets: PhotoAsset[] | null;
  scanProgress: Progress | null;
  duplicatesProgress: Progress | null;
  categories: Category[];
  assetById: (id: string) => PhotoAsset | undefined;
  pending: string[];
  freedBytes: number;
  keep: (id: string) => void;
  markForDeletion: (id: string) => void;
  /** Returns a photo to the pool, whether it was kept or marked for deletion. */
  restore: (id: string) => void;
  /** Resolves with bytes freed, or null if the user cancelled. */
  deletePending: () => Promise<number | null>;
  resetKept: () => void;
  keptCount: number;
};

const LibraryContext = createContext<Library | null>(null);

export function LibraryProvider({ children }: { children: ReactNode }) {
  const [permission, setPermission] = useState<PermissionStatus>(() => PhotoScanner.getPermissionStatus());
  const [assets, setAssets] = useState<PhotoAsset[] | null>(null);
  const [scanProgress, setScanProgress] = useState<Progress | null>(null);
  const [duplicatesProgress, setDuplicatesProgress] = useState<Progress | null>(null);
  const [duplicateGroups, setDuplicateGroups] = useState<string[][]>(() => load(DUPLICATES_KEY, []));
  const [kept, setKept] = useState<Set<string>>(() => new Set(load<string[]>(KEPT_KEY, [])));
  const [pending, setPending] = useState<string[]>(() => load(PENDING_KEY, []));
  const [freedBytes, setFreedBytes] = useState<number>(() => load(FREED_KEY, 0));

  useEffect(() => save(KEPT_KEY, [...kept]), [kept]);
  useEffect(() => save(PENDING_KEY, pending), [pending]);
  useEffect(() => save(FREED_KEY, freedBytes), [freedBytes]);

  useEffect(() => {
    const subs = [
      PhotoScanner.addListener('onScanProgress', setScanProgress),
      PhotoScanner.addListener('onDuplicatesProgress', setDuplicatesProgress),
    ];
    return () => subs.forEach((s) => s.remove());
  }, []);

  // Permission can change in Settings while the app is backgrounded.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') setPermission(PhotoScanner.getPermissionStatus());
    });
    return () => sub.remove();
  }, []);

  const hasAccess = permission === 'authorized' || permission === 'limited';

  useEffect(() => {
    if (!hasAccess) return;
    let cancelled = false;
    (async () => {
      const scanned = await PhotoScanner.scanLibrary();
      if (cancelled) return;
      setAssets(scanned);
      setScanProgress(null);
      const existing = new Set(scanned.map((a) => a.id));
      setPending((prev) => prev.filter((id) => existing.has(id)));

      const photoIds = scanned.filter((a) => a.mediaType === 'image').map((a) => a.id);
      const groups = await PhotoScanner.findDuplicates(photoIds);
      if (cancelled) return;
      setDuplicateGroups(groups);
      setDuplicatesProgress(null);
      save(DUPLICATES_KEY, groups);
    })();
    return () => {
      cancelled = true;
    };
  }, [hasAccess]);

  const requestPermission = useCallback(async () => {
    setPermission(await PhotoScanner.requestPermission());
  }, []);

  const pendingSet = useMemo(() => new Set(pending), [pending]);
  const categories = useMemo(
    () => (assets ? buildCategories(assets, duplicateGroups, kept, pendingSet) : []),
    [assets, duplicateGroups, kept, pendingSet],
  );
  const byId = useMemo(() => new Map((assets ?? []).map((a) => [a.id, a])), [assets]);
  const assetById = useCallback((id: string) => byId.get(id), [byId]);

  const keep = useCallback((id: string) => setKept((prev) => new Set(prev).add(id)), []);
  const markForDeletion = useCallback(
    (id: string) => setPending((prev) => (prev.includes(id) ? prev : [...prev, id])),
    [],
  );
  const restore = useCallback((id: string) => {
    setKept((prev) => {
      if (!prev.has(id)) return prev;
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
    setPending((prev) => prev.filter((p) => p !== id));
  }, []);

  const deletePending = useCallback(async () => {
    const ids = pending;
    const deleted = await PhotoScanner.deleteAssets(ids);
    if (!deleted) return null;
    const removed = new Set(ids);
    const bytes = ids.reduce((sum, id) => sum + (byId.get(id)?.size ?? 0), 0);
    setAssets((prev) => prev?.filter((a) => !removed.has(a.id)) ?? null);
    setPending((prev) => prev.filter((id) => !removed.has(id)));
    setFreedBytes((prev) => prev + bytes);
    return bytes;
  }, [pending, byId]);

  const resetKept = useCallback(() => setKept(new Set()), []);

  const value: Library = {
    permission,
    requestPermission,
    assets,
    scanProgress,
    duplicatesProgress,
    categories,
    assetById,
    pending,
    freedBytes,
    keep,
    markForDeletion,
    restore,
    deletePending,
    resetKept,
    keptCount: kept.size,
  };

  return <LibraryContext.Provider value={value}>{children}</LibraryContext.Provider>;
}

export function useLibrary(): Library {
  const library = useContext(LibraryContext);
  if (!library) throw new Error('useLibrary must be used inside LibraryProvider');
  return library;
}
