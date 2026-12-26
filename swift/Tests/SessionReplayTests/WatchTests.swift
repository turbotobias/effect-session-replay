import Testing

@testable import SessionReplay

/// What the main thread's part steps by hand: `Watch` itself needs a screen.
@Suite struct VigilTests {
  private func after(_ events: [(at: Int64, Vigil.Event)], from: Int64 = 0) -> Vigil.State {
    var state = Vigil.State.calm(from: from)
    for (at, event) in events { Vigil.step(&state, event, now: at) }
    return state
  }

  @Test func `a still screen is woken for what came too soon, once, and then looked at`() {
    var state = after([(0, .looked(wait: 2_000, more: false)), (100, .early), (200, .early)])
    #expect(state == .waiting(until: 2_000))
    Vigil.wake(&state, now: 2_000)
    #expect(state == .calm(from: 2_000) && Vigil.due(state) == nil)
  }

  @Test func `what a finger did is not seen as late as a still screen would be`() {
    #expect(Vigil.due(after([(0, .looked(wait: 2_000, more: false)), (100, .early), (300, .touched(at: 400)), (350, .early)])) == 400)
  }

  @Test func `too soon by less than a moment, it is woken all the same`() {
    #expect(Vigil.due(after([(100, .early)], from: 100)) == 100)
  }

  @Test func `left, nothing wakes it; back, it looks at once; ended, it never does`() {
    #expect(after([(0, .looked(wait: 9_000, more: true)), (10, .left), (20, .touched(at: 30)), (40, .early)]) == .asleep)
    #expect(after([(0, .looked(wait: 9_000, more: true)), (10, .left), (5_000, .came)]) == .calm(from: 5_000))
    #expect(after([(0, .end), (10, .came), (20, .early)]) == .ended)
  }
}

@Suite struct PressTests {
  private func told(_ events: [(at: Int64, Press.Event)], _ state: inout Press.State) -> [Press.Command] {
    var said: [Press.Command] = []
    for (at, event) in events { Press.step(&state, event, now: at) { said.append($0) } }
    return said
  }

  private func told(_ events: [(at: Int64, Press.Event)]) -> [Press.Command] {
    var state = Press.State.up
    return told(events, &state)
  }

  @Test func `a tap is short, stays where it came down, and is not taken over`() {
    let tap: [Press.Command] = [.start(x: 5, y: 6), .end(x: 5, y: 6), .tap(x: 5, y: 6)]
    #expect(told([(0, .came(x: 5, y: 6)), (599, .gone(whole: true))]) == tap)
    #expect(told([(0, .came(x: 5, y: 6)), (600, .gone(whole: true))]) == Array(tap.prefix(2)))
    #expect(told([(0, .came(x: 5, y: 6)), (100, .gone(whole: false))]) == Array(tap.prefix(2)))
    #expect(told([(0, .came(x: 5, y: 6)), (50, .strayed), (100, .gone(whole: true))]) == Array(tap.prefix(2)))
  }

  @Test func `one that moves ends where it was last said to be`() {
    #expect(told([(0, .came(x: 5, y: 6)), (50, .strayed), (90, .moved(x: 40, y: 6)), (100, .gone(whole: true))]) == [.start(x: 5, y: 6), .end(x: 40, y: 6)])
  }

  @Test func `of one kept back nothing is said to its end`() {
    #expect(told([(0, .kept), (50, .strayed), (60, .moved(x: 1, y: 1)), (100, .gone(whole: true))]) == [])
  }

  @Test func `two windows' fingers end where each came down`() {
    var (one, two) = (Press.State.up, Press.State.up)
    let said = told([(0, .came(x: 1, y: 1))], &one) + told([(10, .came(x: 9, y: 9))], &two) + told([(100, .gone(whole: true))], &one)
      + told([(110, .gone(whole: true))], &two)
    #expect(said == [.start(x: 1, y: 1), .start(x: 9, y: 9), .end(x: 1, y: 1), .tap(x: 1, y: 1), .end(x: 9, y: 9), .tap(x: 9, y: 9)])
  }
}
