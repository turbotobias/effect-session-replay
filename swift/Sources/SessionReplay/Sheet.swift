import CoreGraphics

/// A length or a place on the screen, in half points: whole numbers, so two looks at a still part are equal.
struct Half: Sendable, Hashable {
  let halves: Int32

  /// Rounded; 0 for a number that is not one, and never past what a screen can hold.
  init(_ points: CGFloat) {
    halves = points.isFinite ? Int32((min(max(points, -100_000), 100_000) * 2).rounded()) : 0
  }

  static let zero = Half(0)

  /// As CSS says it: `12`, `12.5`.
  var css: String { halves % 2 == 0 ? String(halves / 2) : "\(Double(halves) / 2)" }
}

struct Place: Sendable, Hashable {
  var x: Half
  var y: Half
  var width: Half
  var height: Half

  init(_ rect: CGRect) {
    x = Half(rect.minX)
    y = Half(rect.minY)
    width = Half(rect.width)
    height = Half(rect.height)
  }

  var isEmpty: Bool { width.halves <= 0 || height.halves <= 0 }
}

/// A colour, eight bits each: red, green, blue, and how much of it there is.
struct Ink: Sendable, Hashable {
  let rgba: UInt32

  init(red: CGFloat, green: CGFloat, blue: CGFloat, alpha: CGFloat) {
    func byte(_ part: CGFloat) -> UInt32 { part.isFinite ? UInt32((min(max(part, 0), 1) * 255).rounded()) : 0 }
    rgba = byte(red) << 24 | byte(green) << 16 | byte(blue) << 8 | byte(alpha)
  }

  var isClear: Bool { rgba & 0xFF < 3 }

  var css: String {
    let whole = rgba & 0xFF == 0xFF
    let hex = String(whole ? rgba >> 8 : rgba, radix: 16)
    return "#" + String(repeating: "0", count: (whole ? 6 : 8) - hex.count) + hex
  }
}

/// One part of a screen, as one look at the app's layers found it: what is sent of it, and nothing more.
///
/// A part whose words or picture the app has not said may be shown has only its place here: its letters and
/// pixels were never read (`Look`).
struct Part: Sendable, Hashable {
  enum What: Sendable, Hashable {
    /// A box: its colours, corners and edge.
    case box
    /// A box that cuts what is in it at its edge.
    case clip
    /// A part that scrolls: what is in it, moved by this much.
    case scroll(x: Half, y: Half)
    /// Glass or a blur: what is behind it, dimmed.
    case glass
    /// Words kept back: a bar where they are, or one for each line of them.
    case words
    case lines
    /// A picture kept back: a grey box where it is.
    case image
    /// A field, or a part the app keeps back: a panel, and nothing of what is in it.
    case hidden
    /// Shown, as the app said it may be: which of the pictures taken of it.
    case picture(Int)
  }

  /// Which layer it is, among those of its look.
  var key: UInt
  /// The part it is in: its place in the look's list, or none for one on the screen itself.
  var parent: Int?
  var what: What
  var place: Place
  var fill: Ink?
  /// More colours than one, from the first to the last.
  var shades: [Ink] = []
  var corner: Half = .zero
  var edge: Ink?
  var edgeWidth: Half = .zero
  /// How much of it there is, of 255.
  var there: UInt8 = 255
}

/// A screen at one moment: its parts in the order they are painted, each after the part it is in.
struct Sheet: Sendable, Equatable {
  var width: Int
  var height: Int
  var dark: Bool
  var parts: [Part]
}

/// The pixels of a part the app shows, as they were read: painted once, sent once.
struct Pixels: Sendable {
  let number: Int
  let width: Int
  let height: Int
  /// Red, green, blue, alpha, a byte each, the colours already dimmed by the alpha.
  let bytes: [UInt8]
  /// What is in it: two of the same words are one picture on the wire.
  let hash: Int

  init(number: Int, width: Int, height: Int, bytes: [UInt8]) {
    self.number = number
    self.width = width
    self.height = height
    self.bytes = bytes
    var hasher = Hasher()
    hasher.combine(width)
    hasher.combine(height)
    bytes.withUnsafeBytes { hasher.combine(bytes: $0) }
    hash = hasher.finalize()
  }
}
