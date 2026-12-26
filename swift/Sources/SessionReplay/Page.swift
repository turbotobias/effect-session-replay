import CoreGraphics

/// The page a visit is played on, as the parts of the screen make it: each look, turned into what changed since
/// the last (`WireEvent`).
///
/// A layer that stands where it stood, in the part it was in, keeps its element, so a list scrolled is one
/// change, a row that comes is that row, and a screen nobody touched is nothing at all.
struct Page: Sendable {
  /// A part that is on the page: its elements, and what it was.
  private struct Node: Sendable {
    /// Its own element, and the one what is in it goes into: a part that scrolls has two.
    let id: Int
    let inner: Int
    var part: Part
    let parent: UInt?
    var children: [UInt]
  }

  private var nodes: [UInt: Node] = [:]
  private var roots: [UInt] = []
  private var dark: Bool?
  /// Given to an element once and never again: what a player learnt of an id stays true.
  private var lastId = 100
  /// Which class shows which of the pictures taken, by its number, and by what is in it.
  private var classes: [Int: Int] = [:]
  private var known: [Int: Int] = [:]
  /// The rule of each class, and the classes whose rule is on the page: it goes there with the first part that shows it.
  private var rules: [Int: String] = [:]
  private var there: Set<Int> = []
  private var weight = 0

  /// All the pictures since recording began, in characters. Past it a new one stays kept back: the memory is the app's.
  static let picturesMost = 12_000_000

  /// The pixels of a picture made ready: a rule for each new one, and the same class for one seen before.
  mutating func learn(number: Int, hash: Int, css address: @autoclosure () -> String?) {
    if let same = known[hash] {
      classes[number] = same
      return
    }
    guard weight < Self.picturesMost, let address = address() else { return }
    let made = known.count + 1
    known[hash] = made
    classes[number] = made
    let rule = ".p\(made){background-image:url(\(address))}"
    rules[made] = rule
    weight += rule.utf8.count
  }

  /// The rules `sheet` needs and the page has not.
  private mutating func missing(for sheet: Sheet) -> [(id: Int, css: String)] {
    var made: [(id: Int, css: String)] = []
    for part in sheet.parts {
      guard case .picture(let number) = part.what, let name = classes[number], let css = rules[name] else { continue }
      guard there.insert(name).inserted else { continue }
      made.append((id: nextId(), css: css))
    }
    return made
  }

  private mutating func nextId() -> Int {
    lastId += 1
    return lastId
  }

  /* ── The whole page ─────────────────────────────────────────────────────── */

  /// The page as `sheet` has it, whole: a visit's first, and the first after a chunk was lost.
  mutating func whole(_ sheet: Sheet) -> Json {
    nodes = [:]
    roots = []
    dark = nil
    // Only the pictures on this screen: another's go again when it is back.
    there = []
    let sheets = missing(for: sheet)
    let change = changed(to: sheet)
    var inside: [Int: [Json]] = [:]
    // Each part's own were said before it was: from the last to the first, each has all it holds.
    for add in change.adds.reversed() {
      inside[add.parent, default: []].append(Page.filled(add.node, with: inside))
    }
    func element(_ id: Int, _ tag: String, _ attributes: [Json.Field], _ children: [Json]) -> Json {
      .object([
        .init("type", .int(2)), .init("id", .int(id)), .init("tagName", .string(tag)), .init("attributes", .object(attributes)),
        .init("childNodes", .array(children)),
      ])
    }
    let base = Page.style((id: 6, css: Page.look))
    let head = element(Change.headId, "head", [], [base] + sheets.map(Page.style))
    let body = element(Change.bodyId, "body", [.init("class", .string(sheet.dark ? "d" : "l"))], inside[Change.bodyId] ?? [])
    let kind: Json = .object([
      .init("type", .int(1)), .init("id", .int(2)), .init("name", .string("html")), .init("publicId", .string("")), .init("systemId", .string("")),
    ])
    return .object([
      .init("type", .int(0)), .init("id", .int(Change.documentId)), .init("childNodes", .array([kind, element(3, "html", [], [head, body])])),
    ])
  }

  /// A node with what goes into it, and into the one inside it.
  private static func filled(_ node: Json, with inside: [Int: [Json]]) -> Json {
    guard case .object(let fields) = node else { return node }
    var id = 0
    var had: [Json] = []
    for field in fields {
      if field.name == "id", case .int(let said) = field.value { id = said }
      if field.name == "childNodes", case .array(let said) = field.value { had = said.map { filled($0, with: inside) } }
    }
    let children = had + (inside[id] ?? [])
    return .object(fields.map { $0.name == "childNodes" ? .init("childNodes", .array(children)) : $0 })
  }

  /* ── What changed ───────────────────────────────────────────────────────── */

  /// The page moved on to `sheet`, and what that took.
  mutating func changed(to sheet: Sheet) -> Change {
    var children: [UInt?: [Int]] = [:]
    for (at, part) in sheet.parts.enumerated() {
      children[part.parent.map { sheet.parts[$0].key }, default: []].append(at)
    }
    var change = Change()
    change.adds = missing(for: sheet).map { Change.Add(parent: Change.headId, next: nil, node: Page.style($0)) }
    var next: [UInt: Node] = [:]
    next.reserveCapacity(sheet.parts.count)

    /// The parts in `parent`, against those it had: those that stay, changed where they stand; the rest gone; the new put in.
    func settle(_ parent: UInt?, into element: Int, had: [UInt]) -> [UInt] {
      let coming = children[parent] ?? []
      let stay = Page.staying(had: had, coming: coming.map { sheet.parts[$0].key }) { key, place in
        guard let node = nodes[key], node.parent == parent else { return false }
        return Page.sameKind(node.part, sheet.parts[coming[place]])
      }
      for key in had where !stay.contains(key) {
        if let node = nodes[key] { change.removes.append(.init(parent: element, id: node.id)) }
      }
      var before: Int?
      for at in coming.reversed() {
        let part = sheet.parts[at]
        if stay.contains(part.key), let node = nodes[part.key] {
          if node.part != part { restyle(node, to: part) }
          let own = settle(part.key, into: node.inner, had: node.children)
          next[part.key] = Node(id: node.id, inner: node.inner, part: part, parent: parent, children: own)
          before = node.id
        } else {
          before = put(at, into: element, before: before, parent: parent)
        }
      }
      return coming.map { sheet.parts[$0].key }
    }

    /// A part put on the page, and all it holds. It goes in before those after it: they are there by then.
    func put(_ at: Int, into element: Int, before: Int?, parent: UInt?) -> Int {
      let part = sheet.parts[at]
      let id = nextId()
      let twice = if case .scroll = part.what { true } else { part.what == .hidden }
      let inner = twice ? nextId() : id
      change.adds.append(.init(parent: element, next: before, node: node(part, id: id, inner: inner)))
      var last: Int?
      let own = children[part.key] ?? []
      for child in own.reversed() { last = put(child, into: inner, before: last, parent: part.key) }
      next[part.key] = Node(id: id, inner: inner, part: part, parent: parent, children: own.map { sheet.parts[$0].key })
      return id
    }

    func restyle(_ node: Node, to part: Part) {
      let (was, now) = (style(node.part), style(part))
      var fields: [Json.Field] = []
      if was != now { fields.append(.init("style", .string(now))) }
      let (before, after) = (named(node.part), named(part))
      if before != after { fields.append(.init("class", .string(after))) }
      if !fields.isEmpty { change.attributes.append(.init(id: node.id, fields: fields)) }
      let (moved, to) = (Page.moved(node.part), Page.moved(part))
      if moved != to { change.attributes.append(.init(id: node.inner, fields: [.init("style", .string(to))])) }
    }

    roots = settle(nil, into: Change.bodyId, had: roots)
    nodes = next
    if let dark, dark != sheet.dark {
      change.attributes.append(.init(id: Change.bodyId, fields: [.init("class", .string(sheet.dark ? "d" : "l"))]))
    }
    dark = sheet.dark
    return change
  }

  /// Which of those a part had stay where they stand: the most that keep their order, so one row moved is one row.
  static func staying(had: [UInt], coming: [UInt], fits: (_ key: UInt, _ place: Int) -> Bool) -> Set<UInt> {
    let places = Dictionary(coming.enumerated().map { ($0.element, $0.offset) }, uniquingKeysWith: { first, _ in first })
    let kept = had.compactMap { key in places[key].flatMap { fits(key, $0) ? (key: key, at: $0) : nil } }
    // The longest run of them that rises: `ends[n]` is the last of the best run of n + 1.
    var ends: [Int] = []
    var before = [Int?](repeating: nil, count: kept.count)
    for (index, one) in kept.enumerated() {
      var (low, high) = (0, ends.count)
      while low < high {
        let middle = (low + high) / 2
        if kept[ends[middle]].at < one.at { low = middle + 1 } else { high = middle }
      }
      before[index] = low > 0 ? ends[low - 1] : nil
      if low == ends.count { ends.append(index) } else { ends[low] = index }
    }
    var stay = Set<UInt>()
    var at = ends.last
    while let index = at {
      stay.insert(kept[index].key)
      at = before[index]
    }
    return stay
  }

  /// Whether a part can go on in the element it had: a panel cannot change its size, nor a box begin to scroll.
  private static func sameKind(_ was: Part, _ now: Part) -> Bool {
    switch (was.what, now.what) {
    case (.scroll, .scroll): true
    case (.scroll, _), (_, .scroll): false
    case (.hidden, .hidden): was.place.width == now.place.width && was.place.height == now.place.height
    case (.hidden, _), (_, .hidden): false
    default: true
    }
  }

  /* ── An element ─────────────────────────────────────────────────────────── */

  private func node(_ part: Part, id: Int, inner: Int) -> Json {
    func div(_ id: Int, _ attributes: [Json.Field], _ children: [Json]) -> Json {
      .object([
        .init("type", .int(2)), .init("id", .int(id)), .init("tagName", .string("div")), .init("attributes", .object(attributes)),
        .init("childNodes", .array(children)),
      ])
    }
    var attributes: [Json.Field] = [.init("style", .string(style(part)))]
    let name = named(part)
    if !name.isEmpty { attributes.append(.init("class", .string(name))) }
    var held: [Json] = []
    if case .scroll = part.what { held = [div(inner, [.init("style", .string(Page.moved(part)))], [])] }
    // As the web's recorder says a part left out: its size alone. A player draws it as a panel that says so.
    if part.what == .hidden {
      held = [div(inner, [.init("rr_width", .string(part.place.width.css + "px")), .init("rr_height", .string(part.place.height.css + "px"))], [])]
    }
    return div(id, attributes, held)
  }

  private func named(_ part: Part) -> String {
    switch part.what {
    case .box, .hidden: ""
    case .clip, .scroll: "c"
    case .glass: "g"
    case .words: "w"
    case .lines: "n"
    case .image: "i"
    case .picture(let number): classes[number].map { "p p\($0)" } ?? "w"
    }
  }

  private func style(_ part: Part) -> String {
    let place = part.place
    var css = "left:\(place.x.css)px;top:\(place.y.css)px;width:\(place.width.css)px;height:\(place.height.css)px"
    if part.shades.count > 1 {
      css += ";background:linear-gradient(\(part.shades.map(\.css).joined(separator: ",")))"
    } else if let fill = part.fill {
      css += ";background-color:\(fill.css)"
    }
    if part.corner.halves > 0 { css += ";border-radius:\(part.corner.css)px" }
    if let edge = part.edge, part.edgeWidth.halves > 0 { css += ";border:\(part.edgeWidth.css)px solid \(edge.css)" }
    if part.there < 255 { css += ";opacity:\(Double((Double(part.there) / 2.55).rounded()) / 100)" }
    return css
  }

  private static func moved(_ part: Part) -> String {
    guard case .scroll(let x, let y) = part.what else { return "" }
    return "transform:translate(\(Half(-CGFloat(x.halves) / 2).css)px,\(Half(-CGFloat(y.halves) / 2).css)px)"
  }

  private static func style(_ sheet: (id: Int, css: String)) -> Json {
    .object([
      .init("type", .int(2)), .init("id", .int(sheet.id)), .init("tagName", .string("style")),
      .init("attributes", .object([.init("_cssText", .string(sheet.css))])), .init("childNodes", .array([])),
    ])
  }

  /// How each kind of part looks. A bar stands in the middle of the line its words had.
  static let look =
    "html,body{margin:0;height:100%;overflow:hidden;background:#fff}body.d{background:#000}"
    + "body div{position:absolute;box-sizing:border-box}.c{overflow:hidden}"
    + ".w{border-radius:8px;padding:4px 2px;background-image:linear-gradient(#80808059,#80808059),none;background-clip:content-box,border-box}"
    + ".n{background-image:repeating-linear-gradient(#0000 0 5px,#80808059 5px 16px,#0000 16px 21px)}"
    + ".i{background-image:linear-gradient(#80808040,#80808040)}"
    + ".g{background-color:#ffffffb3;backdrop-filter:blur(8px)}.d .g{background-color:#282828b3}"
    + ".p{background-size:100% 100%;background-repeat:no-repeat}"
}
