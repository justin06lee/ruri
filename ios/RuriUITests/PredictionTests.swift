import XCTest

final class PredictionTests: XCTestCase {
    @MainActor
    func testSuggestionIsSeparateUntilAccepted() {
        let app = XCUIApplication()
        app.launchEnvironment["RURI_TEST_SCREEN"] = "chat-prediction"
        app.launch()
        let field = app.textViews["chat.field"]
        let all = app.buttons["prediction.all"]
        XCTAssertTrue(all.waitForExistence(timeout: 12))
        XCTAssertFalse((field.value as? String ?? "").contains("Show me"))
        field.tap()
        field.typeText("Sh")
        XCTAssertEqual(field.value as? String, "Sh")
        app.buttons["prediction.word"].tap()
        XCTAssertEqual(field.value as? String, "Show")
        let shot = XCTAttachment(screenshot: app.screenshot())
        shot.name = "suggestion"
        shot.lifetime = .keepAlways
        add(shot)
        all.tap()
        XCTAssertEqual(field.value as? String, "Show me which ports I can close")
        XCTAssertTrue(all.waitForNonExistence(timeout: 3))
    }

    @MainActor
    func testSettings() {
        let app = XCUIApplication()
        app.launchEnvironment["RURI_TEST_SCREEN"] = "prediction-settings"
        app.launch()
        XCTAssertTrue(app.switches["Only when sure"].firstMatch.waitForExistence(timeout: 10))
        let shot = XCTAttachment(screenshot: app.screenshot())
        shot.name = "settings"
        shot.lifetime = .keepAlways
        add(shot)
    }
}
