import Vision
import Foundation
struct Line: Codable {
  let text:String
  let x,y,w,h,c:Double
}
let model=VNRecognizeTextRequest()
model.recognitionLevel = .accurate
model.minimumTextHeight=0.009
model.usesLanguageCorrection=false
model.recognitionLanguages=["ko-KR","en-US"]
for name in CommandLine.arguments.dropFirst() {
  let handler=VNImageRequestHandler(url:URL(fileURLWithPath:name),options:[:])
  try handler.perform([model])
  let lines=(model.results ?? []).compactMap { observation -> Line? in
    guard let candidate=observation.topCandidates(1).first else {return nil}
    let b=observation.boundingBox
    return Line(text:candidate.string,x:b.minX,y:1-b.maxY,w:b.width,h:b.height,c:Double(candidate.confidence))
  }
  print(String(decoding:try JSONEncoder().encode(lines),as:UTF8.self))
}
