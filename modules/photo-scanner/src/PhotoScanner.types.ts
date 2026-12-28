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
  /** Assets were added, removed or changed outside the app. */
  onLibraryChange: () => void;
};
