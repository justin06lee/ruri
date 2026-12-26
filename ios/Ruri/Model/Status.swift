import Foundation

// What GET /status answers, and each frame of GET /status/live — the shape
// is shared/protocol.ts's StatusReport. Values ruri adds later are read as
// the nearest one known, so a newer Mac never leaves the phone blank.

/// How a project, or one of its chats, stands.
enum StatusState: String, Codable, Hashable, Sendable {
    case working
    case idle
    case blocked
    case needsYou = "needs-you"

    init(from decoder: Decoder) throws {
        let raw = try decoder.singleValueContainer().decode(String.self)
        self = StatusState(rawValue: raw) ?? .idle
    }

    /// The word for it, as the screens say it.
    var label: String {
        switch self {
        case .working: "Working"
        case .idle: "Idle"
        case .blocked: "Stopped"
        case .needsYou: "Needs you"
        }
    }
}

/// One of a project's chats.
struct StatusChat: Codable, Hashable, Sendable {
    enum Role: String, Codable, Sendable {
        case lead, teammate, liaison

        init(from decoder: Decoder) throws {
            let raw = try decoder.singleValueContainer().decode(String.self)
            self = Role(rawValue: raw) ?? .teammate
        }
    }

    var name: String
    var role: Role
    /// A teammate's duty, when it has one.
    var duty: String?
    var state: StatusState
    /// At work: what its turn is on.
    var doing: String?
    /// What it waits on the user for, else its last reply — trimmed.
    var lastWords: String
    /// When its last turn ended.
    var lastActive: Date?
    /// The chat's id (asked for with ?ids=1): what its conversation is read by.
    var id: String?
    /// The account it runs each harness on — its own, or its project's —
    /// by harness (with ?ids=1).
    var accounts: [String: String]?
    /// The model it runs on — a `StatusModel.id` — and the reasoning level
    /// it is asked for, from a Mac that says (with ?ids=1).
    var model: String?
    var effort: String?
}

/// Something waiting on the user.
struct StatusNeed: Codable, Hashable, Sendable {
    enum Reason: String, Codable, Sendable {
        case question, card, error

        init(from decoder: Decoder) throws {
            let raw = try decoder.singleValueContainer().decode(String.self)
            self = Reason(rawValue: raw) ?? .question
        }
    }

    var project: String
    /// The chat waiting: "Lead", a teammate's name.
    var who: String
    var reason: Reason
    var text: String
    var since: Date
    /// With ?ids=1: the chat waiting.
    var chatId: String?
}

/// A project.
struct StatusProject: Codable, Hashable, Sendable, Identifiable {
    var name: String
    var state: StatusState
    /// One line: what needs the user, what stopped, who is at work on what,
    /// or — at rest — the lead's last words.
    var doingNow: String
    /// Working: since the stretch began; needs you: since it waits;
    /// otherwise when it was last active.
    var since: Date?
    var lead: StatusChat?
    /// Its teammates, and its liaison once it has one.
    var team: [StatusChat]
    /// Starred in the sidebar.
    var starred: Bool?
    /// How the Mac knows it (asked for with ?ids=1): what the sidebar's
    /// layout names it by.
    var macId: String?
    /// The account it runs each harness on, by harness ("claude", "codex",
    /// "antigravity", …), from a Mac that has accounts (with ?ids=1).
    var accounts: [String: String]?

    var id: String { name }

    private enum CodingKeys: String, CodingKey {
        case name, state, doingNow, since, lead, team, starred, accounts
        case macId = "id"
    }
}

/// A sign-in a harness can run on, as the Mac's Accounts page lists it.
struct StatusAccount: Codable, Hashable, Sendable, Identifiable {
    var id: String
    /// What the user calls it: "Work", "Personal", "Antigravity".
    var name: String
    /// Harness id: "claude", "codex", "antigravity", …
    var provider: String
    /// Unset until the Mac has looked.
    var signedIn: Bool?
    /// Who it is signed in as: an email.
    var who: String?
}

/// A model a chat can be put on, as the Mac's catalog lists it.
struct StatusModel: Codable, Hashable, Sendable, Identifiable {
    /// What the Mac knows it by: "claude-fable-5-2", "codex:gpt-5.6-sol".
    var id: String
    var name: String
    /// Who serves it — "Claude", "Codex", "OpenCode" — or, for one running
    /// on the Mac itself, what runs it: "Ollama".
    var provider: String
    /// The harness it runs on ("claude", "codex", "opencode"): whose
    /// accounts a chat on it spends from.
    var harness: String?
    /// It runs on the Mac itself: no account, no limits.
    var local: Bool?
    /// The reasoning levels it takes, lowest first; none when it has none.
    var efforts: [String]?
    /// The level a chat moved onto it goes to, when its own is not one.
    var defaultEffort: String?

    /// The level a chat on this model runs at, coming from `effort`: its
    /// own while the model takes it, else the model's.
    func effort(keeping effort: String?) -> String? {
        guard let efforts, !efforts.isEmpty else { return effort }
        if let effort, efforts.contains(effort) { return effort }
        return defaultEffort ?? efforts.first
    }

    /// A level as the menu says it: "High", "XHigh".
    static func word(_ effort: String) -> String {
        effort == "xhigh" ? "XHigh" : effort.prefix(1).uppercased() + effort.dropFirst()
    }

    /// Display name for any harness id ("claude" -> "Claude", "antigravity" -> "Antigravity").
    static func harnessName(_ provider: String) -> String {
        switch provider {
        case "claude", "claude-acp": "Claude"
        case "codex", "codex-acp": "Codex"
        case "antigravity": "Antigravity"
        case "opencode": "OpenCode"
        case "gemini": "Gemini"
        default: provider.isEmpty ? "Claude" : provider.prefix(1).uppercased() + provider.dropFirst()
        }
    }

    /// Infer the harness id from a model id when the catalog hasn't listed it yet.
    static func inferHarness(_ modelId: String) -> String {
        if let colon = modelId.firstIndex(of: ":"), colon > modelId.startIndex {
            return String(modelId[..<colon])
        }
        return "claude"
    }
}

/// One harness's limits, as the Mac's gauges read them: percent used.
struct StatusUsage: Codable, Hashable, Sendable, Identifiable {
    struct Scoped: Codable, Hashable, Sendable {
        var label: String
        var percent: Int
    }

    struct Resets: Codable, Hashable, Sendable {
        var fiveHour: Date?
        var weekly: Date?
        var scoped: Date?
    }

    /// "Claude", "Codex", "Antigravity · Gemini" — with the account's name
    /// beside it once a harness has more than one: "Claude (Personal)".
    var name: String
    /// Whose windows these are: the account's id, and its harness.
    var account: String?
    var provider: String?
    /// Quota pool id when one account meters model families independently.
    var group: String?
    var fiveHour: Int?
    var weekly: Int?
    /// The weekly window of the account's premium model.
    var scoped: Scoped?
    var resets: Resets?
    var at: Date?

    var id: String {
        if let group, let account { return "\(account):\(group)" }
        if let group { return "\(provider ?? name):\(group)" }
        return account ?? name
    }

    /// The fullest of its windows, in a word: "Fable 100%".
    var fullest: (label: String, percent: Int)? {
        var windows: [(label: String, percent: Int)] = []
        if let fiveHour { windows.append(("5h", fiveHour)) }
        if let weekly { windows.append(("week", weekly)) }
        if let scoped { windows.append((scoped.label, scoped.percent)) }
        return windows.max { $0.percent < $1.percent }
    }
}

/// The sidebar as the Mac arranges it: the top level in order — folders and
/// the projects in none, by id — and each folder's projects.
/// (shared/sidebar.ts's SidebarLayout.)
struct SidebarLayout: Codable, Hashable, Sendable {
    struct Folder: Codable, Hashable, Sendable, Identifiable {
        var id: String
        var name: String
        var collapsed: Bool?
        var projects: [String]
    }

    var order: [String]
    var folders: [Folder]

    func folder(_ id: String) -> Folder? { folders.first { $0.id == id } }

    /// The folder a project or a folder is directly in, if any.
    func folder(holding id: String) -> Folder? { folders.first { $0.projects.contains(id) } }

    /// Whether `id` is the folder `outer` or anywhere inside it.
    func isWithin(_ outer: String, _ id: String) -> Bool {
        var seen: Set<String> = []
        var at: String? = id
        while let here = at, !seen.contains(here) {
            if here == outer { return true }
            seen.insert(here)
            at = folder(holding: here)?.id
        }
        return false
    }

    /// Every project in a folder, at any depth, in the order they stand.
    func projects(in id: String) -> [String] {
        var seen: Set<String> = [id]
        func walk(_ ids: [String]) -> [String] {
            ids.flatMap { member -> [String] in
                guard let inner = folder(member) else { return [member] }
                guard seen.insert(member).inserted else { return [] }
                return walk(inner.projects)
            }
        }
        return walk(folder(id)?.projects ?? [])
    }

    /// Something put somewhere, as the Mac does it (moveInLayout): into
    /// `folder` (else the top level), before `before` there (else at the
    /// end). A folder goes with everything in it, never into itself or
    /// anything inside it. Anything that doesn't make sense changes nothing.
    func moving(_ id: String, into folder: String? = nil, before: String? = nil) -> SidebarLayout {
        let isFolder = folders.contains { $0.id == id }
        guard isFolder || order.contains(id) || self.folder(holding: id) != nil, before != id else { return self }
        if let folder, self.folder(folder) == nil { return self }
        if let folder, isFolder, isWithin(id, folder) { return self }
        var order = order.filter { $0 != id }
        var folders = folders.map { folder in
            var folder = folder
            folder.projects.removeAll { $0 == id }
            return folder
        }
        func put(_ list: inout [String]) {
            if let before, let at = list.firstIndex(of: before) { list.insert(id, at: at) } else { list.append(id) }
        }
        if let folder, let at = folders.firstIndex(where: { $0.id == folder }) {
            put(&folders[at].projects)
        } else {
            put(&order)
        }
        // top to bottom: a folder, then what is in it, then what follows
        var rank: [String: Int] = [:]
        let byId = Dictionary(folders.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
        func walk(_ ids: [String]) {
            for member in ids {
                guard let inner = byId[member], rank[member] == nil else { continue }
                rank[member] = rank.count
                walk(inner.projects)
            }
        }
        walk(order)
        folders.sort { (rank[$0.id] ?? .max) < (rank[$1.id] ?? .max) }
        return SidebarLayout(order: order, folders: folders)
    }

    func folding(_ id: String, _ collapsed: Bool) -> SidebarLayout {
        var layout = self
        if let at = layout.folders.firstIndex(where: { $0.id == id }) { layout.folders[at].collapsed = collapsed }
        return layout
    }

    func naming(_ id: String, _ name: String) -> SidebarLayout {
        var layout = self
        if let at = layout.folders.firstIndex(where: { $0.id == id }) { layout.folders[at].name = name }
        return layout
    }

    /// A new folder, as the Mac makes one (addFolder): around a project it
    /// takes that one's place, with it inside; else at the top of the folder
    /// `inside`, or of the list.
    func adding(_ id: String, named name: String, around: String? = nil, inside: String? = nil) -> SidebarLayout {
        guard folder(id) == nil else { return self }
        var layout = self
        var made = Folder(id: id, name: name, collapsed: nil, projects: [])
        if let around, order.contains(around) || folder(holding: around) != nil {
            made.projects = [around]
            layout.order = order.map { $0 == around ? id : $0 }
            for at in layout.folders.indices {
                layout.folders[at].projects = layout.folders[at].projects.map { $0 == around ? id : $0 }
            }
        } else if let at = layout.folders.firstIndex(where: { $0.id == inside }) {
            layout.folders[at].projects.insert(id, at: 0)
        } else {
            layout.order.insert(id, at: 0)
        }
        layout.folders.append(made)
        return layout
    }

    /// A folder taken away, what was in it left where it stood.
    func removing(_ id: String) -> SidebarLayout {
        guard let gone = folder(id) else { return self }
        let spill = { (list: [String]) in list.flatMap { $0 == id ? gone.projects : [$0] } }
        return SidebarLayout(
            order: spill(order),
            folders: folders.filter { $0.id != id }.map { folder in
                var folder = folder
                folder.projects = spill(folder.projects)
                return folder
            }
        )
    }
}

/// A project tucked away on the Mac: its name, to be brought back by.
struct HiddenProject: Codable, Hashable, Sendable, Identifiable {
    var id: String
    var name: String
}

/// Every open project's state, and what needs the user.
struct StatusReport: Codable, Hashable, Sendable {
    /// The Mac's name.
    var computer: String
    /// When it was read.
    var at: Date
    /// Oldest first.
    var needsYou: [StatusNeed]
    /// Those needing the user first, then stopped, at work, at rest.
    var projects: [StatusProject]
    /// This computer serves Foresight over the paired connection.
    var predict: Bool?
    /// With ?ids=1, from a Mac that keeps one: how its sidebar is arranged.
    var sidebar: SidebarLayout?
    /// With ?ids=1: the projects tucked away. A Mac that sends it, empty or
    /// not, takes everything a row's menu asks; one from before says nothing.
    var hidden: [HiddenProject]?
    /// How much of each account's limits is used.
    var usage: [StatusUsage]?
    /// With ?ids=1, from a Mac that has them: every account a project can
    /// be put on.
    var accounts: [StatusAccount]?
    /// With ?ids=1, from a Mac that says: the models a chat can be put on —
    /// the ones its own picker offers, and whatever a chat is on now.
    var models: [StatusModel]?

    func project(named name: String) -> StatusProject? {
        projects.first { $0.name == name }
    }

    /// The project a chat is in: its lead, or one of its team.
    func project(holding chat: String) -> StatusProject? {
        projects.first { $0.lead?.id == chat || $0.team.contains { $0.id == chat } }
    }

    /// Every chat at work, project by project in the report's order: each
    /// named for the home's "Working now" — a lead by its project, a
    /// teammate by its project and its own name.
    var working: [(id: String?, title: String, chat: StatusChat)] {
        projects.flatMap { project in
            ([project.lead].compactMap { $0 } + project.team)
                .filter { $0.state == .working }
                .map { chat in
                    let title = chat.role == .lead ? project.name : chat.name
                    var shown = chat
                    shown.name = chat.role == .lead ? project.name : "\(project.name) · \(chat.name)"
                    return (id: chat.id, title: title, chat: shown)
                }
        }
    }

    /// A chat, by its id.
    func chat(_ id: String) -> StatusChat? {
        guard let project = project(holding: id) else { return nil }
        return project.lead?.id == id ? project.lead : project.team.first { $0.id == id }
    }

    /// The model a chat runs on, when the Mac lists it.
    func model(of chat: String) -> StatusModel? {
        guard let id = self.chat(chat)?.model else { return nil }
        return models?.first { $0.id == id }
    }

    /// The models by who serves them, each lot in the Mac's order, the lots
    /// in the order their first model comes.
    var modelGroups: [(provider: String, local: Bool, models: [StatusModel])] {
        var groups: [(provider: String, local: Bool, models: [StatusModel])] = []
        for model in models ?? [] {
            if let at = groups.firstIndex(where: { $0.provider == model.provider }) {
                groups[at].models.append(model)
            } else {
                groups.append((model.provider, model.local == true, [model]))
            }
        }
        return groups
    }

    /// An account's limits, when the Mac has a reading of them. When an
    /// account reports multiple quota pools, returns the fullest one.
    func usage(of account: String) -> StatusUsage? {
        let matches = usage?.filter { $0.account == account } ?? []
        return matches.max { ($0.fullest?.percent ?? -1) < ($1.fullest?.percent ?? -1) }
    }

    func needs(of project: String) -> [StatusNeed] {
        needsYou.filter { $0.project == project }
    }
}

extension StatusReport {
    /// ruri writes its times as JavaScript does — ISO 8601, milliseconds
    /// and all — which JSONDecoder's own .iso8601 won't read.
    static func decoder() -> JSONDecoder {
        let decoder = JSONDecoder()
        decoder.dateDecodingStrategy = .custom { decoder in
            let text = try decoder.singleValueContainer().decode(String.self)
            if let date = try? Date.ISO8601FormatStyle(includingFractionalSeconds: true).parse(text) {
                return date
            }
            if let date = try? Date.ISO8601FormatStyle().parse(text) { return date }
            throw DecodingError.dataCorrupted(
                .init(codingPath: decoder.codingPath, debugDescription: "not an ISO 8601 date: \(text)")
            )
        }
        return decoder
    }

    static func encoder() -> JSONEncoder {
        let encoder = JSONEncoder()
        encoder.dateEncodingStrategy = .iso8601
        return encoder
    }
}
