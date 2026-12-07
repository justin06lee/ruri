import XCTest

/// A table in a reply: a cell whose words wrap makes its row taller, and
/// never runs into the row below. Needs no Mac (Views/MadeScreens.swift).
final class TableTests: XCTestCase {
    @MainActor
    func testWrappedCellsKeepToTheirRows() throws {
        let app = XCUIApplication()
        app.launchEnvironment["RURI_TEST_SCREEN"] = "chat-table"
        app.launch()

        let wrapped = app.staticTexts["ollama, the relevance search the pre-score uses"]
        XCTAssertTrue(wrapped.waitForExistence(timeout: 15), "the table's long cell")
        let below = app.staticTexts["7421"]
        let next = app.staticTexts["the architecture page you asked me to serve on the tailnet"]
        XCTAssertTrue(below.exists && next.exists, "the row under it")
        sleep(1)
        let shot = XCTAttachment(screenshot: app.screenshot())
        shot.name = "table"
        shot.lifetime = .keepAlways
        add(shot)

        // the long cell wraps: taller than one line of its neighbour
        XCTAssertGreaterThan(wrapped.frame.height, app.staticTexts["11434"].frame.height * 1.5, "it wraps")
        // and the next row starts below where it ends
        XCTAssertGreaterThanOrEqual(below.frame.minY, wrapped.frame.maxY, "the next row's port is below it")
        XCTAssertGreaterThanOrEqual(next.frame.minY, wrapped.frame.maxY, "the next row's words are below it")
    }
}
