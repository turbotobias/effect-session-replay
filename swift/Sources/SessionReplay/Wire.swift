/// An event of the wire (`src/domain/dom.ts`), by what it is of. A native visit is a page whose body holds the
/// app's parts, so every player of the DOM format plays it.
struct WireEvent: Sendable, Equatable {
  let at: Int
  let what: What

  enum What: Sendable, Equatable {
    /// A screen opened: its name as a page's address, and the window's size.
    case screen(path: String, width: Int, height: Int)
    /// The whole page, as it is.
    case page(Json)
    case change(Change)
    case touch(Touch, x: Int, y: Int)
    /// Where a finger went, each `ago` ms before the event.
    case moves([Move])
    case mark(StoryMark)
    /// Somebody still had the app open.
    case alive
  }

  enum Touch: Int, Sendable {
    case click = 2
    case start = 7
    case end = 9
  }

  struct Move: Sendable, Equatable {
    let x: Int
    let y: Int
    let ago: Int
  }

  var json: Json {
    let (type, data) = said
    return .object([.init("type", .int(type)), .init("data", data), .init("timestamp", .int(at))])
  }

  private var said: (Int, Json) {
    switch what {
    case .screen(let path, let width, let height):
      (4, .object([.init("href", .string("app://" + (path.hasPrefix("/") ? path : "/" + path))), .init("width", .int(width)), .init("height", .int(height))]))
    case .page(let node):
      (2, .object([.init("node", node), .init("initialOffset", .object([.init("left", .int(0)), .init("top", .int(0))]))]))
    case .change(let change): (3, change.json)
    case .touch(let touch, let x, let y):
      (3, .object([
        .init("source", .int(2)), .init("type", .int(touch.rawValue)), .init("id", .int(Change.bodyId)), .init("x", .int(x)),
        .init("y", .int(y)), .init("pointerType", .int(2)),
      ]))
    case .moves(let moves):
      (3, .object([
        .init("source", .int(6)),
        .init("positions", .array(moves.map {
          .object([.init("x", .int($0.x)), .init("y", .int($0.y)), .init("id", .int(Change.bodyId)), .init("timeOffset", .int(-$0.ago))])
        })),
      ]))
    case .mark(let mark): (5, .object([.init("tag", .string("story")), .init("payload", mark.json)]))
    case .alive: (5, .object([.init("tag", .string("alive")), .init("payload", .object([]))]))
    }
  }
}

/// What changed on the page since the look before.
struct Change: Sendable, Equatable {
  var removes: [Remove] = []
  var adds: [Add] = []
  var attributes: [Attributes] = []

  struct Remove: Sendable, Equatable {
    let parent: Int
    let id: Int
  }

  struct Add: Sendable, Equatable {
    let parent: Int
    /// The one it goes before: at its parent's end without.
    let next: Int?
    let node: Json
  }

  struct Attributes: Sendable, Equatable {
    let id: Int
    let fields: [Json.Field]
  }

  static let documentId = 1
  static let headId = 4
  static let bodyId = 5

  var isEmpty: Bool { removes.isEmpty && adds.isEmpty && attributes.isEmpty }

  var json: Json {
    .object([
      .init("source", .int(0)), .init("texts", .array([])),
      .init("attributes", .array(attributes.map { .object([.init("id", .int($0.id)), .init("attributes", .object($0.fields))]) })),
      .init("removes", .array(removes.map { .object([.init("parentId", .int($0.parent)), .init("id", .int($0.id))]) })),
      .init("adds", .array(adds.map { add in
        .object([
          .init("parentId", .int(add.parent)),
          // The wire says none as `null`.
          .init("nextId", add.next.map(Json.int) ?? .null), .init("node", add.node),
        ])
      })),
    ])
  }
}
