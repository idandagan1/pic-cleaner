import AVFoundation
import ExpoModulesCore
import Photos
import UIKit
import Vision

public class PhotoScannerModule: Module {
  // Serial: the caches and the last fetch result are only touched on this queue.
  private let queue = DispatchQueue(label: "photo-scanner", qos: .userInitiated)

  // Photos taken this close together are compared for visual similarity.
  // Retakes almost always happen within the same minute; a wider window mostly
  // adds comparison time.
  private let duplicateWindowSeconds: TimeInterval = 60
  private let maxNeighbors = 20

  // iPhone-vs-iCloud placement changes without touching the modification
  // date, so cached sizes are re-measured after this long.
  private let sizeCacheTTL: TimeInterval = 3 * 24 * 3600

  private lazy var sizeCache: [String: SizeEntry] = DiskCache.load("sizes-v2.json") ?? [:]
  private lazy var distanceCache: [String: Float] = DiskCache.load("distances.json") ?? [:]
  private var lastFetch: PHFetchResult<PHAsset>?
  private var changeObserver: ChangeObserver?

  public func definition() -> ModuleDefinition {
    Name("PhotoScanner")

    Events("onScanProgress", "onDuplicatesProgress", "onLibraryChange")

    Function("getPermissionStatus") { () -> String in
      Self.statusString(PHPhotoLibrary.authorizationStatus(for: .readWrite))
    }

    AsyncFunction("requestPermission") { (promise: Promise) in
      PHPhotoLibrary.requestAuthorization(for: .readWrite) { status in
        promise.resolve(Self.statusString(status))
      }
    }

    // Registering before access is granted would trigger the permission prompt.
    Function("startObservingChanges") { [weak self] in
      guard let self, self.changeObserver == nil else { return }
      let observer = ChangeObserver { [weak self] change in
        self?.queue.async {
          guard let self, let fetch = self.lastFetch, change.changeDetails(for: fetch) != nil else { return }
          self.sendEvent("onLibraryChange", [:])
        }
      }
      PHPhotoLibrary.shared().register(observer)
      self.changeObserver = observer
    }

    OnDestroy {
      if let observer = self.changeObserver {
        PHPhotoLibrary.shared().unregisterChangeObserver(observer)
      }
    }

    AsyncFunction("scanLibrary") { (promise: Promise) in
      self.queue.async {
        promise.resolve(self.scan())
      }
    }

    // Re-measures specific assets, bypassing the cache. Used right before
    // deleting so "freed" numbers reflect where each photo lives now.
    AsyncFunction("refreshSizes") { (ids: [String], promise: Promise) in
      self.queue.async {
        var items: [[String: Any]] = []
        PHAsset.fetchAssets(withLocalIdentifiers: ids, options: nil).enumerateObjects { asset, _, _ in
          let sizes = self.measure(asset)
          items.append(["id": asset.localIdentifier].merging(sizes.fields) { a, _ in a })
        }
        DiskCache.save(self.sizeCache, "sizes-v2.json")
        promise.resolve(items)
      }
    }

    // A file URL AVPlayer can open, downloading from iCloud if needed. Slo-mo
    // and other edited videos come back as compositions and are exported.
    AsyncFunction("getVideoUrl") { (id: String, promise: Promise) in
      guard let asset = PHAsset.fetchAssets(withLocalIdentifiers: [id], options: nil).firstObject else {
        promise.resolve(nil)
        return
      }
      let options = PHVideoRequestOptions()
      options.isNetworkAccessAllowed = true
      options.deliveryMode = .automatic
      PHImageManager.default().requestAVAsset(forVideo: asset, options: options) { avAsset, _, _ in
        if let urlAsset = avAsset as? AVURLAsset {
          promise.resolve(urlAsset.url.absoluteString)
          return
        }
        guard let avAsset,
          let export = AVAssetExportSession(asset: avAsset, presetName: AVAssetExportPresetHighestQuality)
        else {
          promise.resolve(nil)
          return
        }
        let file = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString + ".mov")
        export.outputURL = file
        export.outputFileType = .mov
        export.exportAsynchronously {
          promise.resolve(export.status == .completed ? file.absoluteString : nil)
        }
      }
    }

    AsyncFunction("findDuplicates") { (ids: [String], promise: Promise) in
      self.queue.async {
        promise.resolve(self.findDuplicates(ids))
      }
    }

    // Deletes `deleteIds` and replaces each of `stillIds` (Live Photos) with a
    // still-only copy, all behind a single iOS confirmation. Resolves null if
    // the user cancels.
    AsyncFunction("applyChanges") { (deleteIds: [String], stillIds: [String], promise: Promise) in
      self.queue.async {
        self.applyChanges(deleteIds: deleteIds, stillIds: stillIds, promise: promise)
      }
    }
  }

  // MARK: - Scan

  private func scan() -> [[String: Any]] {
    let options = PHFetchOptions()
    options.includeAllBurstAssets = true
    options.sortDescriptors = [NSSortDescriptor(key: "creationDate", ascending: false)]
    let result = PHAsset.fetchAssets(with: options)
    lastFetch = result
    let total = result.count

    let now = Date().timeIntervalSince1970
    var freshCache: [String: SizeEntry] = [:]
    var items: [[String: Any]] = []
    items.reserveCapacity(total)
    result.enumerateObjects { asset, index, _ in
      if index % 250 == 0 {
        self.sendEvent("onScanProgress", ["done": index, "total": total])
      }
      guard asset.mediaType == .image || asset.mediaType == .video else { return }

      let modified = asset.modificationDate?.timeIntervalSince1970 ?? 0
      let sizes: SizeEntry
      if let cached = self.sizeCache[asset.localIdentifier], cached.modified == modified,
        now - cached.checked < self.sizeCacheTTL {
        sizes = cached
      } else {
        sizes = self.measure(asset)
      }
      freshCache[asset.localIdentifier] = sizes

      items.append([
        "id": asset.localIdentifier,
        "mediaType": asset.mediaType == .video ? "video" : "image",
        "isScreenshot": asset.mediaSubtypes.contains(.photoScreenshot),
        "isLivePhoto": asset.mediaSubtypes.contains(.photoLive),
        "isBurstExtra": asset.burstIdentifier != nil && !asset.representsBurst,
        "isFavorite": asset.isFavorite,
        "size": sizes.total,
        "localSize": sizes.local,
        "liveVideoSize": sizes.liveVideo,
        "localLiveVideoSize": sizes.localLiveVideo,
        "creationTime": (asset.creationDate?.timeIntervalSince1970 ?? 0) * 1000,
        "width": asset.pixelWidth,
        "height": asset.pixelHeight,
        "duration": asset.duration,
      ])
    }
    sizeCache = freshCache
    DiskCache.save(freshCache, "sizes-v2.json")
    sendEvent("onScanProgress", ["done": total, "total": total])
    return items
  }

  // Sums every resource (original, edited version, Live Photo video) so the
  // number matches what deleting the asset actually frees. `local` only counts
  // resources downloaded to the device: with "Optimize iPhone Storage" the
  // originals live in iCloud and the phone keeps just a small preview.
  private func measure(_ asset: PHAsset) -> SizeEntry {
    let entry = autoreleasepool {
      Self.fileSizes(asset, modified: asset.modificationDate?.timeIntervalSince1970 ?? 0)
    }
    sizeCache[asset.localIdentifier] = entry
    return entry
  }

  private static let liveVideoTypes: Set<PHAssetResourceType> = [
    .pairedVideo, .fullSizePairedVideo, .adjustmentBasePairedVideo,
  ]

  private static func fileSizes(_ asset: PHAsset, modified: Double) -> SizeEntry {
    var entry = SizeEntry(modified: modified, checked: Date().timeIntervalSince1970)
    for resource in PHAssetResource.assetResources(for: asset) {
      let size = (resource.value(forKey: "fileSize") as? NSNumber)?.doubleValue ?? 0
      let isLocal = isLocallyAvailable(resource)
      entry.total += size
      if isLocal { entry.local += size }
      if liveVideoTypes.contains(resource.type) {
        entry.liveVideo += size
        if isLocal { entry.localLiveVideo += size }
      }
    }
    return entry
  }

  private static func isLocallyAvailable(_ resource: PHAssetResource) -> Bool {
    guard resource.responds(to: Selector(("isLocallyAvailable"))) || resource.responds(to: Selector(("locallyAvailable")))
    else { return true }
    return (resource.value(forKey: "locallyAvailable") as? Bool) ?? true
  }

  // MARK: - Apply

  private func applyChanges(deleteIds: [String], stillIds: [String], promise: Promise) {
    // Download first: the change block must not wait on the network.
    var stills: [(original: PHAsset, file: URL, filename: String)] = []
    var failed: [String] = []
    PHAsset.fetchAssets(withLocalIdentifiers: stillIds, options: nil).enumerateObjects { asset, _, _ in
      if let export = Self.exportStill(asset) {
        stills.append((asset, export.file, export.filename))
      } else {
        failed.append(asset.localIdentifier)
      }
    }
    let deletions = PHAsset.fetchAssets(withLocalIdentifiers: deleteIds, options: nil)
    var created: [String: String] = [:]

    PHPhotoLibrary.shared().performChanges({
      for still in stills {
        let original = still.original
        let options = PHAssetResourceCreationOptions()
        options.originalFilename = still.filename
        let request = PHAssetCreationRequest.forAsset()
        request.addResource(with: .photo, fileURL: still.file, options: options)
        request.creationDate = original.creationDate
        request.location = original.location
        request.isFavorite = original.isFavorite
        guard let placeholder = request.placeholderForCreatedAsset else { continue }
        created[original.localIdentifier] = placeholder.localIdentifier
        PHAssetCollection.fetchAssetCollectionsContaining(original, with: .album, options: nil)
          .enumerateObjects { album, _, _ in
            guard album.canPerform(.addContent) else { return }
            PHAssetCollectionChangeRequest(for: album)?.addAssets([placeholder] as NSArray)
          }
      }
      var toDelete: [PHAsset] = stills.map(\.original)
      deletions.enumerateObjects { asset, _, _ in toDelete.append(asset) }
      PHAssetChangeRequest.deleteAssets(toDelete as NSArray)
    }) { success, error in
      for still in stills {
        try? FileManager.default.removeItem(at: still.file)
      }
      if success {
        promise.resolve([
          "converted": stills.map(\.original.localIdentifier),
          "created": created,
          "failed": failed,
        ])
      } else if let error = error as NSError?, error.code != NSUserCancelledError {
        promise.reject("ERR_APPLY", error.localizedDescription)
      } else {
        promise.resolve(nil)
      }
    }
  }

  // Writes the photo half of a Live Photo to a temp file, downloading it from
  // iCloud if needed. Edits are kept by taking the rendered version.
  private static func exportStill(_ asset: PHAsset) -> (file: URL, filename: String)? {
    let resources = PHAssetResource.assetResources(for: asset)
    guard let original = resources.first(where: { $0.type == .photo }) else { return nil }
    let source = resources.first(where: { $0.type == .fullSizePhoto }) ?? original
    let ext = (source.originalFilename as NSString).pathExtension
    let file = FileManager.default.temporaryDirectory
      .appendingPathComponent(UUID().uuidString)
      .appendingPathExtension(ext.isEmpty ? "heic" : ext)

    let options = PHAssetResourceRequestOptions()
    options.isNetworkAccessAllowed = true
    let done = DispatchSemaphore(value: 0)
    var succeeded = false
    PHAssetResourceManager.default().writeData(for: source, toFile: file, options: options) { error in
      succeeded = error == nil
      done.signal()
    }
    done.wait()
    guard succeeded else { return nil }
    let name = (original.originalFilename as NSString).deletingPathExtension
    return (file, "\(name).\(file.pathExtension)")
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
    var freshDistances: [String: Float] = [:]
    for (n, (i, j)) in pairs.enumerated() {
      if n % 50 == 0 {
        sendEvent("onDuplicatesProgress", ["done": n, "total": pairs.count])
      }
      let key = Self.pairKey(assets[i], assets[j])
      let distance: Float
      if let cached = distanceCache[key] {
        distance = cached
      } else if let a = printFor(i), let b = printFor(j) {
        var computed: Float = .greatestFiniteMagnitude
        try? a.computeDistance(&computed, to: b)
        distance = computed
      } else {
        // No image available offline; don't cache so it's retried next scan.
        continue
      }
      freshDistances[key] = distance
      if distance <= threshold {
        parent[root(j)] = root(i)
      }
    }
    distanceCache = freshDistances
    DiskCache.save(freshDistances, "distances.json")
    sendEvent("onDuplicatesProgress", ["done": pairs.count, "total": pairs.count])

    var groups: [Int: [String]] = [:]
    for i in assets.indices {
      groups[root(i), default: []].append(assets[i].localIdentifier)
    }
    return groups.values.filter { $0.count > 1 }
  }

  // Includes modification dates so an edited photo gets compared again.
  private static func pairKey(_ a: PHAsset, _ b: PHAsset) -> String {
    let stamp = { (asset: PHAsset) in "\(asset.localIdentifier)@\(asset.modificationDate?.timeIntervalSince1970 ?? 0)" }
    return "\(stamp(a))|\(stamp(b))"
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

private struct SizeEntry: Codable {
  let modified: Double
  /// When the sizes were measured.
  let checked: Double
  var total: Double = 0
  var local: Double = 0
  /// The video half of a Live Photo: what converting it to a still frees.
  var liveVideo: Double = 0
  var localLiveVideo: Double = 0

  var fields: [String: Any] {
    ["size": total, "localSize": local, "liveVideoSize": liveVideo, "localLiveVideoSize": localLiveVideo]
  }
}

private final class ChangeObserver: NSObject, PHPhotoLibraryChangeObserver {
  private let onChange: (PHChange) -> Void

  init(_ onChange: @escaping (PHChange) -> Void) {
    self.onChange = onChange
  }

  func photoLibraryDidChange(_ changeInstance: PHChange) {
    onChange(changeInstance)
  }
}

private enum DiskCache {
  private static var directory: URL? {
    FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask).first?
      .appendingPathComponent("PhotoScanner", isDirectory: true)
  }

  static func load<T: Decodable>(_ name: String) -> T? {
    guard let url = directory?.appendingPathComponent(name), let data = try? Data(contentsOf: url) else { return nil }
    return try? JSONDecoder().decode(T.self, from: data)
  }

  static func save<T: Encodable>(_ value: T, _ name: String) {
    guard let directory, let data = try? JSONEncoder().encode(value) else { return }
    try? FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    try? data.write(to: directory.appendingPathComponent(name), options: .atomic)
  }
}
