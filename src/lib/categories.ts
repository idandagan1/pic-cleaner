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

const BIGGEST_LIMIT = 300;

const bySizeDesc = (a: PhotoAsset, b: PhotoAsset) => b.size - a.size;
const toCandidate = (asset: PhotoAsset): Candidate => ({ asset });

function duplicateCandidates(
  groups: string[][],
  byId: Map<string, PhotoAsset>,
  isAvailable: (a: PhotoAsset) => boolean,
  pending: Set<string>,
): Candidate[] {
  const result: Candidate[] = [];
  for (const group of groups) {
    const members = group.map((id) => byId.get(id)).filter((a): a is PhotoAsset => !!a && !pending.has(a.id));
    if (members.length < 2) continue;
    const best = members.reduce((a, b) => {
      const pixels = b.width * b.height - a.width * a.height;
      if (pixels !== 0) return pixels > 0 ? b : a;
      if (b.isFavorite !== a.isFavorite) return b.isFavorite ? b : a;
      return b.size > a.size ? b : a;
    });
    for (const member of members) {
      if (member !== best && isAvailable(member)) {
        result.push({ asset: member, compareToId: best.id });
      }
    }
  }
  return result;
}

export function buildCategories(
  assets: PhotoAsset[],
  duplicateGroups: string[][],
  kept: Set<string>,
  pending: Set<string>,
): Category[] {
  const isAvailable = (a: PhotoAsset) => !a.isFavorite && !kept.has(a.id) && !pending.has(a.id);
  const available = assets.filter(isAvailable);
  const byId = new Map(assets.map((a) => [a.id, a]));

  const make = (key: CategoryKey, title: string, description: string, candidates: Candidate[]): Category => ({
    key,
    title,
    description,
    candidates,
    totalSize: candidates.reduce((sum, c) => sum + c.asset.size, 0),
  });

  return [
    make(
      'duplicates',
      'Similar photos',
      'Near-identical shots, compared to the best one',
      duplicateCandidates(duplicateGroups, byId, isAvailable, pending),
    ),
    make(
      'videos',
      'Videos',
      'Largest first',
      available.filter((a) => a.mediaType === 'video').sort(bySizeDesc).map(toCandidate),
    ),
    make(
      'screenshots',
      'Screenshots',
      'Largest first',
      available.filter((a) => a.isScreenshot).sort(bySizeDesc).map(toCandidate),
    ),
    make(
      'bursts',
      'Burst extras',
      'Frames iOS didn’t pick as the best',
      available.filter((a) => a.isBurstExtra).map(toCandidate),
    ),
    make(
      'biggest',
      'Biggest files',
      `Top ${BIGGEST_LIMIT} by size`,
      [...available].sort(bySizeDesc).slice(0, BIGGEST_LIMIT).map(toCandidate),
    ),
  ];
}
