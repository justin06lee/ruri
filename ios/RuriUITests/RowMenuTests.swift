import XCTest

/// A row on the home screen held down, and what its menu does to it. Needs
/// no Mac: the app opens on made-up projects (Views/Samples.swift). Given a
/// pairing link (RURI_PAIR_LINK, ios/demo/scratch-server.ts) it does the
/// same to a real ruri's.
final class RowMenuTests: XCTestCase {
    @MainActor
    func testAProjectIsRenamedStarredHiddenAndRemoved() throws {
        let app = launch()
        let atlas = app.buttons["project.atlas"]
        hold(app, atlas)
        XCTAssertTrue(app.buttons["Rename"].waitForExistence(timeout: 5), "its menu")
        pause(1)
        shoot("1 a project's menu")
        app.buttons["Rename"].tap()
        type(app, over: "atlas", "maps")
        shoot("2 renamed")
        app.alerts.buttons["Rename"].tap()
        let maps = app.buttons["project.maps"]
        XCTAssertTrue(maps.waitForExistence(timeout: 5), "under its new name")

        hold(app, maps)
        let unstar = app.buttons["Unstar"]
        if unstar.waitForExistence(timeout: 2) { unstar.tap() } else { app.buttons["Star"].tap() }
        pause(1)

        hold(app, maps)
        app.buttons["Hide"].tap()
        XCTAssertTrue(gone(maps), "tucked away")
        let fold = app.buttons["hidden"]
        reach(app, fold)
        fold.tap()
        XCTAssertTrue(app.buttons["Unhide maps"].waitForExistence(timeout: 5), "with the hidden ones")
        app.swipeUp()
        pause(1)
        shoot("3 the hidden ones")

        let garden = app.buttons["project.garden"]
        reach(app, garden)
        hold(app, garden)
        app.buttons["Remove"].tap()
        XCTAssertTrue(app.alerts.buttons["Remove"].waitForExistence(timeout: 5), "asks first")
        pause(1)
        shoot("4 asks before removing")
        app.alerts.buttons["Cancel"].tap()
        XCTAssertTrue(garden.exists, "kept")
        hold(app, garden)
        app.buttons["Remove"].tap()
        app.alerts.buttons["Remove"].tap()
        XCTAssertTrue(gone(garden), "removed")
    }

    @MainActor
    func testAFolderIsMadeRenamedAndRemoved() throws {
        let app = launch()
        let garden = app.buttons["project.garden"]
        reach(app, garden)
        hold(app, garden)
        app.buttons["New Folder"].tap()
        type(app, over: "", "Outdoors")
        app.alerts.buttons["Create"].tap()
        let folder = app.buttons["folder.Outdoors"]
        XCTAssertTrue(folder.waitForExistence(timeout: 5), "a folder around it")
        XCTAssertTrue(garden.exists)
        pause(1)
        shoot("1 a folder around it")

        hold(app, folder)
        XCTAssertTrue(app.buttons["New Folder Inside"].waitForExistence(timeout: 5))
        pause(1)
        shoot("2 a folder's menu")
        app.buttons["Rename"].tap()
        type(app, over: "Outdoors", "Outside")
        app.alerts.buttons["Rename"].tap()
        let renamed = app.buttons["folder.Outside"]
        XCTAssertTrue(renamed.waitForExistence(timeout: 5))
        hold(app, renamed)
        app.buttons["Remove Folder"].tap()
        app.alerts.buttons["Remove"].tap()
        XCTAssertTrue(gone(renamed), "the folder is gone")
        XCTAssertTrue(garden.exists, "what was in it isn't")

        // a tap still opens, and the handle still lifts nothing by itself
        garden.tap()
        // (on its team, or straight on the chat of one that has none)
        let opened = app.staticTexts["Team"].waitForExistence(timeout: 5) || app.buttons["chat.send"].exists
        XCTAssertTrue(opened, "a tap opens it")
    }

    @MainActor
    private func launch() -> XCUIApplication {
        let app = XCUIApplication()
        if let text = ProcessInfo.processInfo.environment["RURI_PAIR_LINK"], let link = URL(string: text) {
            app.launch()
            app.open(link)
            let springboard = XCUIApplication(bundleIdentifier: "com.apple.springboard")
            if springboard.buttons["Open"].waitForExistence(timeout: 3) { springboard.buttons["Open"].tap() }
        } else {
            app.launchEnvironment["RURI_TEST_SCREEN"] = "home"
            app.launch()
        }
        XCTAssertTrue(app.buttons["project.atlas"].waitForExistence(timeout: 15))
        reach(app, app.buttons["project.atlas"])
        return app
    }

    /// Scrolled to where a finger can hold it, clear of the screen's foot.
    @MainActor
    private func reach(_ app: XCUIApplication, _ element: XCUIElement) {
        for _ in 0..<6 {
            guard element.exists else { app.swipeUp(velocity: .slow); continue }
            if element.frame.maxY > app.frame.maxY - 60 { app.swipeUp(velocity: .slow) }
            else if element.frame.minY < 70 { app.swipeDown(velocity: .slow) }
            else { return }
        }
    }

    @MainActor
    private func hold(_ app: XCUIApplication, _ element: XCUIElement) {
        // on its name: the right edge is the handle's
        element.coordinate(withNormalizedOffset: CGVector(dx: 0.3, dy: 0.5)).press(forDuration: 1)
    }

    @MainActor
    private func type(_ app: XCUIApplication, over old: String, _ name: String) {
        let field = app.alerts.textFields.firstMatch
        XCTAssertTrue(field.waitForExistence(timeout: 5), "a name to type")
        pause(0.6)
        field.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: old.count) + name)
    }

    @MainActor
    private func gone(_ element: XCUIElement) -> Bool { element.waitForNonExistence(timeout: 5) }

    private func pause(_ seconds: TimeInterval) { Thread.sleep(forTimeInterval: seconds) }

    @MainActor
    private func shoot(_ name: String) {
        let shot = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        shot.name = name
        shot.lifetime = .keepAlways
        add(shot)
    }
}
