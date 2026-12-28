import { NativeModule, requireNativeModule } from 'expo';

import type { ApplyResult, PermissionStatus, PhotoAsset, PhotoScannerEvents, SizeInfo } from './PhotoScanner.types';

declare class PhotoScannerModule extends NativeModule<PhotoScannerEvents> {
  getPermissionStatus(): PermissionStatus;
  requestPermission(): Promise<PermissionStatus>;
  /** Starts emitting onLibraryChange. Call only once access is granted. */
  startObservingChanges(): void;
  scanLibrary(): Promise<PhotoAsset[]>;
  /** Re-measures sizes now, ignoring the cache. */
  refreshSizes(ids: string[]): Promise<SizeInfo[]>;
  /** A playable file URL for a video, downloading from iCloud if needed. */
  getVideoUrl(id: string): Promise<string | null>;
  /** Groups of visually similar photo ids, each with at least two members. */
  findDuplicates(ids: string[]): Promise<string[][]>;
  /**
   * Deletes `deleteIds` and swaps each Live Photo in `stillIds` for a still-only copy,
   * behind one iOS confirmation. Resolves null if the user cancels.
   */
  applyChanges(deleteIds: string[], stillIds: string[]): Promise<ApplyResult | null>;
}

export default requireNativeModule<PhotoScannerModule>('PhotoScanner');
