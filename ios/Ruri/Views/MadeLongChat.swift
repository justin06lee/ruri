#if DEBUG
import SwiftUI
import UIKit

/// A conversation as long as months of work make one: thousands of things
/// said, paged for as the reader scrolls back; replies with a picture or
/// two and one with thousands; a run of thousands of steps. What scrolling
/// is measured on (RuriUITests/LongChatTests).
///
/// A chat of one's own, as JSON of the pages the Mac answers with, takes
/// its place: `RURI_TEST_CHAT` names the file, `{ "items": […],
/// "pages": [{ "items": […], "more": true }, …] }`, newest page first.
struct LongChat: View {
    @Environment(RuriModel.self) private var model
    @State private var session: ChatSession?
    @State private var probe = ScrollProbe()

    private struct Pages: Decodable, Sendable {
        var items: [ChatItem]
        var pages: [EarlierPage]
    }

    var body: some View {
        ZStack {
            Color.clear
            if let session {
                ChatView(route: ChatRoute(id: session.chat, name: "lighthouse"), made: session)
            }
        }
        .overlay(alignment: .topLeading) {
            Text(probe.said)
                .font(.system(size: 9).monospacedDigit())
                .allowsHitTesting(false)
                .accessibilityIdentifier("probe")
        }
        .task {
            guard session == nil else { return }
            var pages = Pages(items: Self.said(0..<150), pages: [])
            if let path = ProcessInfo.processInfo.environment["RURI_TEST_CHAT"],
               let data = FileManager.default.contents(atPath: path),
               let read = try? StatusReport.decoder().decode(Pages.self, from: data) {
                pages = read
            } else {
                pages.pages = (0..<50).map { page in
                    let from = 150 + page * 80
                    return EarlierPage(items: Self.said(from..<(from + 80)), more: page < 49)
                }
            }
            var frame = ChatFrame.sample
            frame.state = .idle
            frame.queue = []
            frame.asks = []
            frame.running = []
            frame.items = pages.items
            frame.earlier = !pages.pages.isEmpty
            let made = ChatSession(sample: frame, model: model)
            made.madeEarlier = pages.pages
            made.madePicture = { await Self.drawn($0) }
            session = made
            probe.start(made)
            // a reply being written, and more said after it, all the while
            guard ProcessInfo.processInfo.environment["RURI_TEST_LIVE"] != nil else { return }
            var said = 0
            while !Task.isCancelled {
                try? await Task.sleep(for: .milliseconds(300))
                said += 1
                frame.items = nil
                frame.state = .working
                frame.upsert = [
                    ChatItem(
                        id: "live\(said / 20)", kind: .assistant,
                        text: String(repeating: "The fog is lifting off the north point. ", count: 1 + said % 20), at: .now,
                        pending: said % 20 != 19)
                ]
                made.apply(sample: frame)
            }
        }
    }

    /// Things said, oldest first; `back` counts back from the latest.
    private static func said(_ back: Range<Int>) -> [ChatItem] {
        back.reversed().map { at in
            let when = Date.now.addingTimeInterval(-Double(at) * 240)
            switch at % 4 {
            case 3:
                return ChatItem(id: "u\(at)", kind: .user, text: "Night \(at): is the lamp ready? The fog is coming in past the north point.", at: when)
            case 2:
                let count = at == 6 ? 8_000 : 3 + at % 40
                return ChatItem(
                    id: "t\(at)", kind: .steps, text: "\(count) steps",
                    steps: (0..<count).map { "Bash: lamp status --night \(at) --reading \($0) --json" }, at: when)
            default:
                let count = at == 5 ? 3_000 : at % 9 == 0 ? 1 + at % 4 : 0
                return ChatItem(
                    id: "a\(at)", kind: .assistant, text: words(at), at: when,
                    attachments: count == 0 ? nil : (0..<count).map {
                        ChatAttachment(
                            id: "p\(at)-\($0)", kind: .image, mediaType: "image/png", name: "lens-\(at)-\($0).png", n: $0 + 1, url: "")
                    })
            }
        }
    }

    private static func words(_ at: Int) -> String {
        var parts = ["**Night \(at)**: the lamp is ready, with one thing to decide. Fog is thick past the *north point* ([log](https://ruri.codes)), and the clear lens loses about a third of its reach in it."]
        for line in 0..<(at % 5) { parts.append("- Reading \(line): red carries farther in fog, and swapping takes `10 min` with the lens at `lens/red-\(line).json`") }
        if at % 7 == 0 { parts.append("\n```sh\nlamp swap --lens red --brightness 80\nlamp status --json | jq .reach\n```") }
        if at % 11 == 0 { parts.append("\n| Lens | Reach | Minutes |\n|---|--:|--:|\n| Clear | 12 nm | 0 |\n| Red | 15 nm | 10 |") }
        if at % 3 == 0 { parts.append("\nThe clear lens goes back in at first light, when the wind has turned and the boats are out again. Until then the horn sounds every two minutes, and the log says who was on watch.") }
        return parts.joined(separator: "\n")
    }

    /// A picture the size of a screenshot from a Mac, its own for each id
    /// and of a shape of its own.
    private static func drawn(_ attachment: ChatAttachment) async -> Data {
        try? await Task.sleep(for: .milliseconds(60))
        return await Task.detached {
            let seed = attachment.id.unicodeScalars.reduce(7) { ($0 &* 31 &+ Int($1.value)) & 0xffff }
            let format = UIGraphicsImageRendererFormat()
            format.scale = 1
            let size = CGSize(width: 2400, height: 900 + CGFloat(seed % 5) * 500)
            return UIGraphicsImageRenderer(size: size, format: format).pngData { context in
                UIColor(hue: CGFloat(seed % 100) / 100, saturation: 0.3, brightness: 0.9, alpha: 1).setFill()
                context.fill(CGRect(origin: .zero, size: size))
                (attachment.name as NSString).draw(
                    at: CGPoint(x: 120, y: 120), withAttributes: [.font: UIFont.systemFont(ofSize: 160, weight: .bold)])
            }
        }.value
    }
}

/// How the conversation scrolls, watched frame by frame: the longest the
/// screen stood still, the memory held, and whether what was being read
/// was ever moved out from under the reader.
@MainActor @Observable
final class ScrollProbe: NSObject {
    /// `held=… more=… worst=… peak=… jumps=… above=… below=…`, twice a second.
    private(set) var said = ""
    @ObservationIgnored private weak var session: ChatSession?
    @ObservationIgnored private weak var scroll: UIScrollView?
    @ObservationIgnored private weak var watched: CALayer?
    @ObservationIgnored private var stood: CGFloat = 0
    @ObservationIgnored private var last: CFTimeInterval = 0
    @ObservationIgnored private var told: CFTimeInterval = 0
    @ObservationIgnored private var worst = 0.0
    @ObservationIgnored private var recent = 0.0
    @ObservationIgnored private var stalls = 0
    @ObservationIgnored private var most = 0.0
    @ObservationIgnored private var jumps: [Int] = []

    func start(_ session: ChatSession) {
        self.session = session
        let link = CADisplayLink(target: self, selector: #selector(tick))
        link.add(to: .main, forMode: .common)
    }

    @objc private func tick() {
        let now = CACurrentMediaTime()
        let gap = last == 0 ? 0 : (now - last) * 1000
        last = now
        worst = max(worst, gap)
        recent = max(recent, gap)
        if gap > 100 { stalls += 1 }
        watch(gap)
        guard now - told > 0.5 else { return }
        told = now
        let memory = Self.memory()
        most = max(most, memory)
        said = "held=\(session?.log.items.count ?? 0) more=\(session?.log.more == true ? 1 : 0) worst=\(Int(worst)) stalls=\(stalls) mem=\(Int(memory)) peak=\(Int(most)) jumps=\(jumps.count)"
        if let scroll {
            let top = scroll.contentOffset.y + scroll.adjustedContentInset.top
            let below = scroll.contentSize.height - scroll.contentOffset.y - scroll.bounds.height + scroll.adjustedContentInset.bottom
            said += " above=\(Int(top)) below=\(Int(below))"
        }
        let offset = Int(scroll?.contentOffset.y ?? -1), height = Int(scroll?.contentSize.height ?? -1)
        note("PROBE \(said) recent=\(Int(recent)) y=\(offset) of=\(height) moved=\(jumps.suffix(4))\n")
        recent = 0
    }

    /// Kept in the file `RURI_TEST_PROBE` names, for one asking why.
    private func note(_ line: String) {
        guard let path = ProcessInfo.processInfo.environment["RURI_TEST_PROBE"] else { return }
        if !FileManager.default.fileExists(atPath: path) { FileManager.default.createFile(atPath: path, contents: nil) }
        guard let file = FileHandle(forWritingAtPath: path) else { return }
        defer { try? file.close() }
        _ = try? file.seekToEnd()
        try? file.write(contentsOf: Data(line.utf8))
    }

    /// Something in the middle of the screen, followed from one frame to
    /// the next: a finger or a fling moves it a little at a time, and
    /// nothing at all should while neither does.
    private func watch(_ gap: Double) {
        if scroll == nil {
            scroll = UIApplication.shared.connectedScenes.compactMap { ($0 as? UIWindowScene)?.keyWindow }.first.flatMap(Self.tallest)
        }
        guard let scroll, let window = scroll.window else { return }
        if let watched, watched.superlayer != nil {
            let at = watched.convert(watched.bounds, to: window.layer).minY
            let moved = at - stood
            let free = scroll.isTracking || scroll.isDragging || scroll.isDecelerating
            // no fling goes faster than 9,000 points a second
            if free || abs(moved) > 0.5 {
                note("T gap=\(Int(gap)) moved=\(Int(moved)) y=\(Int(scroll.contentOffset.y)) h=\(Int(scroll.contentSize.height)) \(scroll.isTracking ? "touch" : scroll.isDecelerating ? "fling" : "rest")\n")
            }
            if abs(moved) > (free ? 60 + 9 * max(gap, 17) : 3) { jumps.append(Int(moved)) }
            stood = at
            if at > 150, at < window.bounds.height - 250 { return }
        }
        watched = nil
        for layer in Self.leaves(scroll.layer) where !(layer.bounds.isEmpty) {
            let at = layer.convert(layer.bounds, to: window.layer)
            guard at.midY > 300, at.midY < window.bounds.height - 350, at.height < 700, at.width > 40 else { continue }
            watched = layer
            stood = at.minY
            return
        }
    }

    private static func leaves(_ layer: CALayer) -> [CALayer] {
        guard let under = layer.sublayers, !under.isEmpty else { return [layer] }
        return under.flatMap(leaves)
    }

    private static func tallest(_ view: UIView) -> UIScrollView? {
        var found = view as? UIScrollView
        if let has = found, has.contentSize.height < 1_000 { found = nil }
        for under in view.subviews {
            if let other = tallest(under), other.contentSize.height > (found?.contentSize.height ?? 0) { found = other }
        }
        return found
    }

    /// What iOS counts against the app, in megabytes.
    private static func memory() -> Double {
        var info = task_vm_info_data_t()
        var count = mach_msg_type_number_t(MemoryLayout<task_vm_info_data_t>.size / MemoryLayout<natural_t>.size)
        let done = withUnsafeMutablePointer(to: &info) { pointer in
            pointer.withMemoryRebound(to: integer_t.self, capacity: Int(count)) {
                task_info(mach_task_self_, task_flavor_t(TASK_VM_INFO), $0, &count)
            }
        }
        return done == KERN_SUCCESS ? Double(info.phys_footprint) / 1_048_576 : 0
    }
}
#endif
