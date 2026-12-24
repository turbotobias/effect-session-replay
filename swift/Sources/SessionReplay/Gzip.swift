import Foundation

/// Why a chunk could not be made ready to go.
enum PackProblem: Error, Equatable {
  /// The system would not deflate it.
  case deflate(bytes: Int)
}

/// A chunk's bytes, gzipped: what the server keeps, and what a console unzips.
enum Gzip {
  static func pack(_ data: Data) throws(PackProblem) -> Data {
    let deflated: Data
    do {
      deflated = try (data as NSData).compressed(using: .zlib) as Data
    } catch {
      throw .deflate(bytes: data.count)
    }
    var out = Data(capacity: deflated.count + 18)
    // The magic, deflate, no name, no time, no hint, from an unknown system.
    out.append(contentsOf: [0x1F, 0x8B, 8, 0, 0, 0, 0, 0, 0, 0xFF])
    out.append(deflated)
    out.append(littleEndian: Checksum.crc32(data))
    out.append(littleEndian: UInt32(truncatingIfNeeded: data.count))
    return out
  }
}

enum Checksum {
  private static let table: [UInt32] = (0..<256).map { start in
    (0..<8).reduce(UInt32(start)) { value, _ in value & 1 == 1 ? 0xEDB8_8320 ^ (value >> 1) : value >> 1 }
  }

  static func crc32(_ data: Data) -> UInt32 {
    var value: UInt32 = 0xFFFF_FFFF
    table.withUnsafeBufferPointer { table in
      data.withUnsafeBytes { bytes in
        for byte in bytes { value = table[Int((value ^ UInt32(byte)) & 0xFF)] ^ (value >> 8) }
      }
    }
    return value ^ 0xFFFF_FFFF
  }
}

extension Data {
  fileprivate mutating func append(littleEndian value: UInt32) {
    Swift.withUnsafeBytes(of: value.littleEndian) { append(contentsOf: $0) }
  }
}
