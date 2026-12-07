import Foundation

/// What there is to see on a computer, from GET /desk/screens
/// (shared/protocol.ts DeskScreens): its own screen, when its ruri carries
/// the screen helper, and every desk an agent has running.
struct DeskScreens: Codable, Hashable, Sendable {
    var computer: String
    var screen: Bool
    var desks: [AgentDesk]

    /// Whether there is anything to open at all.
    var any: Bool { screen || !desks.isEmpty }
}

/// A desk an agent is testing in (shared/protocol.ts AgentDesk).
struct AgentDesk: Codable, Hashable, Sendable, Identifiable {
    /// host/id: what the screen's page is asked for by.
    var handle: String
    var host: String
    var name: String
    var state: String
    var id: String { handle }
}

/// One screen to open: the computer's own, or an agent's desk.
struct ScreenRoute: Identifiable, Hashable {
    /// The computer's own screen, as the Mac names it (server/desks.ts LOCAL_DESK).
    static let own = "local/desktop"

    var handle: String
    var title: String
    var id: String { handle }
}
