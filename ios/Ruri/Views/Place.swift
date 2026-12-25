import SwiftUI
import Synchronization
import UIKit

/// The stretch of a conversation that is laid out: what is on the screen
/// and a few screens either side of it. A row off the screen costs as much
/// memory as one on it, and a conversation runs to thousands, so the rest
/// is left out until the reader comes near it.
struct Stretch: Equatable {
    /// How many rows a conversation opens on.
    static let opening = 16
    /// How many more are laid out at a time, as the reader nears an end.
    static let step = 10
    /// How near an end is, and how far a row is before it is let go.
    static let near: CGFloat = 2_200
    static let far: CGFloat = 5_000

    /// The topmost row laid out; nil for the newest few.
    var first: String?
    /// The last one; nil for the conversation's end, whatever arrives.
    var last: String?

    /// Where it is among the rows there are.
    func range(in ids: [String]) -> Range<Int> {
        let end = last.flatMap { ids.lastIndex(of: $0) }.map { $0 + 1 } ?? ids.count
        guard let first, let start = ids.lastIndex(of: first), start < end else {
            return max(0, end - Self.opening)..<end
        }
        return start..<end
    }

    /// Moved with the reader: `above` and `below` are how much is laid out
    /// past each edge of the screen, `keep` the rows not yet far from it.
    func moved(in ids: [String], above: CGFloat, below: CGFloat, keep: (first: String, last: String)?) -> Stretch {
        let now = range(in: ids)
        guard !now.isEmpty else { return self }
        var start = now.lowerBound
        var end = now.upperBound
        if above < Self.near {
            start = max(0, start - Self.step)
        } else if above > Self.far, let keep, let at = ids.lastIndex(of: keep.first), now.contains(at) {
            start = at
        }
        if below < Self.near {
            end = min(ids.count, end + Self.step)
        } else if below > Self.far, let keep, let at = ids.lastIndex(of: keep.last), now.contains(at), at >= start {
            end = at + 1
        }
        return Stretch(first: ids[start], last: end == ids.count ? nil : ids[end - 1])
    }
}

/// Keeps what is being read where it is on the screen, whatever changes
/// around it: rows laid out above it or let go, a picture arriving. The
/// scroll view is moved by exactly as much as the row being read was, in
/// the frame it was — in the middle of a fling as well, which carries on.
/// (SwiftUI's own anchors lose the place of a scroll view that is moving.)
final class PlaceKeeper: Sendable {
    struct Laid: Equatable, Sendable {
        var ids: [String] = []
        var tops: [CGFloat] = []
        var bottoms: [CGFloat] = []
        /// The pictures among them.
        var pictures: Set<String> = []
    }

    private struct State {
        /// Where the rows stand on the screen; where they were last
        /// measured to go, and where they were last put.
        var shown = Laid()
        var measured = Laid()
        var put = Laid()
    }

    private let state = Mutex(State())

    @MainActor private weak var scroll: UIScrollView?
    @MainActor private var watching: NSKeyValueObservation?
    /// The reader is at the end, which the scroll view keeps to by itself.
    @MainActor var following = true

    /// The rows were measured: the scroll view's height follows.
    func measured(_ laid: Laid) {
        state.withLock { $0.measured = laid }
    }

    /// The rows were put in place. True when any stands elsewhere than it did.
    func put(_ laid: Laid) -> Bool {
        state.withLock {
            $0.put = laid
            return $0.shown != laid
        }
    }

    @MainActor
    func watch(_ scroll: UIScrollView) {
        guard self.scroll !== scroll else { return }
        self.scroll = scroll
        watching = scroll.observe(\.contentSize) { [weak self] _, _ in
            MainActor.assumeIsolated { self?.settle(sized: true) }
        }
    }

    /// What was just laid out takes its place around the row being read:
    /// as the scroll view takes its new height (`sized`), which is when the
    /// rows are drawn where they now are — a frame sooner and the reader
    /// would see them somewhere else. Rows that moved within the same
    /// height have no such moment, and settle once they are put.
    @MainActor
    func settle(sized: Bool) {
        let (was, now) = state.withLock { state in
            let was = state.shown
            if sized {
                state.shown = state.measured
            } else if was.bottoms.last == state.put.bottoms.last {
                state.shown = state.put
            }
            return (was, state.shown)
        }
        guard !following, was != now, let scroll else { return }
        let shift = Self.shift(from: was, to: now, reading: scroll.contentOffset.y + scroll.adjustedContentInset.top)
        if abs(shift) > 0.1 { scroll.contentOffset.y += shift }
    }

    /// How far the row being read was moved: the first one on the screen
    /// that is still there. One running off the top grows downwards, as
    /// words do — but a picture taking its shape there is held by its foot,
    /// or everything under it, which is what is read, would move.
    static func shift(from was: Laid, to now: Laid, reading top: CGFloat) -> CGFloat {
        var after: [String: Int] = [:]
        for (at, id) in now.ids.enumerated() { after[id] = at }
        for (at, id) in was.ids.enumerated() where was.bottoms[at] > top {
            guard let then = after[id] else { continue }
            if was.tops[at] < top, was.pictures.contains(id) { return now.bottoms[then] - was.bottoms[at] }
            return now.tops[then] - was.tops[at]
        }
        return 0
    }

    /// How much is laid out past each edge of the screen.
    @MainActor
    var beyond: (above: CGFloat, below: CGFloat)? {
        guard let scroll else { return nil }
        let top = scroll.contentOffset.y + scroll.adjustedContentInset.top
        let bottom = scroll.contentOffset.y + scroll.bounds.height - scroll.adjustedContentInset.bottom
        return (top, scroll.contentSize.height - bottom)
    }

    /// The first and last row not yet far from the screen.
    @MainActor
    var near: (first: String, last: String)? {
        guard let scroll else { return nil }
        let laid = state.withLock { $0.shown }
        let top = scroll.contentOffset.y - Stretch.far
        let bottom = scroll.contentOffset.y + scroll.bounds.height + Stretch.far
        guard let first = laid.bottoms.firstIndex(where: { $0 > top }),
              let last = laid.tops.lastIndex(where: { $0 < bottom }), first <= last
        else { return nil }
        return (laid.ids[first], laid.ids[last])
    }
}

/// A conversation's rows, one under the other: a VStack that tells the
/// keeper where it puts each.
struct RowStack: Layout {
    struct Row: Equatable {
        var id = ""
        /// The space over it, when it isn't the topmost.
        var gap: CGFloat = 0
        var picture = false
    }

    struct RowKey: LayoutValueKey {
        static let defaultValue = Row()
    }

    var keeper: PlaceKeeper

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        guard let width = proposal.width, width > 1, width.isFinite else { return CGSize(width: proposal.width ?? 0, height: 0) }
        let laid = laid(subviews, width: width)
        keeper.measured(laid)
        return CGSize(width: width, height: laid.bottoms.last ?? 0)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        let laid = laid(subviews, width: bounds.width)
        let wide = ProposedViewSize(width: bounds.width, height: nil)
        for (at, view) in subviews.enumerated() {
            view.place(at: CGPoint(x: bounds.minX, y: bounds.minY + laid.tops[at]), anchor: .topLeading, proposal: wide)
        }
        // the scroll view says when its content's height changes; rows that
        // moved within the same height, it doesn't
        if keeper.put(laid) {
            Task { @MainActor in keeper.settle(sized: false) }
        }
    }

    private func laid(_ subviews: Subviews, width: CGFloat) -> PlaceKeeper.Laid {
        var laid = PlaceKeeper.Laid()
        var y: CGFloat = 0
        for (at, view) in subviews.enumerated() {
            let row = view[RowKey.self]
            if at > 0 { y += row.gap }
            laid.ids.append(row.id)
            if row.picture { laid.pictures.insert(row.id) }
            laid.tops.append(y)
            y += view.sizeThatFits(ProposedViewSize(width: width, height: nil)).height
            laid.bottoms.append(y)
        }
        return laid
    }
}

/// Finds the scroll view it is in, for the keeper.
struct ScrollFinder: UIViewRepresentable {
    var keeper: PlaceKeeper

    final class Finder: UIView {
        var keeper: PlaceKeeper?

        override func didMoveToWindow() {
            super.didMoveToWindow()
            var over = superview
            while let view = over {
                if let scroll = view as? UIScrollView {
                    keeper?.watch(scroll)
                    return
                }
                over = view.superview
            }
        }
    }

    func makeUIView(context: Context) -> Finder {
        let view = Finder()
        view.isUserInteractionEnabled = false
        view.keeper = keeper
        return view
    }

    func updateUIView(_ view: Finder, context: Context) {}
}
