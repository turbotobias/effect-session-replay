#if canImport(UIKit) && !os(watchOS)
  import AVFoundation
  import QuartzCore
  import UIKit

  /// One look at the app's screen: its layers walked into a `Sheet`, on the main thread, in one go.
  ///
  /// **Kept back by construction.** A layer's words or pixels are read only where the app said they may be seen
  /// (`replayShown()`, `UIView.replay`, `ReplayOptions.shown`). Of every other one only its place, its colours and
  /// its corners are read, so a name, a number or a photograph is not blurred or covered here: it was never taken.
  /// A field, a web page and a part marked hidden are a panel, whatever stands round them. What this does not know
  /// is kept back.
  ///
  /// It reads the layers as they are set, not as an animation has them: a mark and what it marks are always of one
  /// moment.
  @MainActor final class Look {
    /// What a look found.
    struct Seen {
      let sheet: Sheet
      let pixels: [Pixels]
      /// Where nothing may be known of a finger.
      let hidden: [CGRect]
      /// Fields: which one was tapped may be known, and not where in it.
      let fields: [CGRect]
      /// Pictures there was no time for: another look takes them.
      let more: Bool
    }

    private let shown: [UIView.Type]
    private let kept: [UIView.Type]
    init(shown: [UIView.Type], hidden: [UIView.Type]) {
      self.shown = shown
      kept = hidden
    }

    /* ── One look ─────────────────────────────────────────────────────────── */

    private var parts: [Part] = []
    private var hidden: [CGRect] = []
    private var fields: [CGRect] = []
    /// The marks open where the walk is, the innermost last, and those that closed.
    private var open: [Open] = []
    private var closed: Set<Int> = []
    private var marks = 0
    /// How many of the open ones keep back what is in them.
    private var keeping = 0
    private var wanted: [(part: Int, layer: CALayer, frame: CGRect, mark: Int)] = []
    private var glass = CGRect.null

    private struct Open {
      let number: Int
      let pair: ObjectIdentifier?
      let marking: ReplayMarking
      let frame: CGRect
    }

    /// The windows, the lowest first. `budget` is how long pictures may take, in seconds: with none, none is taken.
    func see(_ windows: [UIWindow], size: CGSize, dark: Bool, budget: Double) -> Seen {
      parts.removeAll(keepingCapacity: true)
      hidden.removeAll(keepingCapacity: true)
      fields.removeAll(keepingCapacity: true)
      wanted.removeAll(keepingCapacity: true)
      closed.removeAll(keepingCapacity: true)
      marks = 0
      glass = .null
      for window in windows {
        // A mark never reaches from one window into another.
        open.removeAll(keepingCapacity: true)
        keeping = 0
        walk(window.layer, .identity, nil, .zero, CGRect(origin: .zero, size: size), 1)
      }
      let (pixels, more) = pictures(within: budget)
      return Seen(
        sheet: Sheet(width: Int(size.width.rounded()), height: Int(size.height.rounded()), dark: dark, parts: parts), pixels: pixels,
        hidden: hidden, fields: fields, more: more)
    }

    private func walk(_ layer: CALayer, _ up: CGAffineTransform, _ parent: Int?, _ origin: CGPoint, _ clip: CGRect, _ above: CGFloat) {
      if layer.isHidden { return }
      let there = above * CGFloat(layer.opacity)
      if there < 0.01 { return }
      let bounds = layer.bounds
      let anchor = layer.anchorPoint
      let position = layer.position
      var own = CGAffineTransform(translationX: -bounds.minX - anchor.x * bounds.width, y: -bounds.minY - anchor.y * bounds.height)
      if !CATransform3DIsIdentity(layer.transform) { own = own.concatenating(CATransform3DGetAffineTransform(layer.transform)) }
      own = own.concatenating(CGAffineTransform(translationX: position.x, y: position.y)).concatenating(up)
      let frame = bounds.applying(own)
      guard frame.minX.isFinite, frame.minY.isFinite, frame.width.isFinite, frame.height.isFinite else { return }
      let masks = layer.masksToBounds || layer.mask != nil
      let visible = frame.width > 0 && frame.height > 0 && frame.intersects(clip)
      if masks && !visible { return }

      let view = layer.delegate as? UIView
      let kind = view.map(kind) ?? .plain
      if kind == .mark, let mark = view as? MarkView { return meet(mark, frame, parent, origin) }
      if kind == .twice { return }
      var marking: ReplayMarking? = kind == .shown ? .shown : nil
      if ReplayMarks.said, let said = view?.replay { marking = said }
      if kind == .field || kind == .hidden || marking == .hidden {
        if visible { keep(frame, key(layer), parent, origin, field: kind == .field && marking != .hidden) }
        return
      }
      var mine: Int?
      if marking == .shown {
        marks += 1
        mine = marks
        open.append(Open(number: marks, pair: nil, marking: .shown, frame: frame))
      }
      defer { if let mine, let at = open.lastIndex(where: { $0.number == mine }) { close(from: at) } }

      let sublayers = layer.sublayers ?? []
      var inside = parent
      var corner = origin
      var within = clip
      if keeping == 0 {
        let scrolls = kind == .scroll
        let holds = !sublayers.isEmpty && kind != .bar && (scrolls || (masks && (layer.cornerRadius > 0 || !frame.contains(clip))))
        if var part = painted(layer, own, frame, origin, visible: visible, holds: holds, bar: kind == .bar) {
          part.parent = parent
          part.there = UInt8((min(there, 1) * 255).rounded())
          if scrolls && holds { part.what = .scroll(x: Half(bounds.minX), y: Half(bounds.minY)) }
          parts.append(part)
          if holds {
            inside = parts.count - 1
            corner = scrolls ? CGPoint.zero.applying(own) : frame.origin
          }
        }
      }
      if masks { within = within.intersection(frame) }
      if sublayers.isEmpty { return }
      // What a part holds is faded with it: said once.
      let left = inside == parent ? there : 1
      let flat = sublayers.allSatisfy { $0.zPosition == 0 }
      var rising = flat ? sublayers : sublayers.enumerated().sorted(by: { ($0.element.zPosition, $0.offset) < ($1.element.zPosition, $1.offset) }).map(\.element)
      if drawing(layer) == .onGlass {
        let glass = rising.map { $0.sublayers?.first.map(drawing) == .glass }
        rising = zip(rising, glass).filter(\.1).map(\.0) + zip(rising, glass).filter { !$0.1 }.map(\.0)
      }
      for one in rising {
        walk(one, own, inside, corner, within, left)
      }
    }

    private func key(_ layer: CALayer) -> UInt { UInt(bitPattern: ObjectIdentifier(layer)) }

    /* ── Marks ────────────────────────────────────────────────────────────── */

    private func meet(_ mark: MarkView, _ frame: CGRect, _ parent: Int?, _ origin: CGPoint) {
      guard let pair = mark.pair.map(ObjectIdentifier.init) else { return }
      if mark.begins {
        guard let marking = mark.marking else { return }
        if marking == .hidden {
          if keeping == 0, frame.width > 0, frame.height > 0 { keep(frame, key(mark.layer), parent, origin, field: false) }
          keeping += 1
        }
        marks += 1
        open.append(Open(number: marks, pair: pair, marking: marking, frame: frame))
      } else if let at = open.lastIndex(where: { $0.pair == pair }) {
        close(from: at)
      }
    }

    /// The mark at `at` closed. One opened in it and still open never ends: it showed nothing.
    private func close(from at: Int) {
      closed.insert(open[at].number)
      for one in open[at...] where one.marking == .hidden && one.pair != nil { keeping -= 1 }
      open.removeSubrange(at...)
    }

    private func keep(_ frame: CGRect, _ key: UInt, _ parent: Int?, _ origin: CGPoint, field: Bool) {
      if field { fields.append(frame) } else { hidden.append(frame) }
      if keeping == 0 { parts.append(Part(key: key, parent: parent, what: .hidden, place: Place(frame.offsetBy(dx: -origin.x, dy: -origin.y)))) }
    }

    /// The mark that shows what is at `frame`: the innermost, when it shows and holds it.
    private func showing(_ frame: CGRect) -> Int? {
      guard let last = open.last, last.marking == .shown, last.frame.insetBy(dx: -8, dy: -8).contains(frame) else { return nil }
      return last.number
    }

    /* ── What a layer paints ──────────────────────────────────────────────── */

    /// The layer's own part, or none for one that paints nothing and holds nothing apart.
    private func painted(
      _ layer: CALayer, _ own: CGAffineTransform, _ frame: CGRect, _ origin: CGPoint, visible: Bool, holds: Bool, bar: Bool
    ) -> Part? {
      // One that cuts away what is behind it paints nothing of its own.
      guard visible, !cuts(layer) else { return holds ? part(layer, .clip, frame, origin) : nil }
      let drawn = drawing(layer)
      var fill = ink(layer.backgroundColor)
      if drawn == .unknown { fill = nil }
      let edge = layer.borderWidth > 0 ? ink(layer.borderColor) : nil
      let radius = layer.cornerRadius

      if drawn == .shape, let shape = layer as? CAShapeLayer {
        if let mark = showing(frame), layer.sublayers?.isEmpty ?? true { return picture(layer, frame, origin, mark) }
        return shaped(shape, own, frame, origin)
      }
      if drawn == .shades, let shades = layer as? CAGradientLayer {
        var one = part(layer, holds ? .clip : .box, frame, origin)
        one.shades = (shades.colors ?? []).compactMap { CFGetTypeID($0 as CFTypeRef) == CGColor.typeID ? ink(($0 as! CGColor)) : nil }
        return one
      }
      if drawn == .glass { return blur(layer, frame, origin) }
      if drawn == .picture || drawn == .text || layer.contents != nil || Look.surface(layer) {
        // One that holds others would be read with all of theirs: it is not read. Nor is one of a kind not known.
        if drawn != .picture, drawn != .unknown, layer.sublayers?.isEmpty ?? true, let mark = showing(frame) { return picture(layer, frame, origin, mark) }
        var one = part(layer, holds ? .clip : keptBack(layer, frame), frame, origin)
        one.fill = fill
        return one
      }
      if fill != nil || edge != nil || holds {
        var one = part(layer, holds ? .clip : .box, frame, origin)
        one.fill = fill
        one.edge = edge
        one.edgeWidth = edge == nil ? .zero : Half(layer.borderWidth)
        return one
      }
      // Rounded, and paints nothing of its own: glass, as iOS draws its bars and buttons.
      if radius.isNaN || radius > 0, bar || !layer.masksToBounds, min(frame.width, frame.height) >= 24, !glass.contains(frame) {
        glass = frame
        return part(layer, .glass, frame, origin)
      }
      return nil
    }

    private func cuts(_ layer: CALayer) -> Bool { layer.compositingFilter.map { "\($0)".hasPrefix("dest") } ?? false }

    /// SwiftUI draws some of what it draws on a surface it hangs, with no size of its own, in the layer it is for.
    private static func surface(_ layer: CALayer) -> Bool {
      guard let first = layer.sublayers?.first else { return false }
      return first.contents != nil && first.bounds.isEmpty
    }

    /// What stands for a picture or words not read: only its size, and whether it is an image, say which.
    private func keptBack(_ layer: CALayer, _ frame: CGRect) -> Part.What {
      let image = (layer.contents as CFTypeRef?).map { CFGetTypeID($0) == CGImage.typeID } ?? false
      if image || frame.width <= frame.height * 1.3 && frame.height <= 60 || frame.height > 260 { return .image }
      return frame.height <= 60 ? .words : .lines
    }

    /// A blur behind a sheet or a bar. From iOS 26 one as wide as the window is the edge a list fades under, and no
    /// bar; and what is glass says its own corners nowhere that can be read.
    private func blur(_ layer: CALayer, _ frame: CGRect, _ origin: CGPoint) -> Part? {
      if glass.contains(frame) {
        // On glass already: which of a bar's is chosen.
        var one = part(layer, .box, frame, origin)
        one.fill = Ink(red: 0.5, green: 0.5, blue: 0.5, alpha: 0.18)
        return one
      }
      let whole = frame.width >= (layer.delegate as? UIView)?.window?.bounds.width ?? .infinity
      if #available(iOS 26, *) {
        if whole || min(frame.width, frame.height) < 24 { return nil }
        var one = part(layer, .glass, frame, origin)
        one.corner = Half(min(34, min(frame.width, frame.height) / 2))
        return one
      }
      return part(layer, .glass, frame, origin)
    }

    private func part(_ layer: CALayer, _ what: Part.What, _ frame: CGRect, _ origin: CGPoint) -> Part {
      var one = Part(key: key(layer), parent: nil, what: what, place: Place(frame.offsetBy(dx: -origin.x, dy: -origin.y)))
      let most = min(frame.width, frame.height) / 2
      // iOS says a capsule's corner as no number at all.
      one.corner = Half(layer.cornerRadius.isNaN ? most : min(layer.cornerRadius, most))
      return one
    }

    /// A drawn shape: its box, when it is one (or a circle, or rounded); a grey one otherwise. Its path is never sent.
    private func shaped(_ shape: CAShapeLayer, _ own: CGAffineTransform, _ frame: CGRect, _ origin: CGPoint) -> Part? {
      let fill = ink(shape.fillColor)
      let line = shape.lineWidth > 0 ? ink(shape.strokeColor) : nil
      guard fill != nil || line != nil, let path = shape.path, !path.isEmpty else { return nil }
      let box = path.boundingBoxOfPath
      let place = box.applying(own)
      guard place.width.isFinite, place.height.isFinite, place.width > 0 || place.height > 0 else { return nil }
      var one = part(shape, .image, place, origin)
      guard let corner = Look.boxCorner(path, box) else { return one }
      one.what = .box
      one.fill = fill
      one.edge = line
      one.edgeWidth = line == nil ? .zero : Half(shape.lineWidth)
      one.corner = Half(min(corner, min(place.width, place.height) / 2))
      return one
    }

    /// How round the corners of a path are that is a box, or nothing for one that is not.
    static func boxCorner(_ path: CGPath, _ box: CGRect) -> CGFloat? {
      var pieces = 0
      path.applyWithBlock { _ in pieces += 1 }
      guard pieces <= 16, box.width > 1, box.height > 1 else { return nil }
      let near = CGPoint(x: box.width * 0.04, y: box.height * 0.04)
      let sides = [
        CGPoint(x: box.midX, y: box.midY), CGPoint(x: box.midX, y: box.minY + near.y), CGPoint(x: box.midX, y: box.maxY - near.y),
        CGPoint(x: box.minX + near.x, y: box.midY), CGPoint(x: box.maxX - near.x, y: box.midY),
      ]
      guard sides.allSatisfy({ path.contains($0) }) else { return nil }
      let most = min(box.width, box.height) / 2
      let step = max(0.5, most / 24)
      for inset in stride(from: 0.25, through: most, by: step) where path.contains(CGPoint(x: box.minX + inset, y: box.minY + inset)) {
        // A circle's edge crosses the corner's diagonal at 0.29 of its radius.
        return inset <= 0.75 ? 0 : min(most, inset / 0.293)
      }
      return nil
    }

    private func ink(_ colour: CGColor?) -> Ink? {
      guard let colour, colour.alpha > 0.01 else { return nil }
      let parts = colour.components ?? []
      let made: Ink? =
        switch (colour.colorSpace?.model, parts.count) {
        case (.rgb, 4): Ink(red: parts[0], green: parts[1], blue: parts[2], alpha: parts[3])
        case (.monochrome, 2): Ink(red: parts[0], green: parts[0], blue: parts[0], alpha: parts[1])
        default:
          CGColorSpace(name: CGColorSpace.sRGB)
            .flatMap { colour.converted(to: $0, intent: .defaultIntent, options: nil) }
            .flatMap { $0.components }
            .flatMap { $0.count == 4 ? Ink(red: $0[0], green: $0[1], blue: $0[2], alpha: $0[3]) : nil }
        }
      return made.flatMap { $0.isClear ? nil : $0 }
    }

    /* ── What a view, and a layer, are ────────────────────────────────────── */

    /// `bar` is the glass iOS 26 lays its bars' buttons on. `twice` is what it draws of a tab bar a second time, for
    /// the lens over the chosen one to show.
    private enum Kind { case plain, scroll, field, hidden, shown, mark, bar, twice }
    private var kinds: [ObjectIdentifier: Kind] = [:]
    private static let web: AnyClass? = NSClassFromString("WKWebView")

    /// What a view is, asked once of each class.
    private func kind(_ view: UIView) -> Kind {
      let own = ObjectIdentifier(type(of: view))
      if let known = kinds[own] { return known }
      let found: Kind =
        if view is MarkView {
          .mark
        } else if kept.contains(where: view.isKind) {
          .hidden
        } else if view is UITextField || view is UITextView || view is any UIKeyInput || view is UIPickerView || view is UIDatePicker
          || Look.web.map(view.isKind) ?? false
        {
          // Whatever takes keys is a field: a one-time code's boxes take them and nothing else.
          .field
        } else if shown.contains(where: view.isKind) {
          .shown
        } else if view is UIScrollView {
          .scroll
        } else {
          Look.ofBars(NSStringFromClass(type(of: view)))
        }
      kinds[own] = found
      return found
    }

    /// iOS says what these are by their names alone. One it renames is drawn as any other view is: plainer, no less
    /// kept back.
    private static func ofBars(_ name: String) -> Kind {
      if name.hasSuffix("PlatterView") || name.hasSuffix("PlatterGlassView") { return .bar }
      return name.contains("TabBar") && name.hasSuffix("SelectedContentView") ? .twice : .plain
    }

    /// `picture` is drawn by the graphics chip or a film's decoder: drawing it again to read it is slow at best, and
    /// has stopped an app (a Metal map's). It is never read, whatever the app says of it.
    /// `onGlass` is SwiftUI's own for what stands on glass: it hangs the glass last, and shows the rest above it by a
    /// second way that is not followed here.
    private enum Drawing { case plain, shape, shades, text, picture, glass, onGlass, unknown }
    private var drawings: [ObjectIdentifier: Drawing] = [:]

    private func drawing(_ layer: CALayer) -> Drawing {
      let own = ObjectIdentifier(type(of: layer))
      if let known = drawings[own] { return known }
      let found: Drawing =
        if layer is CAShapeLayer {
          .shape
        } else if layer is CAGradientLayer {
          .shades
        } else if layer is CATextLayer {
          .text
        } else if layer is CAMetalLayer || layer is AVPlayerLayer || layer is AVCaptureVideoPreviewLayer
          || layer is AVSampleBufferDisplayLayer
        {
          .picture
        } else if NSStringFromClass(type(of: layer)).hasSuffix("BackdropLayer") {
          .glass
        } else if NSStringFromClass(type(of: layer)).hasSuffix(".SDFLayer") {
          .onGlass
        } else if type(of: layer) == CALayer.self || layer.delegate != nil || layer.superlayer?.delegate is UILabel {
          .plain
        } else {
          .unknown
        }
      drawings[own] = found
      return found
    }

    /* ── The pictures the app shows ───────────────────────────────────────── */

    private struct Taken {
      let contents: ObjectIdentifier?
      let place: CGSize
      let dark: Bool
      let tint: UIColor?
      let number: Int
      let hash: Int
      var at: Int
    }
    private var taken: [UInt: Taken] = [:]
    private var numbers = 0
    private var looks = 0

    /// Every picture is read again as it is next seen: whoever was told of them has them no more.
    func forget() { taken = [:] }

    private func picture(_ layer: CALayer, _ frame: CGRect, _ origin: CGPoint, _ mark: Int) -> Part {
      wanted.append((parts.count, layer, frame, mark))
      // Kept back until it is known that its mark ended.
      return part(layer, keptBack(layer, frame), frame, origin)
    }

    /// The pixels of what the app shows: those not taken before, and in turn the ones that were, for a layer may be
    /// painted again in place. No longer than there is time for.
    private func pictures(within budget: Double) -> (pixels: [Pixels], more: Bool) {
      looks += 1
      let start = CACurrentMediaTime()
      var pixels: [Pixels] = []
      var more = false
      var oldest: (key: UInt, at: Int, layer: CALayer, part: Int)?
      let dark = UITraitCollection.current.userInterfaceStyle == .dark
      for one in wanted where closed.contains(one.mark) {
        let key = parts[one.part].key
        let contents = (one.layer.contents as AnyObject?).map(ObjectIdentifier.init)
        let tint = tint(one.layer)
        if let had = taken[key], had.contents == contents, had.place == one.frame.size, had.dark == dark, had.tint == tint {
          if had.number > 0 { parts[one.part].what = .picture(had.number) }
          if had.at < oldest?.at ?? .max { oldest = (key, had.at, one.layer, one.part) }
          continue
        }
        guard CACurrentMediaTime() - start < budget else {
          more = true
          continue
        }
        let read = read(one.layer)
        // One that would not be read stays kept back, and is not asked again until it is another.
        taken[key] = Taken(contents: contents, place: one.frame.size, dark: dark, tint: tint, number: read?.number ?? 0, hash: read?.hash ?? 0, at: looks)
        guard let read else { continue }
        parts[one.part].what = .picture(read.number)
        pixels.append(read)
      }
      if budget > 0, pixels.isEmpty, let oldest, looks - oldest.at > 8, let had = taken[oldest.key] {
        taken[oldest.key]?.at = looks
        if let read = read(oldest.layer), read.hash != had.hash {
          taken[oldest.key] = Taken(contents: had.contents, place: had.place, dark: had.dark, tint: had.tint, number: read.number, hash: read.hash, at: looks)
          parts[oldest.part].what = .picture(read.number)
          pixels.append(read)
        }
      }
      if taken.count > 600 { taken = taken.filter { looks - $0.value.at < 200 } }
      return (pixels, more)
    }

    /// The colour a symbol is shown in, which its pixels do not say: UIKit colours them as it shows them. So it does a
    /// label on glass, which it draws white.
    private func tint(_ layer: CALayer) -> UIColor? {
      if let label = Look.label(layer) { return label.textColor?.resolvedColor(with: label.traitCollection) }
      guard let view = layer.delegate as? UIImageView, let image = view.image else { return nil }
      let coloured = image.renderingMode == .alwaysTemplate || image.renderingMode == .automatic && image.isSymbolImage
      return coloured ? view.tintColor?.resolvedColor(with: view.traitCollection) : nil
    }

    /// The label a layer draws the words of.
    private static func label(_ layer: CALayer) -> UILabel? { (layer.delegate ?? layer.superlayer?.delegate) as? UILabel }

    /// Nothing but white in these pixels, more or less of it: as much of each colour as there is of anything.
    private static func white(_ pixels: UnsafeMutableRawBufferPointer) -> Bool {
      stride(from: 0, to: pixels.count - 3, by: 4).allSatisfy { at in
        let there = Int(pixels[at + 3])
        return (0..<3).allSatisfy { abs(Int(pixels[at + $0]) - there) <= 2 }
      }
    }

    /// One layer's pixels, twice as many as its points: enough to read, and few enough to send.
    private func read(_ layer: CALayer) -> Pixels? {
      let bounds = layer.bounds
      let scale = bounds.width * bounds.height > 160_000 ? 1.0 : 2.0
      let (width, height) = (Int((bounds.width * scale).rounded(.up)), Int((bounds.height * scale).rounded(.up)))
      guard width > 0, height > 0, width <= 2_000, height <= 3_000, let space = CGColorSpace(name: CGColorSpace.sRGB) else { return nil }
      var bytes = [UInt8](repeating: 0, count: width * height * 4)
      let drawn = bytes.withUnsafeMutableBytes { room -> Bool in
        guard
          let pen = CGContext(
            data: room.baseAddress, width: width, height: height, bitsPerComponent: 8, bytesPerRow: width * 4, space: space,
            bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)
        else { return false }
        pen.translateBy(x: 0, y: CGFloat(height))
        pen.scaleBy(x: scale, y: -scale)
        pen.translateBy(x: -bounds.minX, y: -bounds.minY)
        layer.render(in: pen)
        if let tint = tint(layer), Look.label(layer) == nil || Look.white(room) {
          pen.setBlendMode(.sourceIn)
          pen.setFillColor(tint.cgColor)
          pen.fill(bounds)
        }
        return true
      }
      guard drawn, stride(from: 3, to: bytes.count, by: 4).contains(where: { bytes[$0] > 0 }) else { return nil }
      numbers += 1
      return Pixels(number: numbers, width: width, height: height, bytes: bytes)
    }
  }
#endif
