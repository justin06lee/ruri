import Foundation

// What GET /chat answers, and each frame of GET /chat/live — the shapes are
// shared/protocol.ts's PhoneChatFrame and PhoneChatItem (server/phoneChat.ts).

/// Something attached to a prompt, as the Mac has it on file.
struct ChatAttachment: Codable, Hashable, Sendable, Identifiable {
    enum Kind: String, Codable, Sendable {
        case image
        case video
        case file

        init(from decoder: Decoder) throws {
            let raw = try decoder.singleValueContainer().decode(String.self)
            self = Kind(rawValue: raw) ?? .file
        }
    }

    var id: String
    var kind: Kind
    var mediaType: String
    var name: String
    var n: Int
    /// Where the Mac serves it. Empty until the Mac has it.
    var url: String
}

/// One thing said in a chat.
struct ChatItem: Codable, Hashable, Sendable, Identifiable {
    enum Kind: String, Codable, Sendable {
        /// The user's prompt — or another agent's message, with `from`.
        case user
        case assistant
        /// A run of tool calls, folded into one line.
        case steps
        /// ruri's own line: a turn stopped, or on an error.
        case note

        init(from decoder: Decoder) throws {
            let raw = try decoder.singleValueContainer().decode(String.self)
            self = Kind(rawValue: raw) ?? .note
        }
    }

    var id: String
    var kind: Kind
    var text: String
    var steps: [String]?
    var from: String?
    var at: Date
    /// The reply still being written.
    var pending: Bool?
    var attachments: [ChatAttachment]?
}

/// Something a chat has running beside its conversation: a script the
/// model left in the background, or an agent at work.
struct ChatRunning: Codable, Hashable, Sendable, Identifiable {
    enum Kind: String, Codable, Sendable {
        case script
        case agent

        init(from decoder: Decoder) throws {
            let raw = try decoder.singleValueContainer().decode(String.self)
            self = Kind(rawValue: raw) ?? .agent
        }
    }

    /// Its card's key on the Mac: what opens it.
    var key: String
    var kind: Kind
    /// What it is for, in a line.
    var title: String
    /// What it is doing: a script's newest line, an agent's latest step.
    var doing: String?
    var since: Date
    /// When a script last printed anything.
    var printed: Date?

    var id: String { key }

    /// How it stands, at a glance: a script printing or how long it has
    /// been quiet, an agent by how long it has been going.
    func standing(now: Date = .now) -> String {
        if kind == .script, let printed {
            let quiet = now.timeIntervalSince(printed)
            return quiet < 10 ? "printing" : "quiet \(Self.span(quiet))"
        }
        return Self.span(now.timeIntervalSince(since))
    }

    /// "42s", "3m 05s", "2h 14m".
    static func span(_ seconds: TimeInterval) -> String {
        let s = max(0, Int(seconds.rounded()))
        if s < 60 { return "\(s)s" }
        if s < 3_600 { return "\(s / 60)m \(String(format: "%02d", s % 60))s" }
        return "\(s / 3_600)h \(String(format: "%02d", s % 3_600 / 60))m"
    }
}

/// One of them opened: a script's command and what it has printed, or an
/// agent's own side of the conversation.
struct RunningPage: Codable, Sendable {
    /// Still going: asked for again every couple of seconds.
    var running: Bool
    var items: [ChatItem]
}

/// A prompt waiting in the chat's queue, by the id it was sent with.
struct ChatQueued: Codable, Hashable, Sendable, Identifiable {
    var id: String
    var text: String
    var attachments: [ChatAttachment]?
    /// It cut in: the running turn is stopping, and this goes the moment it has.
    var now: Bool?
}

/// One question of a card, as the Mac asks it of the phone
/// (shared/protocol.ts PhoneQuestion).
struct ChatQuestion: Codable, Hashable, Sendable {
    struct Option: Codable, Hashable, Sendable {
        var label: String
        var description: String?
    }

    var question: String
    /// A word or two over it; may be empty.
    var header: String
    var options: [Option]
    /// More than one option may be picked.
    var multi: Bool
    /// Words of one's own may be typed.
    var other: Bool
    /// It may be left unanswered.
    var optional: Bool?
    /// What is typed is a number.
    var number: Bool?
    var hint: String?
}

/// A card the chat waits at: leave to use a tool, leave to message another
/// chat, or a question (shared/protocol.ts PhoneAsk).
struct ChatAsk: Codable, Hashable, Sendable, Identifiable {
    enum Kind: String, Codable, Sendable {
        case permission
        case message
        case question

        init(from decoder: Decoder) throws {
            let raw = try decoder.singleValueContainer().decode(String.self)
            self = Kind(rawValue: raw) ?? .permission
        }
    }

    var id: String
    var kind: Kind
    /// What is asked, on a line.
    var title: String
    /// What it would do, in full.
    var detail: String?
    var questions: [ChatQuestion]?
    /// Asked by an agent the user started, not the chat's own model.
    var byAgent: Bool?
    /// Not one a phone can answer: it waits for the Mac.
    var onMac: Bool?
}

/// One question's answer: the options picked, by label, and what was typed.
struct ChatAnswered: Codable, Hashable, Sendable {
    var picked: [String] = []
    var other: String?

    /// Whether anything was picked or typed.
    var given: Bool {
        !picked.isEmpty || !(other ?? "").trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
    }
}

/// What POST /chat/answer carries: a card allowed or refused, a question
/// answered, or one waved away.
struct AnswerBody: Encodable, Sendable {
    var id: String
    var ask: String
    var allow: Bool?
    var answers: [ChatAnswered]?
    var dismiss: Bool?
}

/// What POST /chat/answer answers: done, or why not, in words to show.
struct AnswerResult: Decodable, Sendable {
    var ok: Bool
    var error: String?
}

/// How the chat stands.
enum ChatState: String, Codable, Sendable {
    case working
    case needsYou = "needs-you"
    case idle

    init(from decoder: Decoder) throws {
        let raw = try decoder.singleValueContainer().decode(String.self)
        self = ChatState(rawValue: raw) ?? .idle
    }
}

/// One frame: the whole conversation (`items`), or what changed in it.
struct ChatFrame: Codable, Sendable {
    var chat: String
    var name: String
    var project: String
    var state: ChatState
    var queue: [ChatQueued]
    /// The queue is standing by since a turn was stopped or fell over.
    var held: Bool?
    /// What is written in the chat's prompt box and not sent, on any device.
    var draft: String?
    /// The files clipped to it, on any device, as the Mac has them on file.
    var draftAttachments: [ChatAttachment]?
    /// What the chat has running beside its conversation.
    var running: [ChatRunning]?
    /// The cards the chat waits at, oldest first.
    var asks: [ChatAsk]?
    /// There is more of the conversation than the Mac's frames carry: said
    /// before their oldest, or before the chat's last compaction.
    var earlier: Bool?
    var items: [ChatItem]?
    var upsert: [ChatItem]?
    var remove: [String]?
}

/// What GET /chat/earlier answers: the things said just before one this
/// phone holds, oldest first, and whether there are more before those.
struct EarlierPage: Codable, Sendable {
    var items: [ChatItem]
    var more: Bool
}

/// Where a prompt sent went.
enum SentAs: String, Codable, Sendable {
    /// Sent now: the chat is on it.
    case event
    /// Behind the turn that is running.
    case queued
    case other
    case failed

    init(from decoder: Decoder) throws {
        let raw = try decoder.singleValueContainer().decode(String.self)
        self = SentAs(rawValue: raw) ?? .other
    }
}

struct SendAnswer: Codable, Sendable {
    var `as`: SentAs
}

/// A chat's conversation as the phone holds it, frames applied in order.
struct ChatLog: Equatable, Sendable {
    var name = ""
    var project = ""
    var state: ChatState = .idle
    var queue: [ChatQueued] = []
    /// The queue is standing by: it moves with the next prompt, or when it
    /// is sent on.
    var held = false
    /// What is written in the chat's prompt box and not sent, on any device.
    var draft = ""
    /// The files clipped to it, on any device, as the Mac has them on file.
    var draftAttachments: [ChatAttachment] = []
    /// What the chat has running beside its conversation, whether or not a
    /// turn is: scripts left in the background, agents at work.
    var running: [ChatRunning] = []
    /// The cards the chat waits at, oldest first.
    var asks: [ChatAsk] = []
    /// The conversation as far back as this phone holds it: what the Mac's
    /// frames carry (its newest), with whatever was said before that this
    /// phone has asked for, or kept as it slid out of the frames.
    private(set) var items: [ChatItem] = []
    /// There is more of it before the oldest held, to be asked for.
    private(set) var more = false
    /// The oldest item the Mac's frames carry. Older ones held here are
    /// this phone's own keeping: nothing a frame says can be about them.
    private var oldestFramed: String?

    /// Whether anything older than the Mac's frames is held.
    private var heldEarlier: Bool { items.first?.id != oldestFramed }

    /// Take one frame: the whole list replaces what the frames carried —
    /// what is held from before it stays, where the two still join;
    /// otherwise what is gone goes, what changed changes in place, and
    /// what is new goes after the rest.
    mutating func apply(_ frame: ChatFrame) {
        name = frame.name
        project = frame.project
        state = frame.state
        queue = frame.queue
        held = frame.held ?? false
        draft = Attaching.plain(frame.draft ?? "")
        draftAttachments = frame.draftAttachments ?? []
        running = frame.running ?? []
        asks = frame.asks ?? []
        if let whole = frame.items {
            // the line was opened again, or the order changed: where the
            // new list begins at something held, what is held before it is
            // still the conversation before it
            if heldEarlier, let first = whole.first, let at = items.firstIndex(where: { $0.id == first.id }) {
                items = Array(items[..<at]) + whole
            } else {
                items = whole
                more = frame.earlier ?? false
            }
            oldestFramed = whole.first?.id
            return
        }
        if let gone = frame.remove, !gone.isEmpty {
            var set = Set(gone)
            // the frames carry only the newest: as more is said their
            // oldest slide out, which is not the conversation losing them
            while let framed = oldestFramed, set.contains(framed), !framed.hasPrefix("draft:"),
                  let at = items.firstIndex(where: { $0.id == framed }), at + 1 < items.count {
                set.remove(framed)
                oldestFramed = items[at + 1].id
            }
            items.removeAll { set.contains($0.id) }
        }
        for item in frame.upsert ?? [] {
            if let at = items.firstIndex(where: { $0.id == item.id }) {
                items[at] = item
            } else {
                items.append(item)
            }
        }
        if oldestFramed == nil || !items.contains(where: { $0.id == oldestFramed }) { oldestFramed = items.first?.id }
        if !heldEarlier { more = frame.earlier ?? false }
    }

    /// Take a page of what was said before the oldest held — or, holding
    /// nothing (`before` nil: a chat that has said nothing since it
    /// compacted), the newest of what it said before.
    mutating func prepend(_ page: EarlierPage, before: String?) {
        // asked for before what is still the oldest: anything else has
        // moved on under it
        guard items.first?.id == before else { return }
        let held = Set(items.map(\.id))
        items = page.items.filter { !held.contains($0.id) } + items
        more = page.more
    }

    /// Whether the chat has taken a prompt by this id: said, or queued.
    func holds(_ id: String) -> Bool {
        items.contains { $0.id == id } || queue.contains { $0.id == id }
    }
}

/// What POST /chat/send carries.
struct SendBody: Encodable, Sendable {
    var id: String
    var text: String
    var clientId: String
    var attachments: [Attachment]?
    /// Cut in on the turn that is running, rather than wait behind it.
    var now: Bool?
}

/// What POST /chat/draft carries when the box's files change: some clipped
/// on, with their bytes, or some taken off, by their ids.
struct DraftFilesBody: Encodable, Sendable {
    var id: String
    var add: [Attachment]?
    var remove: [String]?
}

/// What POST /chat/queue carries: a queued prompt sent now or taken out,
/// or a queue that is standing by sent on.
struct QueueBody: Encodable, Sendable {
    enum What: String, Encodable, Sendable {
        case now, remove, send
    }

    var id: String
    var `do`: What
    var itemId: String?
}

/// What POST /sidebar carries: something moved or a folder folded, or what a
/// row's menu does — a project or a folder renamed or removed, a project
/// starred or tucked away, a folder made.
struct SidebarBody: Encodable, Sendable {
    enum What: String, Encodable, Sendable {
        case move, fold, rename, star, hide, folder, remove
    }

    var `do`: What
    var id: String?
    var folderId: String?
    var beforeId: String?
    var collapsed: Bool?
    var name: String?
    /// Starred or hidden, or no longer.
    var on: Bool?
    /// A new folder's place: around something, or inside another folder.
    var around: String?
    var inside: String?
}

/// What POST /chat/account carries: a chat's own account for a harness,
/// or none — back on its project's.
struct ChatAccountBody: Encodable, Sendable {
    var id: String
    var provider: String
    var account: String?
}

/// What POST /chat/model carries: the model a chat goes on, the reasoning
/// level it is asked for, or both.
struct ChatModelBody: Encodable, Sendable {
    var id: String
    var model: String?
    var effort: String?
}

/// What POST /chat/queue and /chat/stop answer.
struct DoneAnswer: Decodable, Sendable {
    var ok: Bool
}
