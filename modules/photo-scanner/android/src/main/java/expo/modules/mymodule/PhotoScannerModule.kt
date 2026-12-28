package expo.modules.mymodule

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class PhotoScannerModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("PhotoScanner")
  }
}
