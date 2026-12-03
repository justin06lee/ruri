import XCTest

/// A picture in a conversation opens when tapped. Needs no Mac: the app
/// opens on a made-up chat that shows some (Views/MadeScreens.swift).
final class PictureTests: XCTestCase {
    @MainActor
    func testATappedPictureOpens() throws {
        let app = XCUIApplication()
        app.launchEnvironment["RURI_TEST_SCREEN"] = "chat-pictures"
        app.launch()

        let pictures = app.descendants(matching: .any).matching(identifier: "chat.attachment")
        XCTAssertTrue(pictures.firstMatch.waitForExistence(timeout: 15), "the conversation's pictures")
        XCTAssertEqual(pictures.count, 3, "a prompt's picture, a reply's, and a GIF")
        Thread.sleep(forTimeInterval: 1)
        shoot("1 the conversation")

        // each opens, whoever showed it
        for at in 0..<3 {
            let picture = pictures.element(boundBy: at)
            // low on it: the top of a tall one can sit under the bar
            picture.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.8)).tap()
            XCTAssertTrue(app.otherElements["QLPreviewControllerView"].waitForExistence(timeout: 10), "picture \(at + 1) opens")
            Thread.sleep(forTimeInterval: 1.5)
            shoot("2 picture \(at + 1) open")
            app.otherElements["QLPreviewControllerView"].swipeDown(velocity: .fast)
            XCTAssertTrue(app.buttons["chat.send"].waitForExistence(timeout: 5), "back in the conversation")
            Thread.sleep(forTimeInterval: 1)
        }
    }

    @MainActor
    private func shoot(_ name: String) {
        let shot = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        shot.name = name
        shot.lifetime = .keepAlways
        add(shot)
    }
}
