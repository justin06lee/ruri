import Foundation

/// Why the Mac couldn't be read.
enum MacError: Error, Equatable {
    /// Nothing answered: the Mac is asleep, or off every network the phone
    /// is on.
    case unreachable
    /// The Mac answered, but no longer knows this phone's key.
    case notPaired
    /// The door refused, in its own words.
    case refused(String)
    /// The Mac's ruri says things this app can't read.
    case newer
    /// The Mac's ruri can't pair a phone yet.
    case outdated
    /// This phone's key reads the status only: it was paired before phones
    /// could see and send chats.
    case readOnly
    /// The chat isn't open on the Mac anymore.
    case noChat
}

/// One Mac's door — its sharing port — over a line pinned to its
/// certificate, showing the phone's key. It reads only what a phone's key
/// may: the Mac's hello, its status and the status's live stream.
final class MacClient: Sendable {
    /// What the live status sends.
    enum Live: Sendable {
        /// The picture changed.
        case report(StatusReport)
        /// The line is still open: nothing changed.
        case heard
    }

    let fingerprint: String
    private let key: String?
    /// One-off requests: the status, a prompt sent, a pairing. Each sets its
    /// own timeout; the session's is never the shorter.
    private let session: URLSession
    /// Finding the Mac: patient, since a tailnet path that has been idle can
    /// take many seconds to come up, and it waits out a network still
    /// coming up rather than failing at once.
    private let finder: URLSession
    /// The live streams. The Mac speaks at least every 25s; the request
    /// timeout here is how long silence may last, so it is the stream's.
    private let streams: URLSession
    /// Asked by every task as well as every session (Pinning.swift).
    private let pinned: PinnedDelegate

    /// How long the first try at an address may take to answer the hello,
    /// and each try after it.
    static let findTimeout: TimeInterval = 20
    static let retryTimeout: TimeInterval = 12
    /// How many more times a tailnet address is tried before the Mac is
    /// called asleep or offline.
    static let tailnetRetries = 2
    /// Silence on a live stream, in seconds, before it is a line gone dead.
    static let streamSilence: TimeInterval = 40

    init(fingerprint: String, key: String?) {
        self.fingerprint = fingerprint
        self.key = key
        pinned = PinnedDelegate(fingerprint: fingerprint)
        session = Self.makeSession(pinned, timeout: 20, waits: false)
        finder = Self.makeSession(pinned, timeout: Self.findTimeout, waits: true, resource: Self.findTimeout + 5)
        streams = Self.makeSession(pinned, timeout: Self.streamSilence, waits: false)
    }

    private static func makeSession(
        _ pinned: PinnedDelegate, timeout: TimeInterval, waits: Bool, resource: TimeInterval? = nil
    ) -> URLSession {
        let config = URLSessionConfiguration.ephemeral
        config.timeoutIntervalForRequest = timeout
        if let resource { config.timeoutIntervalForResource = resource }
        config.waitsForConnectivity = waits
        config.httpShouldSetCookies = false
        config.httpCookieAcceptPolicy = .never
        config.requestCachePolicy = .reloadIgnoringLocalCacheData
        return URLSession(
            configuration: config,
            delegate: pinned,
            delegateQueue: nil
        )
    }

    deinit {
        session.invalidateAndCancel()
        finder.invalidateAndCancel()
        streams.invalidateAndCancel()
    }

    /// An address on a tailnet: Tailscale's 100.64.0.0/10, its IPv6 range,
    /// or a MagicDNS name.
    static func isTailnet(_ address: String) -> Bool {
        let host = address.lowercased()
        if host.hasSuffix(".ts.net") || host.hasPrefix("fd7a:115c:a1e0:") { return true }
        let parts = host.split(separator: ".").compactMap { Int($0) }
        return parts.count == 4 && parts[0] == 100 && (64...127).contains(parts[1])
    }

    /// An address and port as an https URL: names and IPv4 as they are,
    /// IPv6 in brackets. A path the Mac handed over with its query on
    /// (`/readfile?p=%2Ftmp%2Fa.gif`) keeps it as a query, as the Mac
    /// encoded it — set as a plain path, its `?` went as `%3F`, and the
    /// Mac was asked for a file of that whole name.
    static func url(_ address: String, port: Int, path: String) -> URL? {
        var parts = URLComponents()
        parts.scheme = "https"
        if address.contains(":") {
            parts.percentEncodedHost = "[\(address)]"
        } else {
            parts.host = address
        }
        parts.port = port
        if let mark = path.firstIndex(of: "?") {
            parts.path = String(path[..<mark])
            parts.percentEncodedQuery = String(path[path.index(after: mark)...])
        } else {
            parts.path = path
        }
        return parts.url
    }

    private func request(
        _ address: String, port: Int, path: String, query: [URLQueryItem] = [], timeout: TimeInterval
    ) throws -> URLRequest {
        guard var url = Self.url(address, port: port, path: path) else { throw MacError.unreachable }
        if !query.isEmpty { url.append(queryItems: query) }
        var request = URLRequest(url: url, timeoutInterval: timeout)
        if let key { request.setValue(key, forHTTPHeaderField: "x-ruri-token") }
        return request
    }

    private static func check(_ response: URLResponse) throws {
        switch (response as? HTTPURLResponse)?.statusCode {
        case 200: return
        case 401, 403: throw MacError.notPaired
        default: throw MacError.unreachable
        }
    }

    /// The first of `addresses` to answer `attempt`, the rest let go. If none
    /// does, the most telling reason: the Mac's own words over silence.
    static func race<T: Sendable>(
        _ addresses: [String],
        _ attempt: @escaping @Sendable (String) async throws -> T
    ) async throws -> (address: String, value: T) {
        let won = await withTaskGroup(of: (String, Result<T, any Error>).self) { group in
            for address in addresses {
                group.addTask {
                    do { return (address, .success(try await attempt(address))) } catch {
                        return (address, .failure(error))
                    }
                }
            }
            var reason: any Error = MacError.unreachable
            for await (address, result) in group {
                switch result {
                case .success(let value):
                    group.cancelAll()
                    return Result<(String, T), any Error>.success((address, value))
                case .failure(let error as MacError) where error != .unreachable:
                    reason = error
                case .failure:
                    continue
                }
            }
            return .failure(reason)
        }
        let (address, value) = try won.get()
        return (address, value)
    }

    /// Where the Mac answers now, of `addresses`, and what it says of itself.
    /// With a key, only a hello that knows it counts. A tailnet address that
    /// doesn't answer is tried again — a cold path often answers the second
    /// time — before the Mac is called unreachable.
    func find(_ addresses: [String], port: Int) async throws -> (address: String, value: Hello) {
        try await Self.race(addresses) { address in
            let tries = Self.isTailnet(address) ? 1 + Self.tailnetRetries : 1
            var reason: any Error = MacError.unreachable
            for attempt in 0..<tries {
                if attempt > 0 { try await Task.sleep(for: .seconds(attempt)) }
                do {
                    return try await self.hello(at: address, port: port, timeout: attempt == 0 ? Self.findTimeout : Self.retryTimeout)
                } catch let error as MacError where error != .unreachable {
                    // the Mac answered: trying again won't change its words
                    throw error
                } catch {
                    if Task.isCancelled { throw CancellationError() }
                    reason = error
                }
            }
            throw reason
        }
    }

    private func hello(at address: String, port: Int, timeout: TimeInterval) async throws -> Hello {
        let (data, response) = try await finder.data(
            for: request(address, port: port, path: "/remote/hello", timeout: timeout), delegate: pinned
        )
        guard (response as? HTTPURLResponse)?.statusCode == 200,
              let hello = try? JSONDecoder().decode(Hello.self, from: data),
              hello.service == "ruri"
        else { throw MacError.unreachable }
        if key != nil, !hello.paired { throw MacError.notPaired }
        return hello
    }

    /// The status with each chat's id, which its conversation is read by.
    private static let ids = [URLQueryItem(name: "ids", value: "1")]

    /// The same pinned session and device key as chat. Reading in the caller's
    /// task lets URLSession cancel the request when the draft changes.
    func predict(_ body: Prediction.Request, at address: String, port: Int,
                 update: @MainActor @Sendable (String) -> Void) async throws {
        struct Frame: Decodable { let ghost: String; let done: Bool }
        var request = try request(address, port: port, path: "/predict", timeout: 15)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue("text/event-stream", forHTTPHeaderField: "Accept")
        request.httpBody = try JSONEncoder().encode(body)
        let (bytes, response) = try await session.bytes(for: request, delegate: pinned)
        try Self.check(response)
        var stream = EventStream()
        let decoder = JSONDecoder()
        for try await byte in bytes {
            guard case .event(let event) = stream.feed(byte) else { continue }
            let frame = try decoder.decode(Frame.self, from: Data(event.data.utf8))
            try Task.checkCancellation()
            await update(frame.ghost)
            if frame.done { return }
        }
        throw MacError.unreachable
    }

    /// Every project's state, once.
    func status(at address: String, port: Int) async throws -> StatusReport {
        let (data, response) = try await session.data(
            for: request(address, port: port, path: "/status", query: Self.ids, timeout: 10), delegate: pinned
        )
        try Self.check(response)
        do {
            return try StatusReport.decoder().decode(StatusReport.self, from: data)
        } catch {
            throw MacError.newer
        }
    }

    /// Every project's state as it changes: a report on connecting, another
    /// whenever the picture changes, word that the line is open between.
    /// Ends when the Mac closes the line; throws when it is lost.
    func live(at address: String, port: Int) -> AsyncThrowingStream<Live, any Error> {
        AsyncThrowingStream { continuation in
            let task = Task {
                do {
                    // the Mac says something at least every 25s: 40s of silence
                    // is a line gone dead, given up so it can be opened again
                    var request = try self.request(
                        address, port: port, path: "/status/live", query: Self.ids, timeout: Self.streamSilence
                    )
                    request.setValue("text/event-stream", forHTTPHeaderField: "accept")
                    let (bytes, response) = try await self.streams.bytes(for: request, delegate: self.pinned)
                    try Self.check(response)
                    let decoder = StatusReport.decoder()
                    var stream = EventStream()
                    for try await byte in bytes {
                        switch stream.feed(byte) {
                        case .nothing:
                            continue
                        case .comment:
                            continuation.yield(.heard)
                        case .event(let event):
                            guard event.name == "status" else { continue }
                            guard let report = try? decoder.decode(StatusReport.self, from: Data(event.data.utf8))
                            else { throw MacError.newer }
                            continuation.yield(.report(report))
                        }
                    }
                    continuation.finish()
                } catch {
                    continuation.finish(throwing: error)
                }
            }
            continuation.onTermination = { _ in task.cancel() }
        }
    }

    /// What a chat's live line sends.
    enum ChatLive: Sendable {
        case frame(ChatFrame)
        /// The line is still open: nothing changed.
        case heard
    }

    /// A chat's answer, read: 403 here is a key that reads the status only,
    /// not one the Mac has forgotten.
    private static func checkChat(_ response: URLResponse) throws {
        switch (response as? HTTPURLResponse)?.statusCode {
        case 200: return
        case 401: throw MacError.notPaired
        case 403: throw MacError.readOnly
        case 404: throw MacError.noChat
        default: throw MacError.unreachable
        }
    }

    /// The things said in a chat just before one this phone holds: the rest
    /// of the conversation, a page at a time.
    func earlier(before item: String, chat: String, at address: String, port: Int) async throws -> EarlierPage {
        let query = [URLQueryItem(name: "id", value: chat), URLQueryItem(name: "before", value: item)]
        let (data, response) = try await session.data(
            for: request(address, port: port, path: "/chat/earlier", query: query, timeout: 30), delegate: pinned
        )
        // a ruri from before the phone could page back refuses the path
        if (response as? HTTPURLResponse)?.statusCode == 405 { throw MacError.outdated }
        try Self.checkChat(response)
        do {
            return try StatusReport.decoder().decode(EarlierPage.self, from: data)
        } catch {
            throw MacError.newer
        }
    }

    /// One thing a chat has running, opened: a script's command and what it
    /// has printed so far, or an agent's own side of the conversation.
    func running(_ key: String, chat: String, at address: String, port: Int) async throws -> RunningPage {
        let query = [URLQueryItem(name: "id", value: chat), URLQueryItem(name: "key", value: key)]
        let (data, response) = try await session.data(
            for: request(address, port: port, path: "/chat/running", query: query, timeout: 15), delegate: pinned
        )
        // a ruri from before the phone could look refuses the path
        if (response as? HTTPURLResponse)?.statusCode == 405 { throw MacError.outdated }
        try Self.checkChat(response)
        do {
            return try StatusReport.decoder().decode(RunningPage.self, from: data)
        } catch {
            throw MacError.newer
        }
    }

    /// A chat's conversation as it changes: the whole of it on connecting,
    /// then what changed. Ends when the Mac closes the line; throws when it
    /// is lost.
    func chatLive(_ chat: String, at address: String, port: Int) -> AsyncThrowingStream<ChatLive, any Error> {
        AsyncThrowingStream { continuation in
            let task = Task {
                do {
                    var request = try self.request(
                        address, port: port, path: "/chat/live",
                        query: [URLQueryItem(name: "id", value: chat)], timeout: Self.streamSilence
                    )
                    request.setValue("text/event-stream", forHTTPHeaderField: "accept")
                    let (bytes, response) = try await self.streams.bytes(for: request, delegate: self.pinned)
                    try Self.checkChat(response)
                    let decoder = StatusReport.decoder()
                    var stream = EventStream()
                    for try await byte in bytes {
                        switch stream.feed(byte) {
                        case .nothing:
                            continue
                        case .comment:
                            continuation.yield(.heard)
                        case .event(let event):
                            if event.name == "gone" { throw MacError.noChat }
                            guard event.name == "chat" else { continue }
                            guard let frame = try? decoder.decode(ChatFrame.self, from: Data(event.data.utf8))
                            else { throw MacError.newer }
                            continuation.yield(.frame(frame))
                        }
                    }
                    continuation.finish()
                } catch {
                    continuation.finish(throwing: error)
                }
            }
            continuation.onTermination = { _ in task.cancel() }
        }
    }

    /// Send a prompt into a chat, under the phone's own id for it: sent
    /// twice — after a dropped line — the Mac answers rather than runs it.
    func send(
        _ text: String, attachments: [Attachment] = [], now: Bool = false, to chat: String, id: String,
        at address: String, port: Int
    ) async throws -> SentAs {
        // files take as long as they take: this is silence, not the whole send
        var request = try request(address, port: port, path: "/chat/send", timeout: attachments.isEmpty ? 20 : 120)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "content-type")
        request.httpBody = try JSONEncoder().encode(
            SendBody(
                id: chat, text: text, clientId: id, attachments: attachments.isEmpty ? nil : attachments,
                now: now ? true : nil
            )
        )
        let (data, response) = try await session.data(for: request, delegate: pinned)
        try Self.checkChat(response)
        guard let answer = try? JSONDecoder().decode(SendAnswer.self, from: data) else { throw MacError.newer }
        return answer.as
    }

    /// A hand on a chat's queue: one prompt sent now or taken out, or a queue
    /// standing by sent on. False when there was nothing to do it to — the
    /// prompt had gone already.
    @discardableResult
    func queue(_ body: QueueBody, at address: String, port: Int) async throws -> Bool {
        try await act(body, to: "/chat/queue", at: address, port: port)
    }

    /// Arrange the sidebar, as a drag in the window does: every window sees
    /// it at once, and this phone with its next status.
    @discardableResult
    func sidebar(_ body: SidebarBody, at address: String, port: Int) async throws -> Bool {
        try await act(body, to: "/sidebar", at: address, port: port)
    }

    /// Put a project on an account, for that account's harness, as the
    /// account chip in the Mac's prompt box does.
    @discardableResult
    func account(_ account: String, project: String, at address: String, port: Int) async throws -> Bool {
        try await act(["id": project, "account": account], to: "/project/account", at: address, port: port)
    }

    /// Run one chat on an account of its own, or (no account) back on its
    /// project's, as the account chip in the Mac's prompt box does.
    @discardableResult
    func chatAccount(_ account: String?, provider: String, chat: String, at address: String, port: Int) async throws -> Bool {
        try await act(ChatAccountBody(id: chat, provider: provider, account: account), to: "/chat/account", at: address, port: port)
    }

    /// Put one chat on a model, tell it a reasoning level, or both, as the
    /// pickers in the Mac's prompt box do. False when the Mac wouldn't: a
    /// model it no longer lists, a level the model doesn't take.
    @discardableResult
    func chatModel(_ model: String?, effort: String?, chat: String, at address: String, port: Int) async throws -> Bool {
        try await act(ChatModelBody(id: chat, model: model, effort: effort), to: "/chat/model", at: address, port: port)
    }

    /// What is written in a chat's prompt box here: every window's box
    /// takes it.
    func draft(_ text: String, chat: String, at address: String, port: Int) async throws {
        try await act(["id": chat, "text": text], to: "/chat/draft", at: address, port: port)
    }

    /// Files clipped to a chat's prompt here, with their bytes: every
    /// window's box shows them. As long as a send's files take.
    func draft(add files: [Attachment], chat: String, at address: String, port: Int) async throws {
        try await act(DraftFilesBody(id: chat, add: files), to: "/chat/draft", at: address, port: port, timeout: 120)
    }

    /// Files taken off a chat's prompt here: they leave every window's box.
    func draft(remove ids: [String], chat: String, at address: String, port: Int) async throws {
        try await act(DraftFilesBody(id: chat, remove: ids), to: "/chat/draft", at: address, port: port)
    }

    /// Stop the turn a chat is running. Its queue stands by.
    func stop(_ chat: String, at address: String, port: Int) async throws {
        try await act(["id": chat], to: "/chat/stop", at: address, port: port)
    }

    /// Answer a card a chat waits at: allow or refuse it, answer its
    /// questions, or wave it away. The Mac says why when it won't take it.
    func answer(_ body: AnswerBody, at address: String, port: Int) async throws -> AnswerResult {
        var request = try request(address, port: port, path: "/chat/answer", timeout: 15)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "content-type")
        request.httpBody = try JSONEncoder().encode(body)
        let (data, response) = try await session.data(for: request, delegate: pinned)
        switch (response as? HTTPURLResponse)?.statusCode {
        case 200: return (try? JSONDecoder().decode(AnswerResult.self, from: data)) ?? AnswerResult(ok: true)
        case 401: throw MacError.notPaired
        // a ruri from before the phone could answer cards refuses the path
        case 403, 405: throw MacError.outdated
        case 404:
            let said = (try? JSONDecoder().decode(Refusal.self, from: data).error) ?? ""
            throw said == "no such chat" ? MacError.noChat : MacError.outdated
        default: throw MacError.unreachable
        }
    }

    /// A small POST about a chat, answered { ok }. A Mac whose ruri is from
    /// before the phone could do this refuses the path: outdated.
    @discardableResult
    private func act(
        _ body: some Encodable, to path: String, at address: String, port: Int, timeout: TimeInterval = 15
    ) async throws -> Bool {
        var request = try request(address, port: port, path: path, timeout: timeout)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "content-type")
        request.httpBody = try JSONEncoder().encode(body)
        let (data, response) = try await session.data(for: request, delegate: pinned)
        switch (response as? HTTPURLResponse)?.statusCode {
        case 200: return (try? JSONDecoder().decode(DoneAnswer.self, from: data).ok) ?? true
        case 401: throw MacError.notPaired
        // the door refuses a path it doesn't know for this key
        case 403, 405: throw MacError.outdated
        case 404:
            // the chat is gone — or, from a ruri before these routes, the path
            let said = (try? JSONDecoder().decode(Refusal.self, from: data).error) ?? ""
            throw said == "no such chat" ? MacError.noChat : MacError.outdated
        default: throw MacError.unreachable
        }
    }

    /// What there is to see on the Mac: its own screen, and the desks
    /// agents have running. A Mac whose ruri can't show them refuses.
    func screens(at address: String, port: Int) async throws -> DeskScreens {
        let (data, response) = try await session.data(
            for: request(address, port: port, path: "/desk/screens", timeout: 30), delegate: pinned
        )
        try Self.checkChat(response)
        do {
            return try JSONDecoder().decode(DeskScreens.self, from: data)
        } catch {
            throw MacError.newer
        }
    }

    /// A screen's page on the Mac, with this phone's key in its query: the
    /// door answers it with the key as a cookie, which the page's own loads
    /// and its stream carry after (server/sharing.ts). Only for a web view
    /// pinned as this client is (ScreenView).
    func screenPage(_ handle: String, at address: String, port: Int) -> URL? {
        guard let key, var url = Self.url(address, port: port, path: "/desk/view") else { return nil }
        url.append(queryItems: [
            URLQueryItem(name: "desk", value: handle),
            // as smooth as the Mac sends, no wider than a phone shows sharply
            URLQueryItem(name: "fps", value: "30"),
            URLQueryItem(name: "max_w", value: "1920"),
            URLQueryItem(name: "token", value: key),
        ])
        return url
    }

    /// A file a chat's prompt came with, from where the Mac serves it.
    func attachment(_ path: String, at address: String, port: Int) async throws -> Data {
        let request = try request(address, port: port, path: path, timeout: 60)
        let (data, response) = try await session.data(for: request, delegate: pinned)
        try Self.checkChat(response)
        return data
    }

    /// Hand the Mac this phone's push token, for the APNs `env` it is good
    /// for. The Mac takes the same token again as no news.
    func pushToken(_ token: String, env: String, at address: String, port: Int) async throws {
        try await post(["token": token, "env": env], to: "/phone/push", at: address, port: port)
    }

    /// The notification settings, and the quiet nights ahead.
    func pushSettings(_ body: PushSettingsBody, at address: String, port: Int) async throws {
        try await post(body, to: "/phone/push/settings", at: address, port: port)
    }

    private func post(_ body: some Encodable, to path: String, at address: String, port: Int) async throws {
        var request = try request(address, port: port, path: path, timeout: 20)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "content-type")
        request.httpBody = try JSONEncoder().encode(body)
        let (_, response) = try await session.data(for: request, delegate: pinned)
        switch (response as? HTTPURLResponse)?.statusCode {
        case 200: return
        case 401: throw MacError.notPaired
        case 403: throw MacError.readOnly
        // a ruri from before phones were sent notifications
        case 404: throw MacError.outdated
        default: throw MacError.unreachable
        }
    }

    /// Redeem a pairing code for this phone's key: find which of the code's
    /// addresses answers, over a line pinned to the code's fingerprint, then
    /// hand that one the ticket — once, since a ticket is good only once.
    static func pair(_ link: PairingLink, deviceName: String) async throws -> (mac: PairedMac, key: String) {
        let client = MacClient(fingerprint: link.fingerprint, key: nil)
        let (address, _) = try await client.find(link.addresses, port: link.port)
        var request = try client.request(address, port: link.port, path: "/pair/ticket", timeout: 15)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "content-type")
        request.httpBody = try JSONEncoder().encode(["ticket": link.ticket, "name": deviceName])
        let (data, response) = try await client.session.data(for: request, delegate: client.pinned)
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        guard status == 200 else {
            if let said = try? JSONDecoder().decode(Refusal.self, from: data).error, !said.isEmpty {
                throw MacError.refused(said)
            }
            throw status == 404 ? MacError.outdated : MacError.unreachable
        }
        guard let answer = try? JSONDecoder().decode(PairingAnswer.self, from: data),
              answer.fingerprint == link.fingerprint
        else { throw MacError.newer }
        let mac = PairedMac(
            name: answer.name,
            deviceId: answer.deviceId,
            addresses: answer.addresses.isEmpty ? link.addresses : answer.addresses,
            port: answer.port,
            fingerprint: answer.fingerprint,
            pairedAt: .now,
            lastAddress: address
        )
        return (mac, answer.key)
    }
}
