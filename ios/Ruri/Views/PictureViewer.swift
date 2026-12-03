import SwiftUI
import UIKit

/// A picture opened from a conversation: itself, what it is called, and its
/// file (to share or save), when there is one.
struct ViewedPicture: Identifiable {
    var id: String
    var image: UIImage
    var name: String
    var file: URL?
}

extension View {
    /// A picture whole, over the screen it was opened from: pinched or
    /// double-tapped larger, and dragged down — or closed — to put away.
    /// Show one with `PictureViewer.show`, so it fades in rather than
    /// sliding up.
    func pictureViewer(_ viewed: Binding<ViewedPicture?>) -> some View {
        fullScreenCover(item: viewed) { picture in
            PictureViewer(picture: picture) {
                PictureViewer.plainly { viewed.wrappedValue = nil }
            }
            // the conversation shows behind as the picture is pulled away
            .presentationBackground(.clear)
        }
    }
}

/// The picture on black, with a way to close it and to share it. A drag
/// down pulls it off the screen it covers; let go far enough, or fast
/// enough, and it closes.
struct PictureViewer: View {
    var picture: ViewedPicture
    var close: () -> Void

    /// How far down it has been pulled.
    @State private var pull: CGFloat = 0
    /// Faded in, and not yet on its way out.
    @State private var shown = false
    /// The buttons over it: a tap puts them away and brings them back.
    @State private var chrome = true

    /// Do something to the screen with none of the system's own motion: the
    /// viewer brings its own.
    static func plainly(_ change: () -> Void) {
        var transaction = Transaction()
        transaction.disablesAnimations = true
        withTransaction(transaction, change)
    }

    /// Open a picture in the viewer `pictureViewer` hangs on a screen.
    static func show(_ picture: ViewedPicture, in viewed: Binding<ViewedPicture?>) {
        plainly { viewed.wrappedValue = picture }
    }

    /// The black behind it thins as it is pulled away.
    private var backdrop: Double {
        shown ? 1 - min(pull / 320, 1) * 0.75 : 0
    }

    var body: some View {
        ZStack {
            Color.black.opacity(backdrop).ignoresSafeArea()
            ZoomingPicture(image: picture.image, name: picture.name) { pull = max($0, 0) } released: { gone in
                if gone { leave(by: .pull) } else { withAnimation(.snappy(duration: 0.25)) { pull = 0 } }
            } tapped: {
                withAnimation(.easeOut(duration: 0.15)) { chrome.toggle() }
            }
            .ignoresSafeArea()
            .offset(y: pull)
            .scaleEffect(1 - min(pull / 1600, 0.12))
            .opacity(shown ? 1 : 0)
        }
        .overlay(alignment: .top) { bar }
        .environment(\.colorScheme, .dark)
        .onAppear { withAnimation(.easeOut(duration: 0.18)) { shown = true } }
    }

    private var bar: some View {
        HStack {
            if let file = picture.file {
                ShareLink(item: file) { mark("square.and.arrow.up") }
                    .accessibilityLabel("Share")
                    .accessibilityIdentifier("picture.share")
            }
            Spacer()
            Button {
                leave(by: .button)
            } label: {
                mark("xmark")
            }
            .accessibilityLabel("Close")
            .accessibilityIdentifier("picture.close")
        }
        .buttonStyle(.plain)
        .padding(.horizontal, 16)
        .padding(.top, 6)
        .opacity(chrome && shown && pull == 0 ? 1 : 0)
        .allowsHitTesting(chrome && pull == 0)
    }

    private func mark(_ symbol: String) -> some View {
        Image(systemName: symbol)
            .font(.system(size: 16, weight: .semibold))
            .foregroundStyle(.white)
            .frame(width: 40, height: 40)
            .glass(Circle(), fallback: Color(white: 0.22))
            // a thumb's worth of room round a small mark
            .frame(width: 44, height: 44)
            .contentShape(.rect)
    }

    private enum Leaving { case pull, button }

    /// Out the way it was going — down, when pulled — and then gone.
    private func leave(by way: Leaving) {
        withAnimation(.easeOut(duration: 0.2)) {
            if way == .pull { pull += 900 }
            shown = false
        } completion: {
            close()
        }
    }
}

/// The picture in a scroll view that zooms: fitted to the screen, pinched
/// or double-tapped larger, and — while it is no larger than the screen —
/// reporting a drag down, which is how it is put away.
private struct ZoomingPicture: UIViewRepresentable {
    var image: UIImage
    var name: String
    /// How far down it is being dragged.
    var pulled: (CGFloat) -> Void
    /// The drag ended: true when it should close.
    var released: (Bool) -> Void
    var tapped: () -> Void

    func makeUIView(context: Context) -> ZoomView {
        let view = ZoomView()
        view.picture.image = image
        view.accessibilityIdentifier = "picture.viewer"
        view.picture.isAccessibilityElement = true
        view.picture.accessibilityTraits = .image
        view.picture.accessibilityLabel = name
        return view
    }

    func updateUIView(_ view: ZoomView, context: Context) {
        if view.picture.image !== image {
            view.picture.image = image
            view.fitted = .zero
            view.setNeedsLayout()
        }
        view.pulled = pulled
        view.released = released
        view.tapped = tapped
    }

    final class ZoomView: UIScrollView, UIScrollViewDelegate, UIGestureRecognizerDelegate {
        let picture = UIImageView()
        var pulled: (CGFloat) -> Void = { _ in }
        var released: (Bool) -> Void = { _ in }
        var tapped: () -> Void = {}
        /// The bounds the picture was last fitted to.
        var fitted = CGSize.zero
        private let pan = UIPanGestureRecognizer()

        init() {
            super.init(frame: .zero)
            delegate = self
            showsVerticalScrollIndicator = false
            showsHorizontalScrollIndicator = false
            contentInsetAdjustmentBehavior = .never
            decelerationRate = .fast
            backgroundColor = .clear
            picture.contentMode = .scaleAspectFit
            addSubview(picture)

            let twice = UITapGestureRecognizer(target: self, action: #selector(zoom(_:)))
            twice.numberOfTapsRequired = 2
            addGestureRecognizer(twice)
            let once = UITapGestureRecognizer(target: self, action: #selector(tap))
            once.require(toFail: twice)
            addGestureRecognizer(once)
            pan.addTarget(self, action: #selector(pull(_:)))
            pan.delegate = self
            addGestureRecognizer(pan)
        }

        @available(*, unavailable)
        required init?(coder: NSCoder) { fatalError("not from a nib") }

        override func layoutSubviews() {
            super.layoutSubviews()
            if bounds.size != fitted, bounds.width > 0, bounds.height > 0 { fit() }
            centre()
        }

        /// The picture as large as the screen lets it be whole, and how far
        /// it may be zoomed from there: well past its own pixels.
        private func fit() {
            fitted = bounds.size
            let size = picture.image?.size ?? .zero
            guard size.width > 0, size.height > 0 else { return }
            minimumZoomScale = 1
            maximumZoomScale = 1
            zoomScale = 1
            let scale = min(bounds.width / size.width, bounds.height / size.height)
            picture.frame = CGRect(x: 0, y: 0, width: size.width * scale, height: size.height * scale)
            contentSize = picture.frame.size
            maximumZoomScale = max(4, 3 / scale)
        }

        /// Smaller than the screen one way, it stands in the middle of it.
        private func centre() {
            let across = max((bounds.width - contentSize.width) / 2, 0)
            let down = max((bounds.height - contentSize.height) / 2, 0)
            let inset = UIEdgeInsets(top: down, left: across, bottom: down, right: across)
            if contentInset != inset { contentInset = inset }
        }

        func viewForZooming(in scrollView: UIScrollView) -> UIView? { picture }

        func scrollViewDidZoom(_ scrollView: UIScrollView) { centre() }

        private var zoomedIn: Bool { zoomScale > minimumZoomScale + 0.01 }

        @objc private func zoom(_ tap: UITapGestureRecognizer) {
            if zoomedIn {
                setZoomScale(minimumZoomScale, animated: true)
                return
            }
            // toward where the finger is
            let to = min(maximumZoomScale, 2.5)
            let at = tap.location(in: picture)
            let size = CGSize(width: bounds.width / to, height: bounds.height / to)
            zoom(to: CGRect(x: at.x - size.width / 2, y: at.y - size.height / 2, width: size.width, height: size.height), animated: true)
        }

        @objc private func tap() { tapped() }

        /// A drag down on a picture that is not zoomed is the way out; one
        /// that is zoomed moves about, as the scroll view has it.
        override func gestureRecognizerShouldBegin(_ recognizer: UIGestureRecognizer) -> Bool {
            guard recognizer === pan else { return super.gestureRecognizerShouldBegin(recognizer) }
            let speed = pan.velocity(in: window)
            return !zoomedIn && speed.y > 0 && speed.y > abs(speed.x)
        }

        @objc private func pull(_ pan: UIPanGestureRecognizer) {
            // against the window: the view itself moves with the pull
            let moved = pan.translation(in: window).y
            switch pan.state {
            case .changed: pulled(moved)
            case .ended: released(moved > 110 || pan.velocity(in: window).y > 900)
            case .cancelled, .failed: released(false)
            default: break
            }
        }
    }
}
