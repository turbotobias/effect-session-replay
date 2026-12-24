import CoreGraphics
import Foundation
import ImageIO
import UniformTypeIdentifiers

extension Pixels {
  /// As a page's style says a picture: words of one colour as sixteen shades of it, a fifth of what the system
  /// would write; anything else as the system's PNG, or a JPEG where nothing shows through. None for one that
  /// could not be written.
  var address: String? {
    if let words = inOneColour { return "data:image/png;base64,\(words.base64EncodedString())" }
    let opaque = !stride(from: 3, to: bytes.count, by: 4).contains { bytes[$0] < 250 }
    guard let space = CGColorSpace(name: CGColorSpace.sRGB), let from = CGDataProvider(data: Data(bytes) as CFData),
      let image = CGImage(
        width: width, height: height, bitsPerComponent: 8, bitsPerPixel: 32, bytesPerRow: width * 4, space: space,
        bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.premultipliedLast.rawValue), provider: from, decode: nil,
        shouldInterpolate: false, intent: .defaultIntent)
    else { return nil }
    let kind: UTType = opaque && width * height > 4_096 ? .jpeg : .png
    let out = NSMutableData()
    guard let writer = CGImageDestinationCreateWithData(out, kind.identifier as CFString, 1, nil) else { return nil }
    CGImageDestinationAddImage(writer, image, [kCGImageDestinationLossyCompressionQuality: 0.6] as CFDictionary)
    guard CGImageDestinationFinalize(writer) else { return nil }
    return "data:image/\(kind == .jpeg ? "jpeg" : "png");base64,\((out as Data).base64EncodedString())"
  }

  /// A PNG of one colour at sixteen strengths, or none when there is more than one in it.
  private var inOneColour: Data? {
    var colour: (UInt8, UInt8, UInt8)?
    for at in stride(from: 0, to: bytes.count, by: 4) where bytes[at + 3] == 255 {
      colour = (bytes[at], bytes[at + 1], bytes[at + 2])
      break
    }
    guard let (red, green, blue) = colour else { return nil }
    let row = (width + 1) / 2
    var rows = [UInt8](repeating: 0, count: (row + 1) * height)
    for y in 0..<height {
      for x in 0..<width {
        let at = (y * width + x) * 4
        let alpha = Int(bytes[at + 3])
        // Every pixel is that colour, dimmed by how much of it there is.
        for (part, whole) in [(bytes[at], red), (bytes[at + 1], green), (bytes[at + 2], blue)] where abs(Int(part) - Int(whole) * alpha / 255) > 12 {
          return nil
        }
        let shade = UInt8((alpha * 15 + 127) / 255)
        rows[y * (row + 1) + 1 + x / 2] |= x % 2 == 0 ? shade << 4 : shade
      }
    }
    guard let deflated = try? (Data(rows) as NSData).compressed(using: .zlib) as Data else { return nil }
    var png = Data([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A])
    func chunk(_ name: String, _ body: Data) {
      let said = Data(name.utf8) + body
      png.append(bigEndian: UInt32(body.count))
      png.append(said)
      png.append(bigEndian: Checksum.crc32(said))
    }
    var head = Data()
    head.append(bigEndian: UInt32(width))
    head.append(bigEndian: UInt32(height))
    // Four bits a pixel, by a palette, as they come.
    head.append(contentsOf: [4, 3, 0, 0, 0])
    chunk("IHDR", head)
    chunk("PLTE", Data((0..<16).flatMap { _ in [red, green, blue] }))
    chunk("tRNS", Data((0..<16).map { UInt8($0 * 17) }))
    var body = Data([0x78, 0x9C])
    body.append(deflated)
    body.append(bigEndian: Checksum.adler32(rows))
    chunk("IDAT", body)
    chunk("IEND", Data())
    return png
  }
}

extension Checksum {
  static func adler32(_ bytes: [UInt8]) -> UInt32 {
    var (low, high) = (UInt32(1), UInt32(0))
    for byte in bytes {
      low = (low + UInt32(byte)) % 65_521
      high = (high + low) % 65_521
    }
    return high << 16 | low
  }
}

extension Data {
  fileprivate mutating func append(bigEndian value: UInt32) {
    Swift.withUnsafeBytes(of: value.bigEndian) { append(contentsOf: $0) }
  }
}
