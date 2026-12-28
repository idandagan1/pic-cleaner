import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';

import PhotoScanner, {
  type PermissionStatus,
  type PhotoAsset,
  type Progress,
  type SizeInfo,
} from '../../modules/photo-scanner';
import { buildCategories, indexCategories, type Category } from './categories';
import { load, save } from './storage';

const KEPT_KEY = 'kept';
const PENDING_KEY = 'pending';
const PENDING_STILL_KEY = 'pendingStill';
const AWAITING_OFFLOAD_KEY = 'awaitingOffload';
const FREED_KEY = 'freed';
const DUPLICATES_KEY = 'duplicateGroups';

const SAVE_DELAY_MS = 500;
// iCloud sync can fire many change notifications in a row.
const RESCAN_DELAY_MS = 1500;

/** Persists a value after it stops changing, and right away when the app goes to the background. */
function usePersisted<T>(key: string, value: T, serialize: (value: T) => unknown = (v) => v) {
  const latest = useRef({ value, serialize });
  latest.current = { value, serialize };
  const flush = useCallback(() => save(key, latest.current.serialize(latest.current.value)), [key]);

  useEffect(() => {
    const timer = setTimeout(flush, SAVE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [value, flush]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state !== 'active') flush();
    });
    return () => sub.remove();
  }, [flush]);
}

export type Savings = { device: number; cloud: number };

export type ApplyOutcome = { savings: Savings; deleted: number; converted: number; failed: number };

/** Deleting frees the whole asset; converting a Live Photo to a still frees only its video. */
function savingsOf(
  sizes: (id: string) => SizeInfo | undefined,
  deleteIds: string[],
  stillIds: string[],
  usesICloud: boolean,
): Savings {
  const sum = { device: 0, cloud: 0 };
  for (const id of deleteIds) {
    const s = sizes(id);
    if (!s) continue;
    sum.device += s.localSize;
    if (usesICloud) sum.cloud += s.size;
  }
  for (const id of stillIds) {
    const s = sizes(id);
    if (!s) continue;
    // The new still is written to the phone at full size. If the original was
    // only a preview here (its full copy in iCloud), the phone gains nothing
    // until iOS offloads the new still too.
    sum.device += Math.max(0, s.localSize - (s.size - s.liveVideoSize));
    if (usesICloud) sum.cloud += s.liveVideoSize;
  }
  return sum;
}

type Library = {
  permission: PermissionStatus;
  requestPermission: () => Promise<void>;
  assets: PhotoAsset[] | null;
  scanProgress: Progress | null;
  duplicatesProgress: Progress | null;
  categories: Category[];
  assetById: (id: string) => PhotoAsset | undefined;
  pending: string[];
  /** Live Photos to replace with a still-only copy. */
  pendingStill: string[];
  /** New stills held at full size on the phone until iOS moves them to iCloud. */
  awaitingOffload: { count: number; bytes: number };
  freed: Savings;
  /** True when some originals live only in iCloud, so device and iCloud savings differ. */
  usesICloud: boolean;
  savingsFor: (deleteIds: string[], stillIds?: string[]) => Savings;
  /** Re-measures these assets, since cached sizes can be days old. */
  refreshSizes: (ids: string[]) => Promise<void>;
  keep: (id: string) => void;
  markForDeletion: (id: string) => void;
  markForStill: (id: string) => void;
  /** Returns a photo to the pool, whatever was decided for it. */
  restore: (id: string) => void;
  /** Deletes and converts everything pending. Resolves null if the user cancelled. */
  applyPending: () => Promise<ApplyOutcome | null>;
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
  const [pendingStill, setPendingStill] = useState<string[]>(() => load(PENDING_STILL_KEY, []));
  const [offloadIds, setOffloadIds] = useState<string[]>(() => load(AWAITING_OFFLOAD_KEY, []));
  const [freed, setFreed] = useState<Savings>(() => load(FREED_KEY, { device: 0, cloud: 0 }));

  const [scanRequest, setScanRequest] = useState(0);

  usePersisted(KEPT_KEY, kept, (set) => [...set]);
  usePersisted(PENDING_KEY, pending);
  usePersisted(PENDING_STILL_KEY, pendingStill);
  usePersisted(AWAITING_OFFLOAD_KEY, offloadIds);
  usePersisted(FREED_KEY, freed);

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
    PhotoScanner.startObservingChanges();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const sub = PhotoScanner.addListener('onLibraryChange', () => {
      clearTimeout(timer);
      timer = setTimeout(() => setScanRequest((n) => n + 1), RESCAN_DELAY_MS);
    });
    return () => {
      clearTimeout(timer);
      sub.remove();
    };
  }, [hasAccess]);

  // Rescans on first access, when access widens from limited to full, and when the library changes.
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
      setPendingStill((prev) => prev.filter((id) => existing.has(id)));
      // Stop tracking new stills once iOS has offloaded them to iCloud.
      const offloaded = new Set(scanned.filter((a) => a.localSize < a.size / 2).map((a) => a.id));
      setOffloadIds((prev) => prev.filter((id) => !offloaded.has(id)));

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
  }, [hasAccess, permission, scanRequest]);

  const requestPermission = useCallback(async () => {
    setPermission(await PhotoScanner.requestPermission());
  }, []);

  const pendingSet = useMemo(() => new Set([...pending, ...pendingStill]), [pending, pendingStill]);
  const categoryIndex = useMemo(
    () => (assets ? indexCategories(assets, duplicateGroups) : null),
    [assets, duplicateGroups],
  );
  const categories = useMemo(
    () => (categoryIndex ? buildCategories(categoryIndex, kept, pendingSet) : []),
    [categoryIndex, kept, pendingSet],
  );
  const byId = useMemo(() => new Map((assets ?? []).map((a) => [a.id, a])), [assets]);
  const assetById = useCallback((id: string) => byId.get(id), [byId]);
  const awaitingOffload = useMemo(() => {
    const present = offloadIds.map((id) => byId.get(id)).filter((a): a is PhotoAsset => !!a);
    return { count: present.length, bytes: present.reduce((sum, a) => sum + a.localSize, 0) };
  }, [offloadIds, byId]);
  const usesICloud = useMemo(() => !!assets?.some((a) => a.localSize < a.size), [assets]);
  const savingsFor = useCallback(
    (deleteIds: string[], stillIds: string[] = []) =>
      savingsOf((id) => byId.get(id), deleteIds, stillIds, usesICloud),
    [byId, usesICloud],
  );

  const keep = useCallback((id: string) => setKept((prev) => new Set(prev).add(id)), []);
  const markForDeletion = useCallback(
    (id: string) => setPending((prev) => (prev.includes(id) ? prev : [...prev, id])),
    [],
  );
  const markForStill = useCallback(
    (id: string) => setPendingStill((prev) => (prev.includes(id) ? prev : [...prev, id])),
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
    setPendingStill((prev) => prev.filter((p) => p !== id));
  }, []);

  const refreshSizes = useCallback(async (ids: string[]) => {
    if (!ids.length) return;
    const fresh = new Map((await PhotoScanner.refreshSizes(ids)).map((s) => [s.id, s]));
    setAssets((prev) => prev?.map((a) => (fresh.has(a.id) ? { ...a, ...fresh.get(a.id) } : a)) ?? null);
  }, []);

  const applyPending = useCallback(async (): Promise<ApplyOutcome | null> => {
    const deleteIds = pending;
    const stillIds = pendingStill;
    // Measure before applying: afterwards there's nothing left to measure.
    const fresh = new Map((await PhotoScanner.refreshSizes([...deleteIds, ...stillIds])).map((s) => [s.id, s]));
    const result = await PhotoScanner.applyChanges(deleteIds, stillIds);
    if (!result) return null;

    const savings = savingsOf((id) => fresh.get(id), deleteIds, result.converted, usesICloud);
    const removed = new Set([...deleteIds, ...result.converted]);
    setAssets((prev) => prev?.filter((a) => !removed.has(a.id)) ?? null);
    setPending((prev) => prev.filter((id) => !removed.has(id)));
    setPendingStill((prev) => prev.filter((id) => !removed.has(id) && !result.failed.includes(id)));
    // You've already decided to keep the new stills; don't suggest them again.
    setKept((prev) => new Set([...prev, ...Object.values(result.created)]));
    const fromICloud = result.converted.filter((id) => {
      const s = fresh.get(id);
      return s && s.localSize < s.size / 2;
    });
    setOffloadIds((prev) => [...prev, ...fromICloud.map((id) => result.created[id]).filter(Boolean)]);
    setFreed((prev) => ({ device: prev.device + savings.device, cloud: prev.cloud + savings.cloud }));
    return { savings, deleted: deleteIds.length, converted: result.converted.length, failed: result.failed.length };
  }, [pending, pendingStill, usesICloud]);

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
    pendingStill,
    awaitingOffload,
    freed,
    usesICloud,
    savingsFor,
    refreshSizes,
    keep,
    markForDeletion,
    markForStill,
    restore,
    applyPending,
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
