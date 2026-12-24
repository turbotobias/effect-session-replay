import CoreGraphics
import Foundation
import ImageIO
import Vision

/// The words in each picture named, one JSON line each: `read-words <file>…`. For the trial's proof that no picture
/// sent has a name in it (`scripts/app-trial.mjs`). Each is read on white and on black, for dark words and light ones;
/// `light` are those that can be read on white, as they are on a light screen.
func words(in image: CGImage, on shade: CGFloat) throws -> [String] {
  let scale = image.height < 200 ? 3 : 1
  let (width, height) = (image.width * scale + 80, image.height * scale + 80)
  guard
    let space = CGColorSpace(name: CGColorSpace.sRGB),
    let pen = CGContext(
      data: nil, width: width, height: height, bitsPerComponent: 8, bytesPerRow: 0, space: space,
      bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)
  else { return [] }
  pen.setFillColor(gray: shade, alpha: 1)
  pen.fill(CGRect(x: 0, y: 0, width: width, height: height))
  pen.draw(image, in: CGRect(x: 40, y: 40, width: width - 80, height: height - 80))
  guard let drawn = pen.makeImage() else { return [] }
  let ask = VNRecognizeTextRequest()
  ask.recognitionLevel = .accurate
  ask.usesLanguageCorrection = false
  // The Neural Engine is not there for every process of a busy Mac; the processor always is.
  for (stage, devices) in try ask.supportedComputeStageDevices {
    let processor = devices.first { if case .cpu = $0 { true } else { false } }
    ask.setComputeDevice(processor, for: stage)
  }
  try VNImageRequestHandler(cgImage: drawn).perform([ask])
  return (ask.results ?? []).compactMap { $0.topCandidates(1).first?.string }
}

/// The reader refuses now and then on a Mac with no memory to spare: asked again, and the last refusal is said.
func patiently(_ image: CGImage, on shade: CGFloat) throws -> [String] {
  for pause in [1.0, 3, 9] {
    do { return try words(in: image, on: shade) } catch { Thread.sleep(forTimeInterval: pause) }
  }
  return try words(in: image, on: shade)
}

for path in CommandLine.arguments.dropFirst() {
  var (light, dark): ([String], [String]) = ([], [])
  if let source = CGImageSourceCreateWithURL(URL(filePath: path) as CFURL, nil), let image = CGImageSourceCreateImageAtIndex(source, 0, nil) {
    light = try patiently(image, on: 1)
    dark = try patiently(image, on: 0)
  }
  let line = try JSONSerialization.data(withJSONObject: ["file": path, "words": light + dark, "light": light] as [String: Any], options: [.sortedKeys, .withoutEscapingSlashes])
  FileHandle.standardOutput.write(line + Data("\n".utf8))
}
