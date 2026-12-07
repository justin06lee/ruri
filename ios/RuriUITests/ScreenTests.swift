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
        XCTAssertTrue(app.navigationBars["Justin's MacBook Pro's Screen"].waitForExistence(timeout: 5), "opened")
        XCTAssertTrue(app.staticTexts["screen.problem"].waitForExistence(timeout: 5), "says it couldn't show it")
        app.buttons["screen.done"].tap()
        XCTAssertTrue(menu.waitForExistence(timeout: 5), "back home")
        XCTAssertFalse(app.navigationBars["Justin's MacBook Pro's Screen"].exists, "closed")
    }
}
