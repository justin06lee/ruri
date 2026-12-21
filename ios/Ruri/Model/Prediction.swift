import Foundation

/// "chat" keeps drafts on the computer that already owns them. Only an
/// explicit device choice lets another paired computer see this context.
struct PredictionSource: Equatable {
    static let setting = "foresight.source"
    static let confidence = "foresight.gated"
    let device: String
    let network: Int

    static func resolve(_ choice: String, chat: String, available: Bool, paired: [String], network: Int) -> Self? {
        let target = choice == "chat" ? chat : choice
        guard choice != "off", paired.contains(target), target != chat || available else { return nil }
        return Self(device: target, network: network)
    }
}

struct Prediction: Equatable, Sendable {
    struct Request: Encodable, Equatable, Sendable {
        let repo: String
        let turns: [[String]]
        let draft: String
        let gated: Bool
    }

    let source: PredictionSource
    let request: Request

    /// Match Wails' turnsOf and clipTurn. Ignore tool rows, messages from
    /// other agents and unfinished replies.
    static func turns(_ items: [ChatItem]) -> [[String]] {
        var result: [[String]] = []
        for item in items.reversed() {
            guard item.pending != true, (item.from ?? "").isEmpty,
                  item.kind == .user || (item.kind == .assistant && result.last?.first != "assistant") else { continue }
            let text = item.text.trimmingCharacters(in: .whitespacesAndNewlines)
            guard !text.isEmpty else { continue }
            let scalars = text.unicodeScalars
            let clipped = scalars.count <= 6000 ? text : String(scalars.prefix(1500)) + "\n...\n" + String(scalars.suffix(4000))
            result.append([item.kind.rawValue, clipped])
            if result.count == 2 { break }
        }
        return result.reversed()
    }

    struct Suggestion {
        let prediction: Prediction
        let ghost: String

        /// A matching keystroke consumes only that part of the suggestion
        /// while the next stream starts. Never carry it to another context.
        func remaining(for next: Prediction?) -> String {
            guard let next, prediction.source == next.source else { return "" }
            let old = prediction.request, new = next.request
            guard old.repo == new.repo, old.turns == new.turns, old.gated == new.gated,
                  new.draft.hasPrefix(old.draft) else { return "" }
            let typed = new.draft.dropFirst(old.draft.count)
            return ghost.hasPrefix(typed) ? String(ghost.dropFirst(typed.count)) : ""
        }
    }

    static func word(_ ghost: String) -> String {
        let spaces = ghost.prefix(while: { $0.isWhitespace })
        return String(spaces + ghost.dropFirst(spaces.count).prefix(while: { !$0.isWhitespace }))
    }
}
