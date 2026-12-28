import type { PhotoAsset } from '../../modules/photo-scanner';

export type CategoryKey = 'duplicates' | 'screenshots' | 'videos' | 'bursts' | 'biggest';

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

  const duplicates: Candidate[] = [];
  for (const group of index.groups) {
    // A photo already marked for deletion can't be the one we tell you to keep.
    const members = group.filter((a) => !pending.has(a.id));
    if (members.length < 2) continue;
    const best = pickBest(members);
    for (const member of members) {
      if (member !== best && isAvailable(member)) duplicates.push({ asset: member, compareToId: best.id });
    }
  }

  const make = (key: CategoryKey, title: string, description: string, candidates: Candidate[]): Category => ({
    key,
    title,
    description,
    candidates,
    totalSize: candidates.reduce((sum, c) => sum + c.asset.size, 0),
  });

  return [
    make('duplicates', 'Similar photos', 'Near-identical shots, compared to the best one', duplicates),
    make('videos', 'Videos', 'Largest first', toCandidates(index.videos)),
    make('screenshots', 'Screenshots', 'Largest first', toCandidates(index.screenshots)),
    make('bursts', 'Burst extras', 'Frames iOS didn’t pick as the best', toCandidates(index.bursts)),
    make('biggest', 'Biggest files', `Top ${BIGGEST_LIMIT} by size`, toCandidates(index.bySize, BIGGEST_LIMIT)),
  ];
}
