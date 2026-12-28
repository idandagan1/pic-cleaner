import { registerWebModule, NativeModule } from 'expo';

class PhotoScannerModule extends NativeModule<{}> {}

export default registerWebModule(PhotoScannerModule, 'PhotoScannerModule');
