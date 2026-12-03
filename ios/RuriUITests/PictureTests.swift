import XCTest

/// A picture in a conversation opens when tapped, whole and over the
/// screen, and is put away by a drag down. Needs no Mac: the app opens on a
/// made-up chat that shows some (Views/MadeScreens.swift).
final class PictureTests: XCTestCase {
    @MainActor
    func testATappedPictureOpensAndADragDownClosesIt() throws {
        let app = XCUIApplication()
        app.launchEnvironment["RURI_TEST_SCREEN"] = "chat-pictures"
        app.launch()

        let pictures = app.descendants(matching: .any).matching(identifier: "chat.attachment")
        XCTAssertTrue(pictures.firstMatch.waitForExistence(timeout: 15), "the conversation's pictures")
        XCTAssertEqual(pictures.count, 3, "a prompt's picture, a reply's, and a GIF")
        pause(1)
        shoot("1 the conversation")
        let viewer = app.descendants(matching: .any)["picture.viewer"]

        // one opens, and a slow drag down — no flick — puts it away
        open(pictures.element(boundBy: 0), viewer)
        shoot("2 open")
        drag(viewer, from: 0.45, to: 0.75, hold: 2)
        XCTAssertTrue(viewer.waitForNonExistence(timeout: 5), "dragged down, it closes")
        XCTAssertTrue(app.buttons["chat.send"].isHittable, "back in the conversation")

        // a short drag is no goodbye: it settles back
        open(pictures.element(boundBy: 1), viewer)
        drag(viewer, from: 0.5, to: 0.55, hold: 0.5)
        pause(1)
        XCTAssertTrue(viewer.exists, "a nudge leaves it open")

        // zoomed in, a drag moves about the picture rather than closing it
        viewer.doubleTap()
        pause(1)
        shoot("3 zoomed")
        drag(viewer, from: 0.45, to: 0.75, hold: 0.5)
        pause(1)
        XCTAssertTrue(viewer.exists, "zoomed, a drag pans")
        viewer.doubleTap()
        pause(1)
        drag(viewer, from: 0.45, to: 0.75, hold: 0)
        XCTAssertTrue(viewer.waitForNonExistence(timeout: 5), "back at its own size, a drag down closes it")

        // and its button closes it
        open(pictures.element(boundBy: 2), viewer)
        shoot("4 a gif open")
        app.buttons["picture.close"].tap()
        XCTAssertTrue(viewer.waitForNonExistence(timeout: 5), "closed by its button")
        XCTAssertTrue(app.buttons["chat.send"].isHittable, "back in the conversation")
    }

    @MainActor
    private func open(_ picture: XCUIElement, _ viewer: XCUIElement) {
        // low on it: the top of a tall one can sit under the bar
        picture.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.8)).tap()
        XCTAssertTrue(viewer.waitForExistence(timeout: 10), "the picture opens")
        pause(1)
    }

    /// A finger put down on it, moved down the screen at a walk, and held
    /// there before it lifts.
    @MainActor
    private func drag(_ element: XCUIElement, from: CGFloat, to: CGFloat, hold: TimeInterval) {
        let start = element.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: from))
        let end = element.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: to))
        start.press(forDuration: 0.1, thenDragTo: end, withVelocity: .slow, thenHoldForDuration: hold)
    }

    private func pause(_ seconds: TimeInterval) {
        Thread.sleep(forTimeInterval: seconds)
    }

    @MainActor
    private func shoot(_ name: String) {
        let shot = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        shot.name = name
        shot.lifetime = .keepAlways
        add(shot)
    }
}
