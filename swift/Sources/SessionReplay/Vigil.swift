// Written by @turbotobias/nononono from Vigil: change the machine, not this file.

nonisolated enum Vigil {
    static let BLIND_MS: Int64 = 250

    enum State: Equatable, Sendable {
        case calm(from: Int64)
        case waiting(until: Int64)
        case asleep
        case ended
    }

    enum Event: Equatable, Sendable {
        case early
        case touched(at: Int64)
        case looked(wait: Int64, more: Bool)
        case blind(more: Bool)
        case left
        case came
        case end
    }

    typealias Command = Never

    typealias Refusal = Never

    typealias Work = Never

    /// When this state wants waking: the one timer a host keeps.
    static func due(_ state: State) -> Int64? {
        switch state {
        case .waiting(until: let s_until): return .some(s_until)
        default: return nil
        }
    }

    private static func fire(_ state: State, now: Int64) -> State? {
        switch state {
        case .waiting(until: let s_until):
            return State.calm(from: s_until)
        default: return nil
        }
    }

    /// Runs every deadline up to `now`; true when the state moved.
    @discardableResult
    static func wake(_ state: inout State, now: Int64, tell: (Command) -> Void = { _ in }) -> Bool {
        var moved = false
        for _ in 0..<64 {
            guard let at = due(state), at <= now else { break }
            if let next = fire(state, now: now) {
                moved = moved || next != state
                state = next
            }
        }
        return moved
    }

    /// Answers an event, deadlines already past first; true when the state moved.
    @discardableResult
    static func step(_ state: inout State, _ event: Event, now: Int64, tell: (Command) -> Void = { _ in }) -> Bool {
        let woke = wake(&state, now: now)
        let next: State
        switch (state, event) {
        case (.calm(from: let s_from), .early):
            next = State.waiting(until: s_from)
        case (.calm, .touched(at: let e_at)):
            next = State.calm(from: e_at)
        case (.calm, .looked(wait: let e_wait, more: let e_more)):
            if e_more {
                next = State.waiting(until: now + e_wait)
            } else {
                next = State.calm(from: now + e_wait)
            }
        case (.calm, .blind(more: let e_more)):
            if e_more {
                next = State.waiting(until: now + BLIND_MS)
            } else {
                next = State.calm(from: now + BLIND_MS)
            }
        case (.calm, .left):
            next = State.asleep
        case (.calm, .came):
            next = State.calm(from: now)
        case (.calm, .end):
            next = State.ended
        case (.waiting, .touched(at: let e_at)):
            next = State.waiting(until: e_at)
        case (.waiting, .looked(wait: let e_wait, more: let e_more)):
            if e_more {
                next = State.waiting(until: now + e_wait)
            } else {
                next = State.calm(from: now + e_wait)
            }
        case (.waiting, .blind(more: let e_more)):
            if e_more {
                next = State.waiting(until: now + BLIND_MS)
            } else {
                next = State.calm(from: now + BLIND_MS)
            }
        case (.waiting, .left):
            next = State.asleep
        case (.waiting, .came):
            next = State.calm(from: now)
        case (.waiting, .end):
            next = State.ended
        case (.asleep, .left):
            next = State.asleep
        case (.asleep, .came):
            next = State.calm(from: now)
        case (.asleep, .end):
            next = State.ended
        case (.ended, .left):
            return woke
        case (.ended, .came):
            return woke
        case (.ended, .end):
            next = State.ended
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
