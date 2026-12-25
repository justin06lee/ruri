import XCTest

/// Scrolling back through a conversation of thousands of things said, as
/// hard as a thumb can: the app stays up, answers, and keeps the place
/// being read. Needs no Mac (Views/MadeLongChat.swift).
final class LongChatTests: XCTestCase {
    /// Back through hundreds of messages without a stop, a page landing
    /// under a moving thumb every few flings.
    @MainActor
    func testFlingingBackThroughALongChatHoldsUp() throws {
        let app = launch()
        let given = ProcessInfo.processInfo.environment
        let flings = Int(given["RURI_TEST_FLINGS"] ?? "") ?? 14
        for at in 1...flings {
            fling(app)
            XCTAssertEqual(app.state, .runningForeground, "still up after \(at) flings")
            guard app.state == .runningForeground else { return }
        }
        Thread.sleep(forTimeInterval: 1.5)
        shoot("far back")
        let end = probe(app)
        XCTAssertGreaterThan(end["held"] ?? 0, 150, "what was said before was fetched")
        XCTAssertLessThan(end["peak"] ?? .max, 500, "megabytes held, however far back")
        // stuck at the top of what it had: what flinging back used to end in
        XCTAssertGreaterThan(end["above"] ?? 0, 300, "there is more over what is being read")
    }

    /// Reading back while a reply is written: nothing moves until asked to,
    /// and then the latest is in view and followed.
    @MainActor
    func testReadingBackWhileAReplyIsWrittenKeepsThePlace() throws {
        let app = launch(["RURI_TEST_LIVE": "1"])
        fling(app)
        fling(app)
        Thread.sleep(forTimeInterval: 2)
        let before = probe(app)
        shoot("reading back")
        Thread.sleep(forTimeInterval: 5)
        let after = probe(app)
        shoot("still reading it")
        XCTAssertEqual(before["jumps"], after["jumps"], "what is being read stays put")
        XCTAssertEqual(before["above"], after["above"], "and so does what is over it")

        for _ in 0..<4 { fling(app) }
        app.buttons["chat.latest"].tap()
        Thread.sleep(forTimeInterval: 2)
        XCTAssertFalse(app.buttons["chat.latest"].exists, "back at the latest")
        shoot("back at the latest")
        Thread.sleep(forTimeInterval: 3)
        XCTAssertFalse(app.buttons["chat.latest"].exists, "and following it")
        XCTAssertLessThan(probe(app)["below"] ?? .max, 60, "at its end")
    }

    /// A reply with thousands of pictures and a run of thousands of steps
    /// show their last few, and more on a tap.
    @MainActor
    func testThousandsOfPicturesAndStepsShowTheLastFew() throws {
        let app = launch()
        let pictures = app.buttons["2,994 earlier pictures"]
        back(app, to: pictures)
        shoot("the last few pictures")
        pictures.tap()
        XCTAssertTrue(app.buttons["2,984 earlier pictures"].waitForExistence(timeout: 5), "ten more on a tap")

        let steps = app.buttons["8000 steps"]
        back(app, to: steps)
        steps.tap()
        let more = app.buttons["7,970 earlier steps"]
        XCTAssertTrue(more.waitForExistence(timeout: 5))
        Thread.sleep(forTimeInterval: 1)
        shoot("the steps open")
        more.tap()
        XCTAssertTrue(app.buttons["7,870 earlier steps"].waitForExistence(timeout: 5), "a hundred more on a tap")
        XCTAssertLessThan(probe(app)["peak"] ?? .max, 500, "megabytes held")
    }

    @MainActor
    private func launch(_ more: [String: String] = [:]) -> XCUIApplication {
        let app = XCUIApplication()
        let given = ProcessInfo.processInfo.environment
        app.launchEnvironment["RURI_TEST_SCREEN"] = "chat-long"
        for name in ["RURI_TEST_CHAT", "RURI_TEST_PROBE"] { app.launchEnvironment[name] = given[name] }
        app.launchEnvironment.merge(more) { $1 }
        app.launch()
        XCTAssertTrue(app.staticTexts["probe"].waitForExistence(timeout: 15))
        Thread.sleep(forTimeInterval: 1.5)
        return app
    }

    @MainActor
    private func fling(_ app: XCUIApplication) {
        let screen = app.coordinate(withNormalizedOffset: .zero)
        screen.withOffset(CGVector(dx: 200, dy: 220)).press(
            forDuration: 0.01, thenDragTo: screen.withOffset(CGVector(dx: 200, dy: 640)),
            withVelocity: XCUIGestureVelocity(4_000), thenHoldForDuration: 0)
    }

    /// Back a little at a time until something can be tapped.
    @MainActor
    private func back(_ app: XCUIApplication, to found: XCUIElement) {
        let screen = app.coordinate(withNormalizedOffset: .zero)
        for _ in 0..<20 where !(found.exists && found.frame.minY > 160) {
            screen.withOffset(CGVector(dx: 200, dy: 220)).press(
                forDuration: 0.02, thenDragTo: screen.withOffset(CGVector(dx: 200, dy: 640)),
                withVelocity: XCUIGestureVelocity(1_200), thenHoldForDuration: 0.1)
        }
        XCTAssertTrue(found.exists && found.isHittable, "\(found) is in view")
    }

    /// What the screen says of itself: `held=150 jumps=0 …`.
    @MainActor
    private func probe(_ app: XCUIApplication) -> [String: Int] {
        var read: [String: Int] = [:]
        for word in app.staticTexts["probe"].label.split(separator: " ") {
            let pair = word.split(separator: "=")
            if pair.count == 2 { read[String(pair[0])] = Int(pair[1]) }
        }
        return read
    }

    @MainActor
    private func shoot(_ name: String) {
        let shot = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        shot.name = name
        shot.lifetime = .keepAlways
        add(shot)
    }
}
