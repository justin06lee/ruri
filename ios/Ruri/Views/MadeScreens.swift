#if DEBUG
import ImageIO
import SwiftUI
import UIKit

/// A screen on made-up data, asked for at launch: how a UI test looks at
/// what needs no Mac to be true (RuriUITests/PictureTests).
///
///     app.launchEnvironment["RURI_TEST_SCREEN"] = "chat-pictures"
@MainActor
enum MadeScreen {
    static var asked: String? { ProcessInfo.processInfo.environment["RURI_TEST_SCREEN"] }

    @ViewBuilder
    static var root: some View {
        switch asked {
        case "prediction-settings": MacSheet()
        case "home": HomeView()
        case "chat-pictures": NavigationStack { PicturesChat() }
        case "chat-long": NavigationStack { LongChat() }
        case "chat-table", "chat-prediction": NavigationStack { TableChat() }
        default: RootView()
        }
    }
}

/// A reply with tables: one whose second column wraps, as a list of ports
/// does on a phone, and one wider than the screen.
private struct TableChat: View {
    @Environment(RuriModel.self) private var model
    @State private var session: ChatSession?

    var body: some View {
        ZStack {
            Color.clear
            if let session {
                ChatView(route: ChatRoute(id: session.chat, name: "lighthouse"), made: session)
            }
        }
        .task {
            guard session == nil else { return }
            var frame = ChatFrame.sample
            frame.state = .idle
            frame.queue = []
            frame.items = [
                ChatItem(id: "u1", kind: .user, text: "Why are so many ports open?", at: .now),
                ChatItem(
                    id: "a1", kind: .assistant,
                    text: """
                        Only a few are the site's:

                        | Port | What it is |
                        |---|---|
                        | 7500 | the site, from your `make dev` |
                        | 11434 | ollama, the relevance search the pre-score uses |
                        | 7421 | the architecture page you asked me to serve on the tailnet |
                        | 7775, 7776 | ruri itself |

                        And one wider than the screen:

                        | Night | Lens | Fitted by | Minutes | Noted in the log |
                        |---|---|---|--:|---|
                        | Mon 3rd | Red | `lamp swap --lens red` | 10 | Fog from dusk; the clear lens went back in at first light. |
                        """,
                    at: .now
                ),
            ]
            session = ChatSession(sample: frame, model: model)
        }
    }
}

/// A conversation that shows pictures: one a reply drew, a GIF a tool
/// opened, and one sent with a prompt.
private struct PicturesChat: View {
    @Environment(RuriModel.self) private var model
    @State private var session: ChatSession?

    var body: some View {
        ZStack {
            Color.clear
            if let session {
                ChatView(route: ChatRoute(id: session.chat, name: "lighthouse"), made: session)
            }
        }
        .task {
            guard session == nil else { return }
            let chart = ChatAttachment(id: "p1", kind: .image, mediaType: "image/png", name: "lamp-chart.png", n: 1, url: "")
            let sweep = ChatAttachment(id: "p2", kind: .image, mediaType: "image/gif", name: "sweep.gif", n: 2, url: "")
            let photo = ChatAttachment(id: "p3", kind: .image, mediaType: "image/png", name: "lens.png", n: 1, url: "")
            var frame = ChatFrame.sample
            frame.state = .idle
            frame.queue = []
            frame.items = [
                ChatItem(id: "u1", kind: .user, text: "Is this the lens?", at: .now, attachments: [photo]),
                ChatItem(
                    id: "a1", kind: .assistant, text: "That's the red one. Here is how far each lens reaches, and the lamp's sweep.",
                    at: .now, attachments: [chart, sweep]
                ),
            ]
            let made = ChatSession(sample: frame, model: model)
            made.hold(Self.chart(), for: chart)
            made.hold(Self.sweep(), for: sweep)
            made.hold(Self.lens(), for: photo)
            session = made
        }
    }

    /// A wide chart with small print in it: something worth zooming into.
    private static func chart() -> Data {
        let size = CGSize(width: 1200, height: 620)
        return UIGraphicsImageRenderer(size: size).pngData { context in
            UIColor(red: 0.98, green: 0.96, blue: 0.92, alpha: 1).setFill()
            context.fill(CGRect(origin: .zero, size: size))
            let bars: [(String, CGFloat, UIColor)] = [
                ("Clear", 18, .systemTeal), ("Red", 12, .systemRed), ("Amber", 15, .systemOrange),
            ]
            for (at, bar) in bars.enumerated() {
                let x = 140 + CGFloat(at) * 340
                let height = bar.1 * 24
                bar.2.setFill()
                context.fill(CGRect(x: x, y: 520 - height, width: 220, height: height))
                let label = "\(bar.0): \(Int(bar.1)) nm" as NSString
                label.draw(at: CGPoint(x: x, y: 536), withAttributes: [.font: UIFont.systemFont(ofSize: 34, weight: .medium)])
            }
            ("Reach by lens, in fog" as NSString).draw(
                at: CGPoint(x: 140, y: 30), withAttributes: [.font: UIFont.systemFont(ofSize: 44, weight: .bold)])
        }
    }

    /// A tall picture, as a photo from the phone is.
    private static func lens() -> Data {
        let size = CGSize(width: 600, height: 900)
        return UIGraphicsImageRenderer(size: size).pngData { context in
            UIColor(red: 0.1, green: 0.12, blue: 0.2, alpha: 1).setFill()
            context.fill(CGRect(origin: .zero, size: size))
            UIColor.systemRed.setFill()
            context.cgContext.fillEllipse(in: CGRect(x: 100, y: 250, width: 400, height: 400))
            UIColor(white: 1, alpha: 0.35).setFill()
            context.cgContext.fillEllipse(in: CGRect(x: 190, y: 320, width: 120, height: 120))
        }
    }

    /// A GIF of a few frames: the lamp's beam going round.
    private static func sweep() -> Data {
        let size = CGSize(width: 320, height: 200)
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        let data = NSMutableData()
        let count = 8
        guard let gif = CGImageDestinationCreateWithData(data, "com.compuserve.gif" as CFString, count, nil) else { return Data() }
        CGImageDestinationSetProperties(gif, [kCGImagePropertyGIFDictionary: [kCGImagePropertyGIFLoopCount: 0]] as CFDictionary)
        for at in 0..<count {
            let frame = UIGraphicsImageRenderer(size: size, format: format).image { context in
                UIColor.black.setFill()
                context.fill(CGRect(origin: .zero, size: size))
                UIColor.systemYellow.setFill()
                context.cgContext.fillEllipse(in: CGRect(x: 20 + CGFloat(at) * 34, y: 70, width: 60, height: 60))
            }
            guard let image = frame.cgImage else { continue }
            CGImageDestinationAddImage(
                gif, image, [kCGImagePropertyGIFDictionary: [kCGImagePropertyGIFDelayTime: 0.12]] as CFDictionary)
        }
        CGImageDestinationFinalize(gif)
        return data as Data
    }
}
#endif
