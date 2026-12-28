import ExpoModulesCore
import Photos
import UIKit
import Vision

public class PhotoScannerModule: Module {
  private let queue = DispatchQueue(label: "photo-scanner", qos: .userInitiated)

  // Photos taken this close together are compared for visual similarity.
  private let duplicateWindowSeconds: TimeInterval = 120
  private let maxNeighbors = 20

  public func definition() -> ModuleDefinition {
    Name("PhotoScanner")

    Events("onScanProgress", "onDuplicatesProgress")

    Function("getPermissionStatus") { () -> String in
      Self.statusString(PHPhotoLibrary.authorizationStatus(for: .readWrite))
    }

    AsyncFunction("requestPermission") { (promise: Promise) in
      PHPhotoLibrary.requestAuthorization(for: .readWrite) { status in
        promise.resolve(Self.statusString(status))
      }
    }

    AsyncFunction("scanLibrary") { (promise: Promise) in
      self.queue.async {
        promise.resolve(self.scan())
      }
    }

    AsyncFunction("findDuplicates") { (ids: [String], promise: Promise) in
      self.queue.async {
        promise.resolve(self.findDuplicates(ids))
      }
    }

    AsyncFunction("deleteAssets") { (ids: [String], promise: Promise) in
      let assets = PHAsset.fetchAssets(withLocalIdentifiers: ids, options: nil)
      PHPhotoLibrary.shared().performChanges({
        PHAssetChangeRequest.deleteAssets(assets)
      }) { success, error in
        if success {
          promise.resolve(true)
        } else if let error = error as NSError?, error.code != NSUserCancelledError {
          promise.reject("ERR_DELETE", error.localizedDescription)
        } else {
          promise.resolve(false)
        }
      }
    }
  }

  // MARK: - Scan

  private func scan() -> [[String: Any]] {
    let options = PHFetchOptions()
    options.includeAllBurstAssets = true
    options.sortDescriptors = [NSSortDescriptor(key: "creationDate", ascending: false)]
    let result = PHAsset.fetchAssets(with: options)
    let total = result.count

    var items: [[String: Any]] = []
    items.reserveCapacity(total)
    result.enumerateObjects { asset, index, _ in
      if index % 250 == 0 {
        self.sendEvent("onScanProgress", ["done": index, "total": total])
      }
      guard asset.mediaType == .image || asset.mediaType == .video else { return }
      let sizes = Self.fileSizes(asset)
      items.append([
        "id": asset.localIdentifier,
        "mediaType": asset.mediaType == .video ? "video" : "image",
        "isScreenshot": asset.mediaSubtypes.contains(.photoScreenshot),
        "isLivePhoto": asset.mediaSubtypes.contains(.photoLive),
        "isBurstExtra": asset.burstIdentifier != nil && !asset.representsBurst,
        "isFavorite": asset.isFavorite,
        "size": sizes.total,
        "localSize": sizes.local,
        "creationTime": (asset.creationDate?.timeIntervalSince1970 ?? 0) * 1000,
        "width": asset.pixelWidth,
        "height": asset.pixelHeight,
        "duration": asset.duration,
      ])
    }
    sendEvent("onScanProgress", ["done": total, "total": total])
    return items
  }

  // Sums every resource (original, edited version, Live Photo video) so the
  // number matches what deleting the asset actually frees. `local` only counts
  // resources downloaded to the device: with "Optimize iPhone Storage" the
  // originals live in iCloud and the phone keeps just a small preview.
  private static func fileSizes(_ asset: PHAsset) -> (total: Double, local: Double) {
    var total: Double = 0
    var local: Double = 0
    for resource in PHAssetResource.assetResources(for: asset) {
      let size = (resource.value(forKey: "fileSize") as? NSNumber)?.doubleValue ?? 0
      total += size
      if isLocallyAvailable(resource) { local += size }
    }
    return (total, local)
  }

  private static func isLocallyAvailable(_ resource: PHAssetResource) -> Bool {
    guard resource.responds(to: Selector(("isLocallyAvailable"))) || resource.responds(to: Selector(("locallyAvailable")))
    else { return true }
    return (resource.value(forKey: "locallyAvailable") as? Bool) ?? true
  }

  // MARK: - Duplicates

  private func findDuplicates(_ ids: [String]) -> [[String]] {
    var assets: [PHAsset] = []
    PHAsset.fetchAssets(withLocalIdentifiers: ids, options: nil).enumerateObjects { asset, _, _ in
      if asset.mediaType == .image, asset.creationDate != nil { assets.append(asset) }
    }
    assets.sort { $0.creationDate! < $1.creationDate! }

    var pairs: [(Int, Int)] = []
    for i in assets.indices {
      let start = assets[i].creationDate!
      var j = i + 1
      while j < assets.count, j - i <= maxNeighbors,
        assets[j].creationDate!.timeIntervalSince(start) <= duplicateWindowSeconds {
        pairs.append((i, j))
        j += 1
      }
    }

    var prints: [Int: VNFeaturePrintObservation?] = [:]
    func printFor(_ index: Int) -> VNFeaturePrintObservation? {
      if let cached = prints[index] { return cached }
      let observation = autoreleasepool { Self.featurePrint(assets[index]) }
      prints[index] = observation
      return observation
    }

    var parent = Array(assets.indices)
    func root(_ x: Int) -> Int {
      var x = x
      while parent[x] != x {
        parent[x] = parent[parent[x]]
        x = parent[x]
      }
      return x
    }

    let threshold = Self.similarityThreshold
    for (n, (i, j)) in pairs.enumerated() {
      if n % 50 == 0 {
        sendEvent("onDuplicatesProgress", ["done": n, "total": pairs.count])
      }
      if root(i) == root(j) { continue }
      guard let a = printFor(i), let b = printFor(j) else { continue }
      var distance: Float = .greatestFiniteMagnitude
      try? a.computeDistance(&distance, to: b)
      if distance <= threshold {
        parent[root(j)] = root(i)
      }
    }
    sendEvent("onDuplicatesProgress", ["done": pairs.count, "total": pairs.count])

    var groups: [Int: [String]] = [:]
    for i in assets.indices {
      groups[root(i), default: []].append(assets[i].localIdentifier)
    }
    return groups.values.filter { $0.count > 1 }
  }

  // Revision 2 (iOS 17+) returns normalized vectors, so distances live on a
  // much smaller scale than revision 1.
  private static var similarityThreshold: Float {
    if #available(iOS 17.0, *) { return 0.35 }
    return 12
  }

  private static func featurePrint(_ asset: PHAsset) -> VNFeaturePrintObservation? {
    let options = PHImageRequestOptions()
    options.isSynchronous = true
    options.deliveryMode = .highQualityFormat
    options.resizeMode = .fast
    options.isNetworkAccessAllowed = false

    var image: CGImage?
    PHImageManager.default().requestImage(
      for: asset,
      targetSize: CGSize(width: 300, height: 300),
      contentMode: .aspectFit,
      options: options
    ) { result, _ in
      image = result?.cgImage
    }
    guard let image else { return nil }

    let request = VNGenerateImageFeaturePrintRequest()
    if #available(iOS 17.0, *) {
      request.revision = VNGenerateImageFeaturePrintRequestRevision2
    }
    try? VNImageRequestHandler(cgImage: image, options: [:]).perform([request])
    return request.results?.first as? VNFeaturePrintObservation
  }

  private static func statusString(_ status: PHAuthorizationStatus) -> String {
    switch status {
    case .authorized: return "authorized"
    case .limited: return "limited"
    case .denied: return "denied"
    case .restricted: return "restricted"
    default: return "notDetermined"
    }
  }
}
