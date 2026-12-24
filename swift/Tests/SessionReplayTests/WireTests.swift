import Foundation
import Testing

@testable import SessionReplay

@Suite struct WireTests {
  @Test func `JSON reads back as it was said`() throws {
    let said = "\"quoted\" \\ back\nline\u{1} ไทย 🙂"
    let json = Json.object([.init("a", .string(said)), .init("b", .array([.int(-3), .bool(true), .null, .number(1.5), .number(.nan)]))])
    for ascii in [false, true] {
      let text = json.text(ascii: ascii)
      let read = try #require(try JSONSerialization.jsonObject(with: Data(text.utf8)) as? [String: Any])
      #expect(read["a"] as? String == said)
      #expect((read["b"] as? [Any])?.count == 5)
      if ascii { #expect(text.utf8.allSatisfy { $0 >= 0x20 && $0 < 0x7F }) }
    }
  }

  @Test(arguments: [0, 1, 1_000, 300_000]) func `a chunk unzips to what it was`(size: Int) throws {
    let data = Data((0..<size).map { UInt8(truncatingIfNeeded: $0 &* 31 / 7) })
    let packed = try Gzip.pack(data)
    let file = FileManager.default.temporaryDirectory.appending(path: "\(UUID().uuidString).gz")
    try packed.write(to: file)
    defer { try? FileManager.default.removeItem(at: file) }
    let unzip = Process()
    unzip.executableURL = URL(filePath: "/usr/bin/gunzip")
    unzip.arguments = ["-c", file.path]
    let out = Pipe()
    unzip.standardOutput = out
    try unzip.run()
    let read = out.fileHandleForReading.readDataToEndOfFile()
    unzip.waitUntilExit()
    #expect(unzip.terminationStatus == 0)
    #expect(read == data)
  }

  private func head(tags: [(String, String)] = [], pages: Int = 1) -> Head {
    var head = Head(
      started: 1_766_534_400_000, last: 1_766_534_460_000, width: 402, height: 874, signedIn: true,
      about: .init(build: "1.24.4 (73)", language: "th-TH", timeZone: "Asia/Bangkok", dark: true, reducedMotion: false, pixelRatio: 3),
      tags: Head.tags(tags))
    for page in 0..<pages { head.open("/screen/\(page)") }
    return head
  }

  @Test func `a head is one the server takes`() throws {
    let text = head(tags: [("shop", "ร้านตัวอย่าง"), ("Bad name", "x"), ("empty", "")], pages: 14).header
    #expect(text.utf8.allSatisfy { $0 >= 0x20 && $0 < 0x7F })
    #expect(text.count <= Head.most)
    let read = try #require(try JSONSerialization.jsonObject(with: Data(text.utf8)) as? [String: Any])
    #expect(read["tags"] as? [String: String] == ["shop": "ร้านตัวอย่าง"])
    #expect((read["pages"] as? [String])?.count == 12)
    #expect(read["opened"] as? Int == 14)
    #expect(read["format"] as? String == "rrweb")
  }

  @Test func `a head too heavy lets go of tags, never of the visit`() throws {
    let heavy = (0..<8).map { ("tag\($0)", String(repeating: "ก", count: 120)) }
    let text = head(tags: heavy, pages: 12).header
    #expect(text.count <= Head.most)
    let read = try #require(try JSONSerialization.jsonObject(with: Data(text.utf8)) as? [String: Any])
    #expect(read["started"] as? Int == 1_766_534_400_000)
  }

  @Test func `a head too heavy with names alone lets go of the last of them`() throws {
    var heavy = head()
    for page in 0..<12 { heavy.open("/" + String(repeating: "ก", count: 60) + "\(page)") }
    let read = try #require(try JSONSerialization.jsonObject(with: Data(heavy.header.utf8)) as? [String: Any])
    #expect(heavy.header.count <= Head.most)
    #expect(read["opened"] as? Int == 13)
    #expect((read["pages"] as? [String])?.first == "/screen/0")
  }

  @Test func `however long, what went wrong is read once`() {
    let long = String(repeating: "a", count: 200_000)
    let clock = ContinuousClock()
    let took = clock.measure {
      for said in [long + "@", long + "@" + long, String(repeating: "1.", count: 100_000), String(repeating: "@", count: 200_000)] {
        #expect(Words.kept(said, most: 300).count <= 300)
      }
    }
    #expect(took < .seconds(1))
  }

  @Test func `a number or an email is masked wherever it was cut, in any digits`() {
    #expect(Words.kept("call +66 (0)81-234-5678 now", most: 300) == "call *** ************** now")
    #expect(Words.kept("๐๘๑-๒๓๔-๕๖๗๘", most: 300) == "************")
    #expect(Words.kept("order 12345678 of 3.5", most: 300) == "order 12345678 of 3.5")
    #expect(Words.kept("@MainActor failed", most: 300) == "@MainActor failed")
    // Cut through the email, by what stood before it.
    #expect(Words.kept(String(repeating: " \n", count: 595) + "from annabel@example.com", most: 300) == "from")
  }

  @Test func `a mark says nobody's own details`() {
    #expect(Words.kept("Could not\n save ann@example.com, 081-234-5678", most: 300) == "Could not save **************** ************")
    #expect(Words.cutPath("/jobs/12/photos/3f2504e04f8911d39a0c?name=Ann#x") == "/jobs/12/photos/:key")
    #expect(Words.cutPath("/customers/0812345678/ann@example.com") == "/customers/:key/:key")
    #expect(Words.clip("🙂🙂", 3) == "🙂")
  }

  @Test func `a request that went well is no mark, a slow or failed one is`() {
    #expect(StoryMark.asked(at: 1, method: "get", path: "/a", status: 200, ms: 400) == nil)
    #expect(StoryMark.asked(at: 1, method: "get", path: "/a?b=1", status: 200, ms: 3_000) == .request(at: 1, method: "GET", path: "/a", status: 200, ms: 3_000))
    var story = StorySummary()
    for (status, ms) in [(500, 10), (0, 10), (200, 9_000)] {
      if let mark = StoryMark.asked(at: 1, method: "GET", path: "/a", status: status, ms: ms) { story.count(mark) }
    }
    #expect(story.failed == 2 && story.slow == 1)
  }

  @Test func `a summary says when each step was first reached, and nothing of it where there is none`() {
    var story = StorySummary()
    #expect(!story.json.text().contains("when"))
    for (at, name) in [(1_766_534_400_400, "opened"), (1_766_534_407_600, "paid"), (1_766_534_409_000, "opened"), (1_766_534_409_000, "sent")] {
      story.count(.step(at: at, name: name))
    }
    #expect(story.steps == ["opened", "paid", "sent"])
    #expect(story.when == [1_766_534_400, 8, 1])
    #expect(story.json.text().contains(#""when":[1766534400,8,1]"#))
  }
}
