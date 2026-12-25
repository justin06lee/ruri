import Foundation
import Testing
@testable import Ruri

/// Which rows of a conversation are laid out, and how the one being read is
/// kept where it is (Views/Place.swift).
struct PlaceTests {
    private let ids = (0..<100).map { "r\($0)" }

    @Test func aConversationOpensOnItsNewestFew() {
        #expect(Stretch().range(in: ids) == 84..<100)
        #expect(Stretch().range(in: Array(ids.prefix(3))) == 0..<3)
        #expect(Stretch().range(in: []) == 0..<0)
    }

    @Test func moreIsLaidOutAsTheReaderNearsTheTop() {
        let moved = Stretch().moved(in: ids, above: 900, below: 3_000, keep: nil)
        #expect(moved.range(in: ids) == 74..<100)
        // still at the conversation's end: what arrives is laid out too
        #expect(moved.range(in: ids + ["new"]) == 74..<101)
        // at its very start there is no more to lay out
        let start = Stretch(first: "r0", last: "r20")
        #expect(start.moved(in: ids, above: 0, below: 3_000, keep: nil) == start)
    }

    @Test func whatIsFarFromTheScreenIsLetGo() {
        let whole = Stretch(first: "r10", last: nil)
        let back = whole.moved(in: ids, above: 100, below: 9_000, keep: ("r10", "r60"))
        #expect(back.range(in: ids) == 0..<61)
        // and laid out again on the way down, what is over them let go
        let down = back.moved(in: ids, above: 9_000, below: 100, keep: ("r40", "r60"))
        #expect(down.range(in: ids) == 40..<71)
    }

    @Test func aPageLandingBeforeItMovesNothingLaidOut() {
        let stretch = Stretch(first: "r0", last: "r30")
        let page = (0..<80).map { "e\($0)" }
        #expect(stretch.range(in: page + ids) == 80..<111)
    }

    @Test func aRowThatIsGoneLeavesAStretchToShow() {
        // a draft that was the last row became a message by another name
        #expect(Stretch(first: "gone", last: nil).range(in: ids) == 84..<100)
        #expect(Stretch(first: "r90", last: "gone").range(in: ids) == 90..<100)
        #expect(Stretch(first: "gone", last: "r5").range(in: ids) == 0..<6)
    }

    private func laid(_ rows: [(String, CGFloat)]) -> PlaceKeeper.Laid {
        var laid = PlaceKeeper.Laid()
        var y: CGFloat = 0
        for (id, height) in rows {
            laid.ids.append(id)
            laid.tops.append(y)
            y += height
            laid.bottoms.append(y)
        }
        return laid
    }

    @Test func theRowBeingReadIsHeld() {
        let was = laid([("a", 100), ("b", 200), ("c", 300)])
        let shift = { PlaceKeeper.shift(from: was, to: laid($0), reading: 150) }
        // rows over it, and a picture over it taking its shape
        #expect(shift([("x", 500), ("a", 100), ("b", 200), ("c", 300)]) == 500)
        #expect(shift([("a", 340), ("b", 200), ("c", 300)]) == 240)
        // rows over it let go
        #expect(shift([("b", 200), ("c", 300)]) == -100)
        // itself, or what is under it, growing: nothing over it moved
        #expect(shift([("a", 100), ("b", 900), ("c", 300), ("d", 50)]) == 0)
        // gone itself: the next one still there
        #expect(shift([("x", 500), ("c", 300)]) == 200)
        #expect(shift([("y", 40)]) == 0)
    }

    @Test func aPictureTakingItsShapeOffTheTopIsHeldByItsFoot() {
        var was = laid([("a", 100), ("pic", 220), ("c", 300)])
        was.pictures = ["pic"]
        let now = laid([("a", 100), ("pic", 97), ("c", 300)])
        #expect(PlaceKeeper.shift(from: was, to: now, reading: 250) == -123)
        // whole on the screen, its top is what stays
        #expect(PlaceKeeper.shift(from: was, to: now, reading: 90) == 0)
    }

    @Test func aReplyShowsItsLastFewPictures() {
        #expect(Transcript.shown(of: 8, asked: 0) == 8)
        #expect(Transcript.shown(of: 3_251, asked: 0) == 6)
        #expect(Transcript.shown(of: 3_251, asked: 10) == 16)
        #expect(Transcript.shown(of: 12, asked: 10) == 12)
    }
}
