import ImageIO
import Observation
import PhotosUI
import QuickLook
import SwiftUI
import UniformTypeIdentifiers

/// What is attached to the prompt being written, and what is still on its
/// way from the photo library.
@MainActor
@Observable
final class AttachmentPicking {
    private(set) var ready: [Attachment] = []
    private(set) var loading = 0
    var problem: String?
    /// A file was clipped on here: the chat hands it to the Mac, for every
    /// window's box.
    var added: ((Attachment) -> Void)?

    func clear() {
        ready = []
    }

    func remove(_ attachment: Attachment) {
        ready.removeAll { $0.id == attachment.id }
    }

    /// The box as the chat has worked it out: the Mac's files, and this
    /// phone's own.
    func take(_ files: [Attachment]) {
        if files != ready { ready = files }
    }

    /// Add a file. Pictures are made fit to send away from the screen.
    func add(_ data: Data, type: UTType?, name: String) async {
        let kind = Attaching.kind(of: type)
        var body = data
        var mediaType = type?.preferredMIMEType ?? "application/octet-stream"
        var named = name
        if kind == .image {
            let fitted = await Task.detached { Attaching.fitted(image: data, type: type) }.value
            guard let fitted else {
                problem = "That picture couldn't be read."
                return
            }
            body = fitted.data
            if fitted.mediaType != mediaType {
                named = (name as NSString).deletingPathExtension + ".jpg"
            }
            mediaType = fitted.mediaType
        }
        guard ready.count < Attaching.maxCount else {
            problem = "A prompt can take \(Attaching.maxCount) attachments."
            return
        }
        guard ready.reduce(0, { $0 + ($1.data?.count ?? 0) }) + body.count <= Attaching.maxBytes else {
            problem = "That's too much to send at once: a prompt can take about 100 MB."
            return
        }
        let attachment = Attachment(
            id: UUID().uuidString.lowercased(), kind: kind, mediaType: mediaType, name: named,
            n: Attaching.nextNumber(kind, among: ready), data: body
        )
        ready.append(attachment)
        added?(attachment)
    }

    func load(_ picked: [PhotosPickerItem]) async {
        loading += picked.count
        for item in picked {
            defer { loading -= 1 }
            let type = item.supportedContentTypes.first
            guard let data = try? await item.loadTransferable(type: Data.self) else {
                problem = "That item couldn't be loaded from your library."
                continue
            }
            let kind = Attaching.kind(of: type)
            let number = Attaching.nextNumber(kind, among: ready)
            let name = "\(kind == .video ? "video" : "photo")-\(number).\(type?.preferredFilenameExtension ?? "jpg")"
            await add(data, type: type, name: name)
        }
    }

    func load(files urls: [URL]) async {
        loading += urls.count
        for url in urls {
            defer { loading -= 1 }
            let opened = url.startAccessingSecurityScopedResource()
            defer { if opened { url.stopAccessingSecurityScopedResource() } }
            guard let data = try? Data(contentsOf: url, options: .mappedIfSafe) else {
                problem = "\(url.lastPathComponent) couldn't be read."
                continue
            }
            await add(data, type: UTType(filenameExtension: url.pathExtension), name: url.lastPathComponent)
        }
    }

    /// What was pasted into the field: each item's picture, or else whatever
    /// file it is.
    func load(providers: [NSItemProvider]) async {
        loading += providers.count
        for provider in providers {
            defer { loading -= 1 }
            let types = provider.registeredContentTypes
            guard let type = types.first(where: { $0.conforms(to: .image) }) ?? types.first,
                  let data = await Self.data(from: provider, as: type)
            else {
                problem = "That couldn't be pasted."
                continue
            }
            let kind = Attaching.kind(of: type)
            let stem = provider.suggestedName ?? "\(kind == .image ? "pasted" : "file")-\(Attaching.nextNumber(kind, among: ready))"
            let ext = type.preferredFilenameExtension ?? "dat"
            let name = (stem as NSString).pathExtension.isEmpty ? "\(stem).\(ext)" : stem
            await add(data, type: type, name: name)
        }
    }

    private static func data(from provider: NSItemProvider, as type: UTType) async -> Data? {
        await withCheckedContinuation { continuation in
            _ = provider.loadDataRepresentation(for: type) { data, _ in continuation.resume(returning: data) }
        }
    }

    #if DEBUG
    /// The UI test's way past the system's pickers, which run outside the app.
    func attachForTest() async {
        guard let path = ProcessInfo.processInfo.environment["RURI_TEST_ATTACH"], ready.isEmpty,
            let data = FileManager.default.contents(atPath: path)
        else { return }
        let url = URL(fileURLWithPath: path)
        await add(data, type: UTType(filenameExtension: url.pathExtension), name: url.lastPathComponent)
    }
    #endif
}

/// The plus beside the field: the library, the camera, or a file.
struct AttachButton: View {
    var picking: AttachmentPicking
    @Environment(\.palette) private var palette

    @State private var choosingPhotos = false
    @State private var photos: [PhotosPickerItem] = []
    @State private var takingPhoto = false
    @State private var choosingFiles = false

    var body: some View {
        Menu {
            Button("Photo Library", systemImage: "photo.on.rectangle") { choosingPhotos = true }
            if UIImagePickerController.isSourceTypeAvailable(.camera) {
                Button("Take Photo", systemImage: "camera") { takingPhoto = true }
            }
            Button("Choose File", systemImage: "folder") { choosingFiles = true }
        } label: {
            Image(systemName: "plus")
                .font(.system(size: 15, weight: .semibold))
                .foregroundStyle(palette.inkSoft)
                .frame(width: 34, height: 34)
                .glass(Circle(), fallback: palette.fill)
                // a thumb's worth of room round a small mark
                .frame(width: 40, height: 44)
                .contentShape(.rect)
        }
        .accessibilityLabel("Attach")
        .accessibilityIdentifier("chat.attach")
        .photosPicker(
            isPresented: $choosingPhotos, selection: $photos, maxSelectionCount: Attaching.maxCount,
            selectionBehavior: .ordered, matching: .any(of: [.images, .videos]), preferredItemEncoding: .current
        )
        .onChange(of: photos) {
            guard !photos.isEmpty else { return }
            let picked = photos
            photos = []
            Task { await picking.load(picked) }
        }
        .fullScreenCover(isPresented: $takingPhoto) {
            CameraPicker { data in
                let number = Attaching.nextNumber(.image, among: picking.ready)
                Task { await picking.add(data, type: .jpeg, name: "photo-\(number).jpg") }
            }
            .ignoresSafeArea()
        }
        .fileImporter(isPresented: $choosingFiles, allowedContentTypes: [.item], allowsMultipleSelection: true) { result in
            if case .success(let urls) = result {
                Task { await picking.load(files: urls) }
            }
        }
        .alert(
            "Couldn't Attach",
            isPresented: Binding(get: { picking.problem != nil }, set: { if !$0 { picking.problem = nil } })
        ) {
            Button("OK", role: .cancel) {}
        } message: {
            Text(picking.problem ?? "")
        }
    }
}

/// The camera, handing back one photo.
private struct CameraPicker: UIViewControllerRepresentable {
    var took: (Data) -> Void
    @Environment(\.dismiss) private var dismiss

    func makeUIViewController(context: Context) -> UIImagePickerController {
        let picker = UIImagePickerController()
        picker.sourceType = .camera
        picker.delegate = context.coordinator
        return picker
    }

    func updateUIViewController(_ controller: UIImagePickerController, context: Context) {}

    func makeCoordinator() -> Coordinator { Coordinator(self) }

    final class Coordinator: NSObject, UIImagePickerControllerDelegate, UINavigationControllerDelegate {
        let parent: CameraPicker

        init(_ parent: CameraPicker) { self.parent = parent }

        func imagePickerController(
            _ picker: UIImagePickerController, didFinishPickingMediaWithInfo info: [UIImagePickerController.InfoKey: Any]
        ) {
            if let image = info[.originalImage] as? UIImage, let data = image.jpegData(compressionQuality: 0.9) {
                parent.took(data)
            }
            parent.dismiss()
        }

        func imagePickerControllerDidCancel(_ picker: UIImagePickerController) { parent.dismiss() }
    }
}

/// What is attached so far, above the field — clipped on here or on any
/// other device — each with a way to take it off, and a look at it when
/// held.
struct AttachmentStrip: View {
    var picking: AttachmentPicking
    var session: ChatSession
    /// One was taken off: it leaves the box on every device.
    var removed: (Attachment) -> Void
    @Environment(\.palette) private var palette

    var body: some View {
        if !picking.ready.isEmpty || picking.loading > 0 {
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 8) {
                    ForEach(picking.ready) { attachment in
                        Pending(attachment: attachment, session: session) {
                            withAnimation(.snappy) { picking.remove(attachment) }
                            removed(attachment)
                        }
                    }
                    if picking.loading > 0 {
                        ProgressView()
                            .frame(width: Pending.side, height: Pending.side)
                            .background(palette.fill, in: .rect(cornerRadius: 12, style: .continuous))
                    }
                }
                // room for the corner of the button that takes one off
                .padding(.top, 6)
                .padding(.trailing, 6)
            }
            .accessibilityIdentifier("chat.attachments")
        }
    }
}

/// One file in the strip. A tap on its corner takes it off; held, it shows
/// itself large, with a way to open it whole — a picture in the viewer,
/// anything else in Quick Look — or take it off.
private struct Pending: View {
    static let side: CGFloat = 64

    var attachment: Attachment
    var session: ChatSession
    var remove: () -> Void

    /// One clipped on at another device, fetched from the Mac.
    @State private var fetched: Data?
    @State private var opened: URL?
    @State private var viewing: ViewedPicture?

    private var data: Data? { attachment.data ?? fetched }

    var body: some View {
        Preview(kind: attachment.kind, name: attachment.name, data: data)
            .frame(width: Self.side, height: Self.side)
            .clipShape(.rect(cornerRadius: 12, style: .continuous))
            .contentShape(.contextMenuPreview, .rect(cornerRadius: 12, style: .continuous))
            .contextMenu {
                Button("Open", systemImage: "arrow.up.left.and.arrow.down.right") { Task { await open() } }
                Button("Remove", systemImage: "trash", role: .destructive, action: remove)
            } preview: {
                Look(kind: attachment.kind, name: attachment.name, data: data)
            }
            .accessibilityIdentifier("chat.pending")
            .quickLookPreview($opened)
            .pictureViewer($viewing)
            .task(id: attachment.id) {
                guard attachment.data == nil, attachment.kind == .image else { return }
                fetched = try? await session.file(attachment.shown)
            }
            .overlay(alignment: .topTrailing) {
                Button(action: remove) {
                    Image(systemName: "xmark.circle.fill")
                        .font(.system(size: 20))
                        .symbolRenderingMode(.palette)
                        .foregroundStyle(.white, Color(.darkGray))
                        .frame(width: 44, height: 44, alignment: .topTrailing)
                        .contentShape(.rect)
                }
                .offset(x: 6, y: -6)
                .accessibilityLabel("Remove \(attachment.name)")
            }
    }

    /// Its bytes — in hand, or from the Mac — opened.
    private func open() async {
        let bytes: Data?
        if let data { bytes = data } else { bytes = try? await session.file(attachment.shown) }
        guard let bytes else { return }
        Attaching.open(bytes, of: attachment.shown, picture: $viewing, file: $opened)
    }
}

/// A file held down: a picture at a size to see it, anything else by its
/// mark and its name.
private struct Look: View {
    var kind: ChatAttachment.Kind
    var name: String
    var data: Data?
    @Environment(\.palette) private var palette

    var body: some View {
        if kind == .image, let data, let image = Picture.image(data) {
            Picture(image: image, fill: false)
                .aspectRatio(image.size, contentMode: .fit)
                .accessibilityLabel(name)
        } else {
            VStack(spacing: 10) {
                Image(systemName: kind == .video ? "play.rectangle" : kind == .image ? "photo" : "doc")
                    .font(.largeTitle)
                Text(name)
                    .font(.ruri(.callout))
                    .multilineTextAlignment(.center)
                    .lineLimit(3)
            }
            .padding(24)
            .foregroundStyle(palette.inkSoft)
            .frame(width: 260, height: 180)
            .background(palette.bubble)
        }
    }
}

/// A picture when it is one, else a mark for its kind and its name.
private struct Preview: View {
    var kind: ChatAttachment.Kind
    var name: String
    var data: Data?
    /// The picture itself, already read from its bytes.
    var image: UIImage?
    @Environment(\.palette) private var palette

    var body: some View {
        if kind == .image, let image = image ?? data.flatMap(Picture.image) {
            Color.clear.overlay {
                // a UIKit view takes the touches over it and hands on none:
                // left to, a tap on the picture never reaches what holds it
                Picture(image: image, fill: true)
                    .allowsHitTesting(false)
            }
            .clipped()
            .contentShape(.rect)
            .accessibilityLabel(name)
        } else {
            VStack(spacing: 4) {
                Image(systemName: kind == .video ? "play.rectangle" : kind == .image ? "photo" : "doc")
                    .font(.title3)
                Text(name)
                    .font(.ruri(.caption2))
                    .lineLimit(1)
                    .truncationMode(.middle)
            }
            .padding(6)
            .foregroundStyle(palette.inkSoft)
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .background(palette.bubble)
        }
    }
}

/// A picture, moving when it is a GIF (or any image of several frames):
/// SwiftUI's Image draws only an animated image's first frame, so this is
/// a UIImageView, which plays them.
struct Picture: UIViewRepresentable {
    var image: UIImage
    /// Fill its frame (cropped), or fit inside it.
    var fill: Bool

    /// The picture in some bytes: every frame of one that has several, at
    /// the pace its file asks for.
    static func image(_ data: Data) -> UIImage? {
        // views ask on every redraw; a GIF's frames are decoded once
        if let held = decoded.object(forKey: data as NSData) { return held }
        let image = decode(data)
        if let image { decoded.setObject(image, forKey: data as NSData, cost: weight(image)) }
        return image
    }

    /// What a picture takes up once it is drawn, in bytes.
    nonisolated fileprivate static func weight(_ image: UIImage) -> Int {
        let frame = image.images?.first ?? image
        return Int(frame.size.width * frame.scale * frame.size.height * frame.scale) * 4 * max(1, image.images?.count ?? 1)
    }

    /// A picture no larger than a conversation shows it, read from its bytes
    /// without ever holding all of it: a screenshot of a Mac takes 25 MB
    /// whole, and a reply may show several.
    nonisolated static func small(_ data: Data) -> UIImage? {
        guard let source = CGImageSourceCreateWithData(data as CFData, nil),
              let first = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any],
              let wide = first[kCGImagePropertyPixelWidth] as? Double, let high = first[kCGImagePropertyPixelHeight] as? Double,
              wide > 0, high > 0
        else { return UIImage(data: data) }
        let count = min(CGImageSourceGetCount(source), 400)
        // as wide as it is shown, on the sharpest screen
        var side = min(max(wide, high), 780 * max(1, high / wide), 2_000)
        if count > 1 {
            // every frame of one that moves is held: the more, the smaller
            let area = side * side * min(wide, high) / max(wide, high) * 4 * Double(count)
            side *= min(1, (Double(24 << 20) / area).squareRoot())
        }
        let options = [
            kCGImageSourceCreateThumbnailFromImageAlways: true, kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceShouldCacheImmediately: true, kCGImageSourceThumbnailMaxPixelSize: side,
        ] as CFDictionary
        var frames: [UIImage] = []
        var duration = 0.0
        for at in 0..<count {
            guard let frame = CGImageSourceCreateThumbnailAtIndex(source, at, options) else { continue }
            frames.append(UIImage(cgImage: frame))
            if count > 1 { duration += delay(source, at) }
        }
        guard frames.count > 1 else { return frames.first ?? UIImage(data: data) }
        return UIImage.animatedImage(with: frames, duration: duration > 0 ? duration : Double(frames.count) / 10)
    }

    nonisolated(unsafe) private static let decoded: NSCache<NSData, UIImage> = {
        let cache = NSCache<NSData, UIImage>()
        cache.countLimit = 60
        cache.totalCostLimit = 96 << 20
        return cache
    }()

    private static func decode(_ data: Data) -> UIImage? {
        guard let source = CGImageSourceCreateWithData(data as CFData, nil) else { return UIImage(data: data) }
        let count = CGImageSourceGetCount(source)
        guard count > 1 else { return UIImage(data: data) }
        var frames: [UIImage] = []
        var duration = 0.0
        for at in 0..<min(count, 400) {
            guard let frame = CGImageSourceCreateImageAtIndex(source, at, nil) else { continue }
            frames.append(UIImage(cgImage: frame))
            duration += delay(source, at)
        }
        guard !frames.isEmpty else { return UIImage(data: data) }
        return UIImage.animatedImage(with: frames, duration: duration > 0 ? duration : Double(frames.count) / 10)
    }

    /// How long one frame shows, as a GIF or an animated PNG says.
    nonisolated private static func delay(_ source: CGImageSource, _ at: Int) -> Double {
        let properties = CGImageSourceCopyPropertiesAtIndex(source, at, nil) as? [CFString: Any]
        let gif = properties?[kCGImagePropertyGIFDictionary] as? [CFString: Any]
        let png = properties?[kCGImagePropertyPNGDictionary] as? [CFString: Any]
        let said =
            (gif?[kCGImagePropertyGIFUnclampedDelayTime] as? Double)
            ?? (gif?[kCGImagePropertyGIFDelayTime] as? Double)
            ?? (png?[kCGImagePropertyAPNGUnclampedDelayTime] as? Double)
            ?? (png?[kCGImagePropertyAPNGDelayTime] as? Double)
            ?? 0.1
        // browsers draw anything faster than this at a tenth of a second
        return said < 0.02 ? 0.1 : said
    }

    func makeUIView(context: Context) -> UIImageView {
        let view = UIImageView()
        view.clipsToBounds = true
        // the frame SwiftUI gives it decides its size, never the picture's own
        view.setContentHuggingPriority(.defaultLow, for: .horizontal)
        view.setContentHuggingPriority(.defaultLow, for: .vertical)
        view.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        view.setContentCompressionResistancePriority(.defaultLow, for: .vertical)
        return view
    }

    func updateUIView(_ view: UIImageView, context: Context) {
        if view.image !== image { view.image = image }
        view.contentMode = fill ? .scaleAspectFill : .scaleAspectFit
        if image.images != nil, !view.isAnimating { view.startAnimating() }
    }
}

/// An attachment in a bubble: a picture as itself, anything else by its
/// name. A tap opens it: a picture in the viewer (PictureViewer), where it
/// zooms and a drag down puts it away; anything else in Quick Look.
struct SentAttachment: View {
    var attachment: ChatAttachment
    var session: ChatSession

    @State private var image: UIImage?
    @State private var opened: URL?
    @State private var viewing: ViewedPicture?
    @State private var opening = false

    /// A picture at its own shape — a wide GIF wide, a tall shot tall —
    /// once it is in hand; a square until then.
    private var side: CGSize {
        guard attachment.kind == .image else { return CGSize(width: 220, height: 64) }
        guard let size = image?.size ?? session.shapes[attachment.id], size.width > 0, size.height > 0 else {
            return CGSize(width: 220, height: 220)
        }
        let width: CGFloat = 260
        let height = min(max(width * size.height / size.width, 60), 340)
        return CGSize(width: width, height: height)
    }

    var body: some View {
        Button {
            Task { await open() }
        } label: {
            Preview(kind: attachment.kind, name: attachment.name, image: image)
                .frame(width: side.width, height: side.height)
                .clipShape(.rect(cornerRadius: 14, style: .continuous))
                .overlay { if opening { ProgressView() } }
        }
        .buttonStyle(.plain)
        .accessibilityIdentifier("chat.attachment")
        .quickLookPreview($opened)
        .pictureViewer($viewing)
        .task(id: attachment.id) {
            guard attachment.kind == .image else { return }
            image = await SmallPictures.shared.picture(attachment, from: session)
            if let image { session.shapes[attachment.id] = image.size }
        }
    }

    private func open() async {
        opening = true
        defer { opening = false }
        guard let bytes = try? await session.file(attachment) else { return }
        Attaching.open(bytes, of: attachment, picture: $viewing, file: $opened)
    }
}

/// The pictures a conversation shows, read one at a time and off the main
/// thread, and the latest of them kept.
actor SmallPictures {
    static let shared = SmallPictures()

    private let held: NSCache<NSString, UIImage> = {
        let cache = NSCache<NSString, UIImage>()
        cache.totalCostLimit = 64 << 20
        return cache
    }()

    func picture(_ attachment: ChatAttachment, from session: ChatSession) async -> UIImage? {
        let key = "\(session.chat) \(attachment.id)" as NSString
        if let image = held.object(forKey: key) { return image }
        guard let data = try? await session.file(attachment), !Task.isCancelled else { return nil }
        guard let image = Picture.small(data) else { return nil }
        held.setObject(image, forKey: key, cost: Picture.weight(image))
        return image
    }
}

extension Attaching {
    /// Open an attachment's bytes: a picture in the viewer, with its file
    /// beside it to share; anything else — or a picture that won't read —
    /// in Quick Look, which plays and pages.
    @MainActor
    static func open(_ bytes: Data, of attachment: ChatAttachment, picture: Binding<ViewedPicture?>, file: Binding<URL?>) {
        let written = opened(bytes, id: attachment.id, name: attachment.name)
        if attachment.kind == .image, let image = Picture.image(bytes) {
            PictureViewer.show(
                ViewedPicture(id: attachment.id, image: image, name: attachment.name, file: written), in: picture)
        } else {
            file.wrappedValue = written
        }
    }
}
