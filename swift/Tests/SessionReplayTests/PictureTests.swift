import CoreGraphics
import Foundation
import ImageIO
import Testing

@testable import SessionReplay

@Suite struct PictureTests {
  /// A picture as a layer's would be: some of `colour`, more of it from left to right.
  private func faded(_ width: Int, _ height: Int, _ colour: (Int, Int, Int)) -> Pixels {
    var bytes: [UInt8] = []
    for _ in 0..<height {
      for x in 0..<width {
        let alpha = 255 * x / max(1, width - 1)
        bytes += [colour.0, colour.1, colour.2].map { UInt8($0 * alpha / 255) } + [UInt8(alpha)]
      }
    }
    return Pixels(number: 1, width: width, height: height, bytes: bytes)
  }

  private func read(_ address: String?) throws -> (CGImage, String) {
    let parts = try #require(address).split(separator: ",")
    let data = try #require(Data(base64Encoded: String(parts[1])))
    let source = try #require(CGImageSourceCreateWithData(data as CFData, nil))
    return (try #require(CGImageSourceCreateImageAtIndex(source, 0, nil)), String(parts[0]))
  }

  @Test(arguments: [(33, 9), (32, 1), (1, 7)]) func `words of one colour are read back in it`(width: Int, height: Int) throws {
    let (image, kind) = try read(faded(width, height, (200, 30, 60)).address)
    #expect(kind == "data:image/png;base64")
    #expect(image.width == width && image.height == height)
    var seen = [UInt8](repeating: 0, count: width * height * 4)
    let space = try #require(CGColorSpace(name: CGColorSpace.sRGB))
    let pen = try #require(
      CGContext(
        data: &seen, width: width, height: height, bitsPerComponent: 8, bytesPerRow: width * 4, space: space, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue))
    pen.draw(image, in: CGRect(x: 0, y: 0, width: width, height: height))
    let last = (width - 1) * 4
    if width > 1 {
      #expect(abs(Int(seen[last]) - 200) < 6 && abs(Int(seen[last + 1]) - 30) < 6 && seen[last + 3] == 255)
      #expect(seen[3] == 0)
    }
  }

  @Test func `a picture of many colours is the system's own`() throws {
    var bytes = [UInt8](repeating: 255, count: 100 * 100 * 4)
    for at in 0..<5_000 { bytes[at * 4] = 0 }
    let (image, kind) = try read(Pixels(number: 1, width: 100, height: 100, bytes: bytes).address)
    #expect(kind == "data:image/jpeg;base64")
    #expect(image.width == 100)
  }
}
