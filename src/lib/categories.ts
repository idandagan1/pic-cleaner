import type { PhotoAsset } from '../../modules/photo-scanner';

export type CategoryKey = 'duplicates' | 'live' | 'screenshots' | 'videos' | 'bursts' | 'biggest';

export type Candidate = {
  asset: PhotoAsset;
  /** For duplicates: the photo we suggest keeping instead. */
  compareToId?: string;
};

export type Category = {
  key: CategoryKey;
  title: string;
  description: string;
  candidates: Candidate[];
  totalSize: number;
};

/** Sorted per-category lists; rebuilt only when the library itself changes. */
export type CategoryIndex = {
  groups: PhotoAsset[][];
  videos: PhotoAsset[];
  screenshots: PhotoAsset[];
  bursts: PhotoAsset[];
  /** Live Photos, biggest video first. */
  live: PhotoAsset[];
  bySize: PhotoAsset[];
};

const BIGGEST_LIMIT = 300;

const bySizeDesc = (a: PhotoAsset, b: PhotoAsset) => b.size - a.size;

export function indexCategories(assets: PhotoAsset[], duplicateGroups: string[][]): CategoryIndex {
  const byId = new Map(assets.map((a) => [a.id, a]));
  const bySize = [...assets].sort(bySizeDesc);
  return {
    groups: duplicateGroups
      .map((group) => group.map((id) => byId.get(id)).filter((a): a is PhotoAsset => !!a))
      .filter((group) => group.length > 1),
    videos: bySize.filter((a) => a.mediaType === 'video'),
    screenshots: bySize.filter((a) => a.isScreenshot),
    bursts: assets.filter((a) => a.isBurstExtra),
    live: assets.filter((a) => a.liveVideoSize > 0).sort((a, b) => b.liveVideoSize - a.liveVideoSize),
    bySize,
  };
}

function pickBest(members: PhotoAsset[]): PhotoAsset {
  return members.reduce((a, b) => {
    const pixels = b.width * b.height - a.width * a.height;
    if (pixels !== 0) return pixels > 0 ? b : a;
    if (b.isFavorite !== a.isFavorite) return b.isFavorite ? b : a;
    return b.size > a.size ? b : a;
  });
}

export function buildCategories(index: CategoryIndex, kept: Set<string>, pending: Set<string>): Category[] {
  const isAvailable = (a: PhotoAsset) => !a.isFavorite && !kept.has(a.id) && !pending.has(a.id);
  const toCandidates = (list: PhotoAsset[], limit = Infinity) => {
    const result: Candidate[] = [];
    for (const asset of list) {
      if (result.length >= limit) break;
      if (isAvailable(asset)) result.push({ asset });
    }
    return result;
  };

  // Groups that free the most space come first; within a group, biggest first.
  const duplicateGroups: Candidate[][] = [];
  for (const group of index.groups) {
    // A photo already marked for deletion can't be the one we tell you to keep.
    const members = group.filter((a) => !pending.has(a.id));
    if (members.length < 2) continue;
    const best = pickBest(members);
    const extras = members
      .filter((member) => member !== best && isAvailable(member))
      .sort(bySizeDesc)
      .map((asset) => ({ asset, compareToId: best.id }));
    if (extras.length) duplicateGroups.push(extras);
  }
  const groupSize = (group: Candidate[]) => group.reduce((sum, c) => sum + c.asset.size, 0);
  const duplicates = duplicateGroups.sort((a, b) => groupSize(b) - groupSize(a)).flat();

  const make = (
    key: CategoryKey,
    title: string,
    description: string,
    candidates: Candidate[],
    sizeOf = (a: PhotoAsset) => a.size,
  ): Category => ({
    key,
    title,
    description,
    candidates,
    totalSize: candidates.reduce((sum, c) => sum + sizeOf(c.asset), 0),
  });

  return [
    make('duplicates', 'Similar photos', 'Biggest savings first', duplicates),
    make(
      'live',
      'Live Photos',
      'Keep the photo, drop the video',
      toCandidates(index.live),
      (a) => a.liveVideoSize,
    ),
    make('videos', 'Videos', 'Largest first', toCandidates(index.videos)),
    make('screenshots', 'Screenshots', 'Largest first', toCandidates(index.screenshots)),
    make('bursts', 'Burst extras', 'Frames iOS didn’t pick as the best', toCandidates(index.bursts)),
    make('biggest', 'Biggest files', `Top ${BIGGEST_LIMIT} by size`, toCandidates(index.bySize, BIGGEST_LIMIT)),
  ];
}
