export type PermissionStatus = 'authorized' | 'limited' | 'denied' | 'restricted' | 'notDetermined';

export type PhotoAsset = {
  id: string;
  mediaType: 'image' | 'video';
  isScreenshot: boolean;
  isLivePhoto: boolean;
  /** A burst frame that isn't the one iOS picked to represent the burst. */
  isBurstExtra: boolean;
  isFavorite: boolean;
  /** Full size of all resources; what deleting frees from iCloud when iCloud Photos is on. */
  size: number;
  /** Bytes of those resources actually stored on this device. */
  localSize: number;
  /** The video half of a Live Photo; what converting it to a still frees. 0 otherwise. */
  liveVideoSize: number;
  localLiveVideoSize: number;
  /** Milliseconds since epoch. */
  creationTime: number;
  width: number;
  height: number;
  /** Seconds; 0 for photos. */
  duration: number;
};

export type SizeInfo = Pick<PhotoAsset, 'id' | 'size' | 'localSize' | 'liveVideoSize' | 'localLiveVideoSize'>;

export type ApplyResult = {
  /** Live Photos replaced by a still copy (their old ids). */
  converted: string[];
  /** Original Live Photo id → id of its new still copy. */
  created: Record<string, string>;
  /** Live Photos that couldn't be downloaded, left untouched. */
  failed: string[];
};

export type Progress = { done: number; total: number };

export type PhotoScannerEvents = {
  onScanProgress: (progress: Progress) => void;
  onDuplicatesProgress: (progress: Progress) => void;
  /** Assets were added, removed or changed outside the app. */
  onLibraryChange: () => void;
};
