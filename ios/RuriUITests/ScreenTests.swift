import XCTest

/// The computer menu on home lists the shown computer's screens — its own
/// and each desk an agent has running — and one picked opens full screen,
/// closed again with Done. Needs no Mac (Views/MadeScreens.swift): with
/// nothing to reach, the screen says so instead of showing.
final class ScreenTests: XCTestCase {
    @MainActor
    func testScreensOpenFromTheComputerMenu() throws {
        let app = XCUIApplication()
        app.launchEnvironment["RURI_TEST_SCREEN"] = "home"
        app.launch()

        let menu = app.buttons["home.status"]
        XCTAssertTrue(menu.waitForExistence(timeout: 15), "the computer menu")
        menu.tap()
        let own = app.buttons["Justin's MacBook Pro's Screen"]
        XCTAssertTrue(own.waitForExistence(timeout: 5), "the computer's own screen")
        XCTAssertTrue(app.buttons["lighthouse on tenet"].exists, "an agent's desk")
        let shot = XCTAttachment(screenshot: app.screenshot())
        shot.name = "screens-menu"
        shot.lifetime = .keepAlways
        add(shot)

        own.tap()
        let title = app.descendants(matching: .any)["screen.title"]
        XCTAssertTrue(title.waitForExistence(timeout: 5), "opened, its name over it")
        XCTAssertTrue(app.staticTexts["screen.problem"].waitForExistence(timeout: 5), "says it couldn't show it")
        let opened = XCTAttachment(screenshot: app.screenshot())
        opened.name = "screen-unreachable"
        opened.lifetime = .keepAlways
        add(opened)
        app.buttons["screen.done"].tap()
        XCTAssertTrue(menu.waitForExistence(timeout: 5), "back home")
        XCTAssertFalse(title.exists, "closed")
    }
}
