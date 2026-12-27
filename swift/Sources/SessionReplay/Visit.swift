// Written by @turbotobias/nononono from Visit: change the machine, not this file.

nonisolated enum Visit {
    static let GAP_MS: Int64 = 1800000
    static let REFUSALS: Int64 = 3
    static let LAST: Int64 = 4999

    enum Next: String, Equatable, Sendable {
        case on = "on"
        case over = "over"
        case new = "new"
    }

    struct Far: Equatable, Sendable {
        var next: Next
        var made: Int64
        var refused: Int64
        var left: Optional<Int64>
        var flush: Optional<Int64>
    }

    enum State: Equatable, Sendable {
        case resting(far: Far)
        case asking(far: Far, seq: Int64)
        case sending(far: Far, seq: Int64)
        case waiting(far: Far, seq: Int64, until: Int64)
        case stopping(seq: Int64, forget: Bool)
        case stopped
        case forgetting(tries: Int64)
        case pausing(tries: Int64, until: Int64)
        case ended
    }

    enum Event: Equatable, Sendable {
        case looked(at: Int64)
        case gathered(wait: Int64)
        case packed(much: Bool)
        case heavy
        case full
        case away(at: Int64)
        case back(at: Int64)
        case stop(forget: Bool)
        case allowed
        case denied
        case taken(next: Int64)
        case through
        case gone
        case refused
        case unheard(wait: Int64)
        case settled
        case unforgotten(wait: Int64)
    }

    enum Command: Equatable, Sendable {
        case begin(at: Int64)
        case pack
        case sent(seq: Int64)
        case drop(but: Optional<Int64>)
        case whole
        case returned(at: Int64, away: Int64)
        case clear
    }

    typealias Refusal = Never

    enum Work: Equatable, Sendable {
        case ask(seq: Int64)
        case send(seq: Int64)
        case forget(tries: Int64)
    }

    private static func sooner(_ at: Int64?, _ than: Int64?) -> Bool {
        guard let at else { return false }
        guard let than else { return true }
        return at < than
    }

    /// When this state wants waking: the one timer a host keeps.
    static func due(_ state: State) -> Int64? {
        switch state {
        case .resting(far: let s_far): return s_far.flush
        case .asking(far: let s_far, seq: _): return s_far.flush
        case .sending(far: let s_far, seq: _): return s_far.flush
        case .waiting(far: let s_far, seq: _, until: let s_until): return [s_far.flush, .some(s_until)].compactMap { $0 }.min()
        case .pausing(tries: _, until: let s_until): return .some(s_until)
        default: return nil
        }
    }

    private static func fire(_ state: State, now: Int64, tell: (Command) -> Void) -> State? {
        switch state {
        case .resting(far: let s_far):
            tell(Command.pack)
            return State.resting(far: Far(next: s_far.next, made: s_far.made, refused: s_far.refused, left: s_far.left, flush: .none))
        case .asking(far: let s_far, seq: let s_seq):
            tell(Command.pack)
            return State.asking(far: Far(next: s_far.next, made: s_far.made, refused: s_far.refused, left: s_far.left, flush: .none), seq: s_seq)
        case .sending(far: let s_far, seq: let s_seq):
            tell(Command.pack)
            return State.sending(far: Far(next: s_far.next, made: s_far.made, refused: s_far.refused, left: s_far.left, flush: .none), seq: s_seq)
        case .waiting(far: let s_far, seq: let s_seq, until: let s_until):
            var at: Int64? = s_far.flush
            var first = 0
            if sooner(.some(s_until), at) {
                at = .some(s_until)
                first = 1
            }
            switch first {
            case 1:
                return State.asking(far: s_far, seq: s_seq)
            default:
                tell(Command.pack)
                return State.waiting(far: Far(next: s_far.next, made: s_far.made, refused: s_far.refused, left: s_far.left, flush: .none), seq: s_seq, until: s_until)
            }
        case .pausing(tries: let s_tries, until: _):
            return State.forgetting(tries: s_tries)
        default: return nil
        }
    }

    /// Runs every deadline up to `now`; true when the state moved.
    @discardableResult
    static func wake(_ state: inout State, now: Int64, tell: (Command) -> Void) -> Bool {
        var moved = false
        for _ in 0..<64 {
            guard let at = due(state), at <= now else { break }
            if let next = fire(state, now: now, tell: tell) {
                moved = moved || next != state
                state = next
            }
        }
        return moved
    }

    /// Answers an event, deadlines already past first; true when the state moved.
    @discardableResult
    static func step(_ state: inout State, _ event: Event, now: Int64, tell: (Command) -> Void) -> Bool {
        let woke = wake(&state, now: now, tell: tell)
        let next: State
        switch (state, event) {
        case (.resting(far: let s_far), .looked(at: let e_at)):
            if s_far.next == Next.new {
                tell(Command.begin(at: e_at))
                next = State.resting(far: Far(next: Next.on, made: 0, refused: 0, left: .none, flush: .none))
            } else {
                return woke
            }
        case (.resting(far: let s_far), .gathered(wait: let e_wait)):
            if s_far.next == Next.on && !((s_far.flush != nil ? true : false)) {
                next = State.resting(far: Far(next: s_far.next, made: s_far.made, refused: s_far.refused, left: s_far.left, flush: .some((now + e_wait))))
            } else {
                return woke
            }
        case (.resting(far: let s_far), .packed):
            if s_far.next == Next.on {
                next = State.asking(far: Far(next: s_far.made < LAST ? s_far.next : Next.over, made: s_far.made + 1, refused: s_far.refused, left: s_far.left, flush: .none), seq: s_far.made)
            } else {
                return woke
            }
        case (.resting(far: let s_far), .heavy):
            if s_far.next == Next.on {
                if (s_far.refused + 1) >= REFUSALS {
                    tell(Command.drop(but: .none))
                    next = State.resting(far: Far(next: Next.over, made: s_far.made, refused: s_far.refused, left: s_far.left, flush: .none))
                } else {
                    tell(Command.drop(but: .none))
                    tell(Command.whole)
                    next = State.resting(far: Far(next: s_far.next, made: s_far.made, refused: s_far.refused + 1, left: s_far.left, flush: .none))
                }
            } else {
                return woke
            }
        case (.resting(far: let s_far), .full):
            if s_far.next == Next.on {
                next = State.resting(far: Far(next: Next.over, made: s_far.made, refused: s_far.refused, left: s_far.left, flush: .none))
            } else {
                return woke
            }
        case (.resting(far: let s_far), .away(at: let e_at)):
            next = State.resting(far: Far(next: s_far.next, made: s_far.made, refused: s_far.refused, left: .some(e_at), flush: s_far.flush))
        case (.resting(far: let s_far), .back(at: let e_at)):
            if let v0 = s_far.left {
                if (e_at - v0) > GAP_MS {
                    tell(Command.drop(but: .none))
                    next = State.resting(far: Far(next: Next.new, made: s_far.made, refused: 0, left: .none, flush: .none))
                } else {
                    if s_far.next == Next.on {
                        tell(Command.returned(at: e_at, away: Swift.max(0, (e_at - v0))))
                        next = State.resting(far: Far(next: s_far.next, made: s_far.made, refused: s_far.refused, left: .none, flush: s_far.flush))
                    } else {
                        next = State.resting(far: Far(next: s_far.next, made: s_far.made, refused: s_far.refused, left: .none, flush: s_far.flush))
                    }
                }
            } else {
                return woke
            }
        case (.resting(far: let s_far), .stop(forget: let e_forget)):
            if s_far.made == 0 {
                tell(Command.clear)
                next = State.ended
            } else {
                if e_forget {
                    tell(Command.clear)
                    next = State.forgetting(tries: 0)
                } else {
                    tell(Command.clear)
                    next = State.stopped
                }
            }
        case (.asking(far: let s_far, seq: let s_seq), .gathered(wait: let e_wait)):
            if s_far.next == Next.on && !((s_far.flush != nil ? true : false)) {
                next = State.asking(far: Far(next: s_far.next, made: s_far.made, refused: s_far.refused, left: s_far.left, flush: .some((now + e_wait))), seq: s_seq)
            } else {
                return woke
            }
        case (.asking(far: let s_far, seq: let s_seq), .packed(much: let e_much)):
            if s_far.next == Next.on {
                if e_much {
                    tell(Command.drop(but: .some(s_seq)))
                    next = State.asking(far: Far(next: s_far.made < LAST ? s_far.next : Next.over, made: s_far.made + 1, refused: s_far.refused, left: s_far.left, flush: .none), seq: s_seq)
                } else {
                    next = State.asking(far: Far(next: s_far.made < LAST ? s_far.next : Next.over, made: s_far.made + 1, refused: s_far.refused, left: s_far.left, flush: .none), seq: s_seq)
                }
            } else {
                return woke
            }
        case (.asking(far: let s_far, seq: let s_seq), .heavy):
            if s_far.next == Next.on {
                if (s_far.refused + 1) >= REFUSALS {
                    tell(Command.drop(but: .some(s_seq)))
                    next = State.asking(far: Far(next: Next.over, made: s_far.made, refused: s_far.refused, left: s_far.left, flush: .none), seq: s_seq)
                } else {
                    tell(Command.drop(but: .some(s_seq)))
                    tell(Command.whole)
                    next = State.asking(far: Far(next: s_far.next, made: s_far.made, refused: s_far.refused + 1, left: s_far.left, flush: .none), seq: s_seq)
                }
            } else {
                return woke
            }
        case (.asking(far: let s_far, seq: let s_seq), .full):
            if s_far.next == Next.on {
                next = State.asking(far: Far(next: Next.over, made: s_far.made, refused: s_far.refused, left: s_far.left, flush: .none), seq: s_seq)
            } else {
                return woke
            }
        case (.asking(far: let s_far, seq: let s_seq), .away(at: let e_at)):
            next = State.asking(far: Far(next: s_far.next, made: s_far.made, refused: s_far.refused, left: .some(e_at), flush: s_far.flush), seq: s_seq)
        case (.asking(far: let s_far, seq: let s_seq), .back(at: let e_at)):
            if let v0 = s_far.left {
                if (e_at - v0) > GAP_MS {
                    tell(Command.drop(but: .none))
                    next = State.resting(far: Far(next: Next.new, made: s_far.made, refused: 0, left: .none, flush: .none))
                } else {
                    if s_far.next == Next.on {
                        tell(Command.returned(at: e_at, away: Swift.max(0, (e_at - v0))))
                        next = State.asking(far: Far(next: s_far.next, made: s_far.made, refused: s_far.refused, left: .none, flush: s_far.flush), seq: s_seq)
                    } else {
                        next = State.asking(far: Far(next: s_far.next, made: s_far.made, refused: s_far.refused, left: .none, flush: s_far.flush), seq: s_seq)
                    }
                }
            } else {
                return woke
            }
        case (.asking, .stop(forget: let e_forget)):
            if e_forget {
                tell(Command.clear)
                next = State.forgetting(tries: 0)
            } else {
                tell(Command.clear)
                next = State.stopped
            }
        case (.asking(far: let s_far, seq: let s_seq), .allowed):
            next = State.sending(far: s_far, seq: s_seq)
        case (.asking(far: let s_far, seq: _), .denied):
            tell(Command.drop(but: .none))
            next = State.resting(far: Far(next: s_far.next, made: s_far.made, refused: s_far.refused, left: s_far.left, flush: .none))
        case (.sending(far: let s_far, seq: _), .looked(at: let e_at)):
            if s_far.next == Next.new {
                tell(Command.begin(at: e_at))
                next = State.resting(far: Far(next: Next.on, made: 0, refused: 0, left: .none, flush: .none))
            } else {
                return woke
            }
        case (.sending(far: let s_far, seq: let s_seq), .gathered(wait: let e_wait)):
            if s_far.next == Next.on && !((s_far.flush != nil ? true : false)) {
                next = State.sending(far: Far(next: s_far.next, made: s_far.made, refused: s_far.refused, left: s_far.left, flush: .some((now + e_wait))), seq: s_seq)
            } else {
                return woke
            }
        case (.sending(far: let s_far, seq: let s_seq), .packed(much: let e_much)):
            if s_far.next == Next.on {
                if e_much {
                    tell(Command.drop(but: .some(s_seq)))
                    next = State.sending(far: Far(next: s_far.made < LAST ? s_far.next : Next.over, made: s_far.made + 1, refused: s_far.refused, left: s_far.left, flush: .none), seq: s_seq)
                } else {
                    next = State.sending(far: Far(next: s_far.made < LAST ? s_far.next : Next.over, made: s_far.made + 1, refused: s_far.refused, left: s_far.left, flush: .none), seq: s_seq)
                }
            } else {
                return woke
            }
        case (.sending(far: let s_far, seq: let s_seq), .heavy):
            if s_far.next == Next.on {
                if (s_far.refused + 1) >= REFUSALS {
                    tell(Command.drop(but: .some(s_seq)))
                    next = State.sending(far: Far(next: Next.over, made: s_far.made, refused: s_far.refused, left: s_far.left, flush: .none), seq: s_seq)
                } else {
                    tell(Command.drop(but: .some(s_seq)))
                    tell(Command.whole)
                    next = State.sending(far: Far(next: s_far.next, made: s_far.made, refused: s_far.refused + 1, left: s_far.left, flush: .none), seq: s_seq)
                }
            } else {
                return woke
            }
        case (.sending(far: let s_far, seq: let s_seq), .full):
            if s_far.next == Next.on {
                next = State.sending(far: Far(next: Next.over, made: s_far.made, refused: s_far.refused, left: s_far.left, flush: .none), seq: s_seq)
            } else {
                return woke
            }
        case (.sending(far: let s_far, seq: let s_seq), .away(at: let e_at)):
            next = State.sending(far: Far(next: s_far.next, made: s_far.made, refused: s_far.refused, left: .some(e_at), flush: s_far.flush), seq: s_seq)
        case (.sending(far: let s_far, seq: let s_seq), .back(at: let e_at)):
            if let v0 = s_far.left {
                if (e_at - v0) > GAP_MS {
                    tell(Command.drop(but: .none))
                    next = State.sending(far: Far(next: Next.new, made: s_far.made, refused: 0, left: .none, flush: .none), seq: s_seq)
                } else {
                    if s_far.next == Next.on {
                        tell(Command.returned(at: e_at, away: Swift.max(0, (e_at - v0))))
                        next = State.sending(far: Far(next: s_far.next, made: s_far.made, refused: s_far.refused, left: .none, flush: s_far.flush), seq: s_seq)
                    } else {
                        next = State.sending(far: Far(next: s_far.next, made: s_far.made, refused: s_far.refused, left: .none, flush: s_far.flush), seq: s_seq)
                    }
                }
            } else {
                return woke
            }
        case (.sending(far: _, seq: let s_seq), .stop(forget: let e_forget)):
            tell(Command.clear)
            next = State.stopping(seq: s_seq, forget: e_forget)
        case (.sending(far: let s_far, seq: let s_seq), .taken(next: let e_next)):
            if s_far.next == Next.new {
                next = State.resting(far: s_far)
            } else {
                tell(Command.sent(seq: s_seq))
                next = State.asking(far: Far(next: s_far.next, made: s_far.made, refused: 0, left: s_far.left, flush: s_far.flush), seq: e_next)
            }
        case (.sending(far: let s_far, seq: let s_seq), .through):
            tell(Command.sent(seq: s_seq))
            next = State.resting(far: Far(next: s_far.next, made: s_far.made, refused: 0, left: s_far.left, flush: s_far.flush))
        case (.sending(far: let s_far, seq: _), .gone):
            if s_far.next == Next.new {
                next = State.resting(far: s_far)
            } else {
                tell(Command.drop(but: .none))
                next = State.resting(far: Far(next: Next.over, made: s_far.made, refused: s_far.refused, left: s_far.left, flush: .none))
            }
        case (.sending(far: let s_far, seq: _), .refused):
            if s_far.next == Next.on && !((s_far.refused + 1) >= REFUSALS) {
                tell(Command.drop(but: .none))
                tell(Command.whole)
                next = State.resting(far: Far(next: s_far.next, made: s_far.made, refused: s_far.refused + 1, left: s_far.left, flush: .none))
            } else {
                if s_far.next == Next.new {
                    next = State.resting(far: s_far)
                } else {
                    tell(Command.drop(but: .none))
                    next = State.resting(far: Far(next: Next.over, made: s_far.made, refused: s_far.refused, left: s_far.left, flush: .none))
                }
            }
        case (.sending(far: let s_far, seq: let s_seq), .unheard(wait: let e_wait)):
            if s_far.next == Next.new {
                next = State.resting(far: s_far)
            } else {
                next = State.waiting(far: s_far, seq: s_seq, until: now + e_wait)
            }
        case (.waiting(far: let s_far, seq: let s_seq, until: let s_until), .gathered(wait: let e_wait)):
            if s_far.next == Next.on && !((s_far.flush != nil ? true : false)) {
                next = State.waiting(far: Far(next: s_far.next, made: s_far.made, refused: s_far.refused, left: s_far.left, flush: .some((now + e_wait))), seq: s_seq, until: s_until)
            } else {
                return woke
            }
        case (.waiting(far: let s_far, seq: let s_seq, until: _), .packed(much: let e_much)):
            if s_far.next == Next.on {
                if e_much {
                    tell(Command.drop(but: .none))
                    next = State.resting(far: Far(next: s_far.made < LAST ? s_far.next : Next.over, made: s_far.made + 1, refused: s_far.refused, left: s_far.left, flush: .none))
                } else {
                    next = State.asking(far: Far(next: s_far.made < LAST ? s_far.next : Next.over, made: s_far.made + 1, refused: s_far.refused, left: s_far.left, flush: .none), seq: s_seq)
                }
            } else {
                return woke
            }
        case (.waiting(far: let s_far, seq: _, until: _), .heavy):
            if s_far.next == Next.on {
                if (s_far.refused + 1) >= REFUSALS {
                    tell(Command.drop(but: .none))
                    next = State.resting(far: Far(next: Next.over, made: s_far.made, refused: s_far.refused, left: s_far.left, flush: .none))
                } else {
                    tell(Command.drop(but: .none))
                    tell(Command.whole)
                    next = State.resting(far: Far(next: s_far.next, made: s_far.made, refused: s_far.refused + 1, left: s_far.left, flush: .none))
                }
            } else {
                return woke
            }
        case (.waiting(far: let s_far, seq: let s_seq, until: let s_until), .full):
            if s_far.next == Next.on {
                next = State.waiting(far: Far(next: Next.over, made: s_far.made, refused: s_far.refused, left: s_far.left, flush: .none), seq: s_seq, until: s_until)
            } else {
                return woke
            }
        case (.waiting(far: let s_far, seq: let s_seq, until: _), .away(at: let e_at)):
            next = State.asking(far: Far(next: s_far.next, made: s_far.made, refused: s_far.refused, left: .some(e_at), flush: s_far.flush), seq: s_seq)
        case (.waiting(far: let s_far, seq: let s_seq, until: let s_until), .back(at: let e_at)):
            if let v0 = s_far.left {
                if (e_at - v0) > GAP_MS {
                    tell(Command.drop(but: .none))
                    next = State.resting(far: Far(next: Next.new, made: s_far.made, refused: 0, left: .none, flush: .none))
                } else {
                    if s_far.next == Next.on {
                        tell(Command.returned(at: e_at, away: Swift.max(0, (e_at - v0))))
                        next = State.waiting(far: Far(next: s_far.next, made: s_far.made, refused: s_far.refused, left: .none, flush: s_far.flush), seq: s_seq, until: s_until)
                    } else {
                        next = State.waiting(far: Far(next: s_far.next, made: s_far.made, refused: s_far.refused, left: .none, flush: s_far.flush), seq: s_seq, until: s_until)
                    }
                }
            } else {
                return woke
            }
        case (.waiting, .stop(forget: let e_forget)):
            if e_forget {
                tell(Command.clear)
                next = State.forgetting(tries: 0)
            } else {
                tell(Command.clear)
                next = State.stopped
            }
        case (.stopping(seq: let s_seq, forget: _), .stop(forget: let e_forget)):
            if e_forget {
                next = State.stopping(seq: s_seq, forget: true)
            } else {
                return woke
            }
        case (.stopping(seq: _, forget: let s_forget), .taken):
            if s_forget {
                next = State.forgetting(tries: 0)
            } else {
                next = State.stopped
            }
        case (.stopping(seq: _, forget: let s_forget), .through):
            if s_forget {
                next = State.forgetting(tries: 0)
            } else {
                next = State.stopped
            }
        case (.stopping(seq: _, forget: let s_forget), .gone):
            if s_forget {
                next = State.forgetting(tries: 0)
            } else {
                next = State.stopped
            }
        case (.stopping(seq: _, forget: let s_forget), .refused):
            if s_forget {
                next = State.forgetting(tries: 0)
            } else {
                next = State.stopped
            }
        case (.stopping(seq: _, forget: let s_forget), .unheard):
            if s_forget {
                next = State.forgetting(tries: 0)
            } else {
                next = State.stopped
            }
        case (.stopped, .stop(forget: let e_forget)):
            if e_forget {
                next = State.forgetting(tries: 0)
            } else {
                return woke
            }
        case (.forgetting, .settled):
            next = State.ended
        case (.forgetting(tries: let s_tries), .unforgotten(wait: let e_wait)):
            next = State.pausing(tries: s_tries + 1, until: now + e_wait)
        default:
            return woke
        }
        let moved = next != state
        state = next
        return woke || moved
    }

    /// What runs while the machine is in this state, and stops when it leaves.
    static func work(_ state: State) -> [Work] {
        switch state {
        case .asking(far: _, seq: let s_seq): return [Work.ask(seq: s_seq)]
        case .sending(far: _, seq: let s_seq): return [Work.send(seq: s_seq)]
        case .stopping(seq: let s_seq, forget: _): return [Work.send(seq: s_seq)]
        case .forgetting(tries: let s_tries): return [Work.forget(tries: s_tries)]
        default: return []
        }
    }
}
