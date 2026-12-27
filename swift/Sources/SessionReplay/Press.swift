// Written by @turbotobias/nononono from Press: change the machine, not this file.

nonisolated enum Press {
    static let TAP_MS: Int64 = 600

    enum State: Equatable, Sendable {
        case up
        case hidden
        case down(x: Int64, y: Int64, since: Int64)
        case dragged(x: Int64, y: Int64)
    }

    enum Event: Equatable, Sendable {
        case came(x: Int64, y: Int64)
        case kept
        case strayed
        case moved(x: Int64, y: Int64)
        case gone(whole: Bool)
        case lost
    }

    enum Command: Equatable, Sendable {
        case start(x: Int64, y: Int64)
        case end(x: Int64, y: Int64)
        case tap(x: Int64, y: Int64)
    }

    typealias Refusal = Never

    typealias Work = Never

    /// When this state wants waking: the one timer a host keeps.
    static func due(_ state: State) -> Int64? {
        nil
    }

    /// Runs every deadline up to `now`; true when the state moved.
    @discardableResult
    static func wake(_ state: inout State, now: Int64, tell: (Command) -> Void) -> Bool {
        false
    }

    /// Answers an event, deadlines already past first; true when the state moved.
    @discardableResult
    static func step(_ state: inout State, _ event: Event, now: Int64, tell: (Command) -> Void) -> Bool {
        let woke = wake(&state, now: now, tell: tell)
        let next: State
        switch (state, event) {
        case (.up, .came(x: let e_x, y: let e_y)):
            tell(Command.start(x: e_x, y: e_y))
            next = State.down(x: e_x, y: e_y, since: now)
        case (.up, .kept):
            next = State.hidden
        case (.up, .lost):
            next = State.up
        case (.hidden, .came(x: let e_x, y: let e_y)):
            tell(Command.start(x: e_x, y: e_y))
            next = State.down(x: e_x, y: e_y, since: now)
        case (.hidden, .kept):
            next = State.hidden
        case (.hidden, .gone):
            next = State.up
        case (.hidden, .lost):
            next = State.up
        case (.down, .came(x: let e_x, y: let e_y)):
            tell(Command.start(x: e_x, y: e_y))
            next = State.down(x: e_x, y: e_y, since: now)
        case (.down, .kept):
            next = State.hidden
        case (.down(x: let s_x, y: let s_y, since: _), .strayed):
            next = State.dragged(x: s_x, y: s_y)
        case (.down(x: let s_x, y: let s_y, since: let s_since), .gone(whole: let e_whole)):
            if e_whole && (now - s_since) < TAP_MS {
                tell(Command.end(x: s_x, y: s_y))
                tell(Command.tap(x: s_x, y: s_y))
                next = State.up
            } else {
                tell(Command.end(x: s_x, y: s_y))
                next = State.up
            }
        case (.down, .lost):
            next = State.up
        case (.dragged, .came(x: let e_x, y: let e_y)):
            tell(Command.start(x: e_x, y: e_y))
            next = State.down(x: e_x, y: e_y, since: now)
        case (.dragged, .kept):
            next = State.hidden
        case (.dragged, .moved(x: let e_x, y: let e_y)):
            next = State.dragged(x: e_x, y: e_y)
        case (.dragged(x: let s_x, y: let s_y), .gone):
            tell(Command.end(x: s_x, y: s_y))
            next = State.up
        case (.dragged, .lost):
            next = State.up
        default:
            return woke
        }
        let moved = next != state
        state = next
        return woke || moved
    }

    /// What runs while the machine is in this state, and stops when it leaves.
    static func work(_ state: State) -> [Work] {
        []
    }
}
