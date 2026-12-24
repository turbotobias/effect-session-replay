/// The wire's JSON, written in the order it is said: what a chunk and a head are made of.
///
/// A value of its own, not `Encodable`: a head is written again and again as it lets go of its least
/// (`Head.header`), and a chunk is thousands of small objects of a few fixed shapes.
enum Json: Sendable, Equatable {
  case string(String)
  case int(Int)
  case number(Double)
  case bool(Bool)
  case array([Json])
  case object([Field])
  case null

  struct Field: Sendable, Equatable {
    let name: String
    let value: Json
    init(_ name: String, _ value: Json) {
      self.name = name
      self.value = value
    }
  }

  /// Its text. With `ascii`, every character past `~` is written `\uXXXX`, as a header must be.
  func text(ascii: Bool = false) -> String {
    var out = ""
    write(to: &out, ascii: ascii)
    return out
  }

  func write(to out: inout String, ascii: Bool = false) {
    switch self {
    case .string(let said): Json.quote(said, to: &out, ascii: ascii)
    case .int(let whole): out += String(whole)
    // JSON has no word for these: a number that is not one is 0.
    case .number(let number): out += number.isFinite ? "\(number)" : "0"
    case .bool(let truth): out += truth ? "true" : "false"
    case .array(let all):
      out += "["
      for (at, one) in all.enumerated() {
        if at > 0 { out += "," }
        one.write(to: &out, ascii: ascii)
      }
      out += "]"
    case .object(let fields):
      out += "{"
      for (at, field) in fields.enumerated() {
        if at > 0 { out += "," }
        Json.quote(field.name, to: &out, ascii: ascii)
        out += ":"
        field.value.write(to: &out, ascii: ascii)
      }
      out += "}"
    case .null: out += "null"
    }
  }

  private static func quote(_ said: String, to out: inout String, ascii: Bool) {
    out += "\""
    for scalar in said.unicodeScalars {
      switch scalar {
      case "\"": out += "\\\""
      case "\\": out += "\\\\"
      case "\n": out += "\\n"
      case "\r": out += "\\r"
      case "\t": out += "\\t"
      case _ where scalar.value < 0x20 || (ascii && scalar.value > 0x7E):
        for unit in String(scalar).utf16 {
          let hex = String(unit, radix: 16)
          out += "\\u" + String(repeating: "0", count: 4 - hex.count) + hex
        }
      default: out.unicodeScalars.append(scalar)
      }
    }
    out += "\""
  }
}
