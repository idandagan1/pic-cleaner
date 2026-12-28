export type PermissionStatus = 'authorized' | 'limited' | 'denied' | 'restricted' | 'notDetermined';

export type PhotoAsset = {
  id: string;
  mediaType: 'image' | 'video';
  isScreenshot: boolean;
  isLivePhoto: boolean;
  /** A burst frame that isn't the one iOS picked to represent the burst. */
  isBurstExtra: boolean;
  isFavorite: boolean;
  /** Bytes freed by deleting this asset. */
  size: number;
  /** Milliseconds since epoch. */
  creationTime: number;
  width: number;
  height: number;
  /** Seconds; 0 for photos. */
  duration: number;
};

export type Progress = { done: number; total: number };

export type PhotoScannerEvents = {
  onScanProgress: (progress: Progress) => void;
  onDuplicatesProgress: (progress: Progress) => void;
};
