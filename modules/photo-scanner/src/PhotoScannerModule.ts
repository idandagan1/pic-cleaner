import { NativeModule, requireNativeModule } from 'expo';

import type { PermissionStatus, PhotoAsset, PhotoScannerEvents } from './PhotoScanner.types';

declare class PhotoScannerModule extends NativeModule<PhotoScannerEvents> {
  getPermissionStatus(): PermissionStatus;
  requestPermission(): Promise<PermissionStatus>;
  /** Starts emitting onLibraryChange. Call only once access is granted. */
  startObservingChanges(): void;
  scanLibrary(): Promise<PhotoAsset[]>;
  /** Re-measures sizes now, ignoring the cache. */
  refreshSizes(ids: string[]): Promise<Pick<PhotoAsset, 'id' | 'size' | 'localSize'>[]>;
  /** Groups of visually similar photo ids, each with at least two members. */
  findDuplicates(ids: string[]): Promise<string[][]>;
  /** Shows the iOS confirmation; resolves false if the user cancels. */
  deleteAssets(ids: string[]): Promise<boolean>;
}

export default requireNativeModule<PhotoScannerModule>('PhotoScanner');
