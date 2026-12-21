import Foundation
import Testing

@testable import Ruri

struct PredictionTests {
    @Test func staysOnChatComputerUnlessExplicitlyRouted() {
        func source(_ choice: String, _ available: Bool) -> String? {
            PredictionSource.resolve(choice, chat: "pc", available: available, paired: ["pc", "mac"], network: 1)?.device
        }
        #expect(source("off", true) == nil)
        #expect(source("chat", false) == nil)
        #expect(source("chat", true) == "pc")
        #expect(source("mac", false) == "mac")
        #expect(source("gone", true) == nil)
    }

    @Test func clipsAndFiltersContext() {
        func item(_ kind: ChatItem.Kind, _ text: String, pending: Bool = false, from: String? = nil) -> ChatItem {
            ChatItem(id: UUID().uuidString, kind: kind, text: text, from: from, at: .now, pending: pending)
        }
        let turns = Prediction.turns([
            item(.user, "old"), item(.user, " fix "), item(.steps, "tool"), item(.assistant, "earlier"),
            item(.assistant, "head" + String(repeating: "한", count: 6000) + "tail"),
            item(.assistant, "unfinished", pending: true), item(.user, "agent", from: "agent")
        ])
        #expect(turns.first == ["user", "fix"])
        #expect(turns.last?.first == "assistant")
        #expect(turns.last?.last?.count == 5505)
        #expect(turns.last?.last?.hasPrefix("head") == true)
        #expect(turns.last?.last?.hasSuffix("tail") == true)
    }

    @Test func consumesMatchingInputOnly() {
        func request(_ draft: String, repo: String = "app") -> Prediction {
            Prediction(source: .init(device: "mac", network: 0),
                       request: .init(repo: repo, turns: [], draft: draft, gated: false))
        }
        let suggestion = Prediction.Suggestion(prediction: request(""), ghost: "한글 👩‍💻 test")
        #expect(suggestion.remaining(for: request("한글")) == " 👩‍💻 test")
        #expect(suggestion.remaining(for: request("한글", repo: "different")) == "")
        #expect(suggestion.remaining(for: request("no")) == "")
        #expect(suggestion.remaining(for: nil) == "")
        #expect(Prediction.word(" 👩‍💻 test") == " 👩‍💻")
    }
}

// Optional integration run against Wails' isolated prediction fixture.
struct PredictionLineTests {
    @MainActor @Test func streamsFromPairedMac() async throws {
        guard let text = ProcessInfo.processInfo.environment["RURI_PREDICTION_LINK"] else { return }
        let link = try PairingLink(parsing: text)
        let (mac, key) = try await MacClient.pair(link, deviceName: "prediction test")
        let client = MacClient(fingerprint: mac.fingerprint, key: key)
        let address = try #require(mac.lastAddress)
        let status = try await client.status(at: address, port: mac.port)
        #expect(status.predict == true)
        for draft in ["", "make it work"] {
            var frames: [String] = []
            let ask = Prediction.Request(repo: "fixture", turns: [["assistant", "Which platform?"]], draft: draft, gated: false)
            try await client.predict(ask, at: address, port: mac.port) { frames.append($0) }
            #expect(frames.count > 1)
            #expect(frames.last?.isEmpty == false)
            print("Verified paired prediction stream for \(draft.count) characters with \(frames.count) frames")
        }
    }
}
