import CoreGraphics
import Testing

@testable import SessionReplay

/// The page as a player builds it from the wire: enough of one to hold the recorder's changes to what it saw.
private struct Played {
  final class Element {
    let id: Int
    var attributes: [String: String]
    var children: [Element] = []
    init(id: Int, attributes: [String: String]) {
      self.id = id
      self.attributes = attributes
    }
  }

  private(set) var elements: [Int: Element] = [:]

  init(_ page: Json) { _ = grow(page) }

  private mutating func grow(_ json: Json) -> Element {
    var element = Element(id: 0, attributes: [:])
    var children: [Json] = []
    if case .object(let fields) = json {
      for field in fields {
        switch (field.name, field.value) {
        case ("id", .int(let id)): element = Element(id: id, attributes: element.attributes)
        case ("attributes", .object(let said)):
          for one in said { if case .string(let value) = one.value { element.attributes[one.name] = value } }
        case ("childNodes", .array(let said)): children = said
        default: break
        }
      }
    }
    element.children = children.map { grow($0) }
    elements[element.id] = element
    return element
  }

  mutating func apply(_ change: Change) throws {
    for gone in change.removes {
      let parent = try #require(elements[gone.parent])
      let at = try #require(parent.children.firstIndex { $0.id == gone.id }, "nothing to take out")
      parent.children.remove(at: at)
    }
    for add in change.adds {
      let parent = try #require(elements[add.parent], "its parent is not there yet")
      let at = try add.next.map { next in try #require(parent.children.firstIndex { $0.id == next }, "its neighbour is not there yet") }
      parent.children.insert(grow(add.node), at: at ?? parent.children.count)
    }
    for one in change.attributes {
      let element = try #require(elements[one.id])
      for field in one.fields { if case .string(let value) = field.value { element.attributes[field.name] = value } }
    }
  }

  /// What a person would see: every element under the body, by its style and class, in order.
  var seen: String { elements[Change.bodyId].map { Self.said($0, 0) } ?? "" }

  private static func said(_ element: Element, _ depth: Int) -> String {
    let own = String(repeating: " ", count: depth) + [element.attributes["class"], element.attributes["style"], element.attributes["rr_width"]].map { $0.flatMap { $0.isEmpty ? nil : $0 } ?? "-" }.joined(separator: "|")
    return ([own] + element.children.map { said($0, depth + 1) }).joined(separator: "\n")
  }
}

private func part(_ key: UInt, _ what: Part.What = .box, in parent: Int? = nil, y: CGFloat = 0, fill: Ink? = nil) -> Part {
  Part(key: key, parent: parent, what: what, place: Place(CGRect(x: 0, y: y, width: 100, height: 20)), fill: fill)
}

private func sheet(_ parts: [Part]) -> Sheet { Sheet(width: 402, height: 874, dark: false, parts: parts) }

@Suite struct PageTests {
  @Test func `a look at the same screen changes nothing`() {
    var page = Page()
    let same = sheet([part(1), part(2, .scroll(x: Half(0), y: Half(40))), part(3, .words, in: 1)])
    _ = page.whole(same)
    #expect(page.changed(to: same).isEmpty)
  }

  @Test func `a list scrolled is one change`() {
    var page = Page()
    let rows = (0..<30).map { part(UInt(10 + $0), .words, in: 0, y: CGFloat($0) * 44) }
    _ = page.whole(sheet([part(1, .scroll(x: .zero, y: .zero))] + rows))
    let change = page.changed(to: sheet([part(1, .scroll(x: .zero, y: Half(120)))] + rows))
    #expect(change.adds.isEmpty && change.removes.isEmpty)
    #expect(change.attributes.count == 1)
    #expect(change.json.text().contains("translate(0px,-120px)"))
  }

  @Test func `one row moved is one row, not the list`() {
    let stay = Page.staying(had: [1, 2, 3, 4, 5], coming: [2, 3, 4, 5, 1]) { _, _ in true }
    #expect(stay == [2, 3, 4, 5])
  }

  @Test(arguments: 0..<60) func `whatever changes, the page played is the page as it is`(seed: Int) throws {
    var dice = Dice(state: UInt64(seed) &* 7_919 &+ 1)
    var kept = Page()
    var now = sheet(dice.parts())
    var played = Played(kept.whole(now))
    for _ in 0..<12 {
      now = sheet(dice.parts())
      try played.apply(kept.changed(to: now))
      var fresh = Page()
      #expect(played.seen == Played(fresh.whole(now)).seen)
    }
  }

  @Test func `a picture is sent once, however often it is seen`() {
    var page = Page()
    page.learn(number: 1, hash: 42, css: "data:a")
    page.learn(number: 2, hash: 42, css: "data:b")
    let first = page.whole(sheet([part(1, .picture(1)), part(2, .picture(2))])).text()
    #expect(first.components(separatedBy: "\"p p1\"").count == 3)
    #expect(first.components(separatedBy: "data:a").count == 2)
  }

  @Test func `a page said whole again has the pictures on it, and another's when it is back`() {
    var page = Page()
    page.learn(number: 1, hash: 1, css: "data:a")
    page.learn(number: 2, hash: 2, css: "data:b")
    let (one, two) = (sheet([part(1, .picture(1))]), sheet([part(1, .picture(2))]))
    #expect(!page.whole(one).text().contains("data:b"))
    #expect(page.changed(to: two).json.text().contains("data:b"))
    #expect(!page.changed(to: one).json.text().contains("data:"))
    let again = page.whole(two).text()
    #expect(again.contains("data:b") && !again.contains("data:a"))
    #expect(page.changed(to: one).json.text().contains("data:a"))
  }

  @Test func `a part kept back says its size alone`() {
    var page = Page()
    let said = page.whole(sheet([part(1, .hidden)])).text()
    #expect(said.contains(#""rr_width":"100px","rr_height":"20px""#))
  }
}

/// A screen made at random, the same for the same seed: parts that come, go, move, change and change places.
private struct Dice {
  var state: UInt64
  mutating func roll(_ most: Int) -> Int {
    state ^= state << 13
    state ^= state >> 7
    state ^= state << 17
    return Int(state % UInt64(most))
  }
  mutating func parts() -> [Part] {
    var out: [Part] = []
    var held: [Int] = []
    var keys = Array(UInt(1)...14)
    for _ in 0..<(3 + roll(10)) {
      let key = keys.remove(at: roll(keys.count))
      let what: Part.What = [.box, .clip, .scroll(x: .zero, y: Half(CGFloat(roll(50)))), .words, .hidden, .glass][roll(6)]
      let parent = held.isEmpty || roll(3) == 0 ? nil : held[roll(held.count)]
      out.append(part(key, what, in: parent, y: CGFloat(roll(5) * 10), fill: roll(2) == 0 ? Ink(red: 1, green: 0, blue: 0, alpha: 1) : nil))
      switch what {
      case .clip, .scroll: held.append(out.count - 1)
      case .box, .glass, .words, .lines, .image, .hidden, .picture: break
      }
    }
    return out
  }
}
