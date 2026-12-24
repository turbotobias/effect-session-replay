#if canImport(UIKit) && !os(watchOS)
  import SwiftUI
  import UIKit

  /// What the app says of a part of its screen. One it says nothing of is kept back: its place is sent, and
  /// never its words or its picture.
  public enum ReplayMarking: Sendable {
    /// The app's own words and pictures, the same for everybody: sent as they look.
    case shown
    /// Somebody's own, whatever stands round it: a panel, and nothing of what is in it.
    case hidden
  }

  extension View {
    /// The words and pictures here are the app's own (a label, a button, a heading), and may be seen in a replay.
    ///
    /// Everything painted within it is shown, but a field, and what `replayHidden()` keeps back: put it on a label,
    /// not on a screen with somebody's name on it. `when` false says nothing of it: for a part that draws whatever
    /// words it is given, and knows which are the app's. With no recorder running it is nothing at all.
    @MainActor public func replayShown(when own: Bool = true) -> some View { modifier(ReplayMark(marking: own ? .shown : nil)) }

    /// What is here is somebody's own: a replay has a panel in its place, and is told nothing of a finger on it.
    @MainActor public func replayHidden() -> some View { modifier(ReplayMark(marking: .hidden)) }

    /// What is here is drawn into a picture or a PDF (`ImageRenderer`, `drawingGroup`), where a mark would be drawn too:
    /// it carries none.
    @MainActor public func replayUnmarked() -> some View { environment(\.replayUnmarked, true) }
  }

  extension UIView {
    /// What a replay may have of this view and all it holds: nothing said, and it is kept back.
    public var replay: ReplayMarking? {
      get { (objc_getAssociatedObject(self, &ReplayMarks.key) as? ReplayMarks.Said)?.marking }
      set {
        if newValue != nil { ReplayMarks.said = true }
        objc_setAssociatedObject(self, &ReplayMarks.key, newValue.map(ReplayMarks.Said.init), .OBJC_ASSOCIATION_RETAIN_NONATOMIC)
      }
    }
  }

  extension EnvironmentValues {
    @Entry fileprivate var replayUnmarked = false
  }

  @MainActor enum ReplayMarks {
    /// Whether views made now carry marks: while a recorder runs, so an app that does not record has none.
    static var wanted = false
    /// Whether any view was ever told apart in UIKit: until one is, none is asked.
    static var said = false
    nonisolated(unsafe) static var key: UInt8 = 0

    final class Said {
      let marking: ReplayMarking
      init(_ marking: ReplayMarking) { self.marking = marking }
    }
  }

  /// A mark round a view, as two clear views: one painted just before what it holds, one just after. What is painted
  /// between them, inside their frame, is what was marked: SwiftUI tells nobody which layer is which of its views.
  private struct ReplayMark: ViewModifier {
    let marking: ReplayMarking?
    /// Decided as the view is made and not again: marks that came or went would make what they are round anew, and lose
    /// what it held.
    @State private var wanted = ReplayMarks.wanted
    @Environment(\.replayUnmarked) private var unmarked

    func body(content: Content) -> some View {
      if wanted, !unmarked { content.modifier(MarkEnds(marking: marking)) } else { content }
    }
  }

  private struct MarkEnds: ViewModifier {
    let marking: ReplayMarking?
    @State private var pair = MarkPair()

    func body(content: Content) -> some View {
      content
        .background { MarkEnd(marking: marking, pair: pair, begins: true).allowsHitTesting(false).accessibilityHidden(true) }
        .overlay { MarkEnd(marking: marking, pair: pair, begins: false).allowsHitTesting(false).accessibilityHidden(true) }
    }
  }

  /// Which two ends belong together.
  final class MarkPair: Sendable {}

  private struct MarkEnd: UIViewRepresentable {
    let marking: ReplayMarking?
    let pair: MarkPair
    let begins: Bool

    func makeUIView(context: Context) -> MarkView { MarkView() }
    func updateUIView(_ view: MarkView, context: Context) {
      view.marking = marking
      view.pair = pair
      view.begins = begins
    }
  }

  final class MarkView: UIView {
    /// None: nothing said of it.
    var marking: ReplayMarking? = .hidden
    var pair: MarkPair?
    var begins = true

    override init(frame: CGRect) {
      super.init(frame: frame)
      isUserInteractionEnabled = false
      isAccessibilityElement = false
      backgroundColor = nil
    }

    @available(*, unavailable) required init?(coder: NSCoder) { nil }
  }
#endif
