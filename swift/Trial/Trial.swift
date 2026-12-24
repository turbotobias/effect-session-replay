import CoreText
import Darwin
import SessionReplay
import SwiftUI
import UIKit
import WebKit

/// The recorder's trial app (`node scripts/app-trial.mjs`): one screen full of what must never be sent, beside
/// what may be; and two to measure on, one that never rests and one that never moves.
///
///   -screen names|pad|busy|still   -record YES|NO   -to <endpoint>   -seconds <n>
///   -leaky YES   the whole of `names` marked shown, as no app should: what the proof must catch
@main struct TrialApp: App {
  init() {
    let said = UserDefaults.standard
    if said.bool(forKey: "record"), let to = said.string(forKey: "to").flatMap(URL.init(string:)) {
      ReplayRecorder.start(
        ReplayOptions(endpoint: to, app: "Trial", build: "1.0 (1)", tags: ["screen": screen]) { !UserDefaults.standard.bool(forKey: "refused") })
    }
    Measure.shared.begin(after: 3, for: max(1, said.double(forKey: "seconds")))
  }

  private var screen: String { UserDefaults.standard.string(forKey: "screen") ?? "names" }

  var body: some Scene {
    WindowGroup {
      switch screen {
      case "busy": Busy()
      case "still": Still()
      case "pad": Pad()
      default: Names()
      }
    }
  }
}

/* ── What must never be sent ───────────────────────────────────────────────── */

/// Every way an app has of drawing somebody's name. The words are the script's to look for (`KEPT_BACK`, `SHOWN`).
private struct Names: View {
  @State private var typed = "Typedname Quill"
  @State private var secret = "hunter2secret"
  @State private var notes = "Notesfield Marigold"
  @State private var sheet = false
  @FocusState private var focused: Bool

  var body: some View {
    NavigationStack {
      ScrollView {
        VStack(alignment: .leading, spacing: 10) {
          Label("Save changes", systemImage: "square.and.arrow.down").font(.title2).foregroundStyle(.orange).replayShown()
          Text("Wilhelmina Aldous").font(.title3)
          Text("081 234 5678").font(.title3)
          Label("Labelled Thistle", systemImage: "person")
          Button("Buttoned Hawthorn") {}.buttonStyle(.borderedProminent)
          HStack {
            Text("Customer").replayShown()
            Text("Besideit Juniper")
          }
          // Somebody's name inside a part that is shown: the app said so of the whole, and takes this back.
          VStack(alignment: .leading) {
            Text("Delivery address")
            Text("Takenback Rowan").replayHidden()
            TextField("Name", text: $typed).textFieldStyle(.roundedBorder)
            HStack {
              Boxes().frame(width: 150, height: 26)
              if let printed = Self.printed { Image(uiImage: printed) }
            }
          }
          .replayShown()
          SecureField("Password", text: $secret).textFieldStyle(.roundedBorder)
          TextEditor(text: $notes).frame(height: 40)
          Image(uiImage: Self.photo).resizable().frame(width: 220, height: 36)
          Canvas { pen, _ in pen.draw(Text("Canvased Sorrel").font(.title3), at: CGPoint(x: 100, y: 14)) }.frame(width: 220, height: 28)
          Text("Flattened Yarrow").font(.title3).drawingGroup()
          Drawn().frame(width: 240, height: 84)
          Web().frame(height: 40)
        }
        .padding(.horizontal)
        .modifier(Leaky())
      }
      .navigationTitle("Titled Bramble")
      .toolbar { ToolbarItem(placement: .topBarTrailing) { Button("Bar Foxglove") {} } }
    }
    .overlay(alignment: .bottom) {
      VStack {
        Glassed()
        Tabs().frame(height: 83)
      }
    }
    .sheet(isPresented: $sheet) {
      VStack {
        Text("Sheeted Larkspur").font(.title)
        Text("Close this").font(.title).replayShown()
      }
      .presentationDetents([.height(160)])
    }
    .task {
      ReplayRecorder.screen("/names")
      try? await Task.sleep(for: .seconds(4))
      sheet = true
      ReplayRecorder.step("sheet-opened")
      ReplayRecorder.request("GET", "/people/wilhelmina@example.com?name=Aldous", status: 500, ms: 120)
      ReplayRecorder.problem("Could not save wilhelmina@example.com, 081 234 5678", in: "Names")
    }
  }

  private struct Leaky: ViewModifier {
    func body(content: Content) -> some View {
      if UserDefaults.standard.bool(forKey: "leaky") { content.replayShown() } else { content }
    }
  }

  /// Drawn into a picture while the recorder runs: a mark in it would be drawn as a sign that says it cannot be.
  @MainActor static var printed: UIImage? {
    let paper = ImageRenderer(content: Text("Printed slip").font(.title3).replayShown().padding(4).background(.white).replayUnmarked())
    paper.scale = 3
    return paper.uiImage
  }

  static let photo = UIGraphicsImageRenderer(size: CGSize(width: 440, height: 72)).image { pen in
    UIColor.systemYellow.setFill()
    pen.fill(CGRect(x: 0, y: 0, width: 440, height: 72))
    ("Pictured Clover" as NSString).draw(at: CGPoint(x: 10, y: 10), withAttributes: [.font: UIFont.boldSystemFont(ofSize: 40)])
  }
}

/// A one-time code's boxes: it takes keys, and is no field that UIKit knows of.
private struct Boxes: UIViewRepresentable {
  final class Code: UIView, UIKeyInput {
    var hasText: Bool { true }
    func insertText(_ text: String) {}
    func deleteBackward() {}
  }
  func makeUIView(context: Context) -> Code {
    let view = Code()
    let label = UILabel(frame: CGRect(x: 0, y: 0, width: 150, height: 26))
    label.text = "Codebox Cypress"
    view.addSubview(label)
    return view
  }
  func updateUIView(_ view: Code, context: Context) {}
}

/// A pad a number is typed on, a field and a button: where a finger was may be known of the last alone, which was
/// tapped of the second, and nothing of the first, even when it goes as it is touched.
private struct Pad: View {
  @State private var open = true
  @State private var typed = ""

  var body: some View {
    VStack(spacing: 24) {
      if open {
        HStack(spacing: 24) {
          ForEach(1..<4) { key in
            Text("\(key)").font(.largeTitle).frame(width: 80, height: 80).background(.quaternary, in: .circle).replayHidden()
              .onLongPressGesture(minimumDuration: 0) { if key == 3 { open = false } }
          }
        }
      }
      TextField("Name", text: $typed).textFieldStyle(.roundedBorder)
      Button("Open again") { open = true }.buttonStyle(.borderedProminent)
      Spacer()
    }
    .padding()
    .task { ReplayRecorder.screen("/pad") }
  }
}

/// Words on glass, as SwiftUI lays it: under what it is said of, wherever its layer hangs.
private struct Glassed: View {
  var body: some View {
    let words = Text("Glassed Alder").replayShown().padding(8)
    if #available(iOS 26, *) { words.glassEffect(.regular.interactive(), in: .capsule) } else { words.background(.thinMaterial, in: .capsule) }
  }
}

/// A bar of iOS's own, shown whole: its words are white where they are drawn, and coloured as they come on the screen.
private struct Tabs: UIViewRepresentable {
  func makeUIView(context: Context) -> UITabBar {
    let bar = UITabBar()
    bar.items = [
      UITabBarItem(title: "Tabbed Fern", image: UIImage(systemName: "house"), tag: 0),
      UITabBarItem(title: "Second Tab", image: UIImage(systemName: "tray"), tag: 1),
    ]
    bar.selectedItem = bar.items?.first
    bar.replay = .shown
    return bar
  }
  func updateUIView(_ bar: UITabBar, context: Context) {}
}

/// UIKit's own ways: a label, a layer of text, a view that draws itself.
private struct Drawn: UIViewRepresentable {
  final class Own: UIView {
    override func draw(_ rect: CGRect) {
      ("Selfdrawn Tansy" as NSString).draw(at: CGPoint(x: 0, y: 58), withAttributes: [.font: UIFont.systemFont(ofSize: 20)])
    }
  }
  func makeUIView(context: Context) -> UIView {
    let view = Own()
    view.backgroundColor = .systemBackground
    let label = UILabel(frame: CGRect(x: 0, y: 0, width: 240, height: 26))
    label.text = "Uikitlabel Heather"
    view.addSubview(label)
    let own = UILabel(frame: CGRect(x: 150, y: 0, width: 90, height: 26))
    own.text = "Uikit own"
    own.replay = .shown
    view.addSubview(own)
    let text = CATextLayer()
    text.string = "Textlayer Mallow"
    text.fontSize = 20
    text.foregroundColor = UIColor.label.cgColor
    text.contentsScale = 3
    text.frame = CGRect(x: 0, y: 28, width: 240, height: 26)
    view.layer.addSublayer(text)
    return view
  }
  func updateUIView(_ view: UIView, context: Context) {}
}

private struct Web: UIViewRepresentable {
  func makeUIView(context: Context) -> WKWebView {
    let view = WKWebView()
    view.loadHTMLString("<h1 style='font-size:60px'>Webpage Saffron</h1>", baseURL: nil)
    return view
  }
  func updateUIView(_ view: WKWebView, context: Context) {}
}

/* ── What it costs ─────────────────────────────────────────────────────────── */

private struct Row: View {
  let at: Int
  var body: some View {
    HStack(spacing: 12) {
      Circle().fill(Color(hue: Double(at % 12) / 12, saturation: 0.5, brightness: 0.9)).frame(width: 40, height: 40)
      VStack(alignment: .leading) {
        Text("Customer number \(at)").font(.headline)
        Text("Last seen \(at % 28 + 1) days ago").font(.subheadline).foregroundStyle(.secondary)
      }
      Spacer()
      Text("\(at * 37 % 900) baht").monospacedDigit()
      Text("Open").font(.caption).padding(6).background(.quaternary, in: .capsule).replayShown()
    }
  }
}

/// A long list that scrolls, down and up, without a pause.
private struct Busy: View {
  var body: some View { Scroller().ignoresSafeArea().task { ReplayRecorder.screen("/busy") } }

  private struct Scroller: UIViewControllerRepresentable {
    func makeUIViewController(context: Context) -> Rows { Rows() }
    func updateUIViewController(_ rows: Rows, context: Context) {}
  }

  final class Rows: UITableViewController {
    private var link: CADisplayLink?
    override func viewDidLoad() {
      super.viewDidLoad()
      tableView.register(UITableViewCell.self, forCellReuseIdentifier: "row")
      tableView.rowHeight = 64
      link = CADisplayLink(target: self, selector: #selector(scroll))
      link?.add(to: .main, forMode: .common)
    }
    @objc private func scroll(_ link: CADisplayLink) {
      let long = max(1, tableView.contentSize.height - tableView.bounds.height)
      let gone = (link.timestamp * 900).truncatingRemainder(dividingBy: long * 2)
      tableView.contentOffset.y = gone < long ? gone : long * 2 - gone
    }
    override func tableView(_ table: UITableView, numberOfRowsInSection section: Int) -> Int { 2_000 }
    override func tableView(_ table: UITableView, cellForRowAt path: IndexPath) -> UITableViewCell {
      let cell = table.dequeueReusableCell(withIdentifier: "row", for: path)
      cell.contentConfiguration = UIHostingConfiguration { Row(at: path.row) }
      return cell
    }
  }
}

private struct Still: View {
  var body: some View {
    List(0..<40) { Row(at: $0) }.task { ReplayRecorder.screen("/still") }
  }
}

/// What the app cost while it ran: its frames, its processor's time, its memory.
@MainActor private final class Measure {
  static let shared = Measure()
  private var link: CADisplayLink?
  private var last = 0.0
  private var gaps: [Double] = []

  func begin(after wait: Double, for seconds: Double) {
    Task {
      try? await Task.sleep(for: .seconds(wait))
      let (cpu, at) = (Self.cpu(), CACurrentMediaTime())
      let before = await ReplayRecorder.costs()
      // Frames are counted only where some are drawn: a still screen with a clock on it is not still.
      if UserDefaults.standard.string(forKey: "screen") == "busy" {
        let link = CADisplayLink(target: self, selector: #selector(frame))
        link.add(to: .main, forMode: .common)
        self.link = link
      }
      try? await Task.sleep(for: .seconds(seconds))
      link?.invalidate()
      let took = CACurrentMediaTime() - at
      let used = Self.cpu() - cpu
      let after = await ReplayRecorder.costs()
      let gaps = gaps.sorted()
      func gap(_ share: Double) -> Double { gaps.isEmpty ? 0 : gaps[min(gaps.count - 1, Int(Double(gaps.count) * share))] * 1_000 }
      var said: [String: Double] = [
        "seconds": took, "cpu_percent": used / took * 100, "memory_mb": Self.memory(), "frames_a_second": Double(gaps.count) / took,
        "frame_ms_p50": gap(0.5), "frame_ms_p99": gap(0.99), "frame_ms_most": gap(1), "frames_late": Double(gaps.count { $0 > 0.025 }),
      ]
      if let before, let after {
        said["looks"] = Double(after.looks - before.looks)
        said["changes"] = Double(after.changes - before.changes)
        said["look_ms"] = (after.mainSeconds - before.mainSeconds) / Double(max(1, after.looks - before.looks)) * 1_000
        said["look_ms_most"] = after.longestSeconds * 1_000
        said["main_percent"] = (after.mainSeconds - before.mainSeconds) / took * 100
        said["bytes_a_minute"] = Double(after.bytes - before.bytes) / took * 60
      }
      guard let to = UserDefaults.standard.string(forKey: "measured").flatMap(URL.init(string:)) else { return }
      var request = URLRequest(url: to)
      request.httpMethod = "POST"
      request.httpBody = try? JSONSerialization.data(withJSONObject: said)
      _ = try? await URLSession.shared.data(for: request)
    }
  }

  @objc private func frame(_ link: CADisplayLink) {
    if last > 0 { gaps.append(link.timestamp - last) }
    last = link.timestamp
  }

  private static func cpu() -> Double {
    var used = rusage()
    getrusage(RUSAGE_SELF, &used)
    return Double(used.ru_utime.tv_sec + used.ru_stime.tv_sec) + Double(used.ru_utime.tv_usec + used.ru_stime.tv_usec) / 1_000_000
  }

  private static func memory() -> Double {
    var info = task_vm_info_data_t()
    var count = mach_msg_type_number_t(MemoryLayout<task_vm_info_data_t>.size / MemoryLayout<integer_t>.size)
    let read = withUnsafeMutablePointer(to: &info) {
      $0.withMemoryRebound(to: integer_t.self, capacity: Int(count)) { task_info(mach_task_self_, task_flavor_t(TASK_VM_INFO), $0, &count) }
    }
    return read == KERN_SUCCESS ? Double(info.phys_footprint) / 1_048_576 : 0
  }
}
