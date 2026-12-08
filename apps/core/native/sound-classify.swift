// 글라스 소리 종류 알아채기(소리 상황 1단계, research/2026-10-27-소리-상황/조사.md 2-1): Apple SoundAnalysis 내장 분류기(라벨 303개).
// 표준 입력으로 16kHz 모노 s16le PCM 을 계속 받고, 3초 창마다 표준 출력에 JSON 한 줄을 낸다:
//   {"pos":<창 시작 표본 번호>,"top":[["speech",0.83],["music",0.12],...]}  (상위 5개)
// 시각은 core 가 안다(pos = 이 프로세스가 받은 표본 수 기준) — core g2/sound.ts 가 띄우고 이어 붙인다.
// 표준 입력이 닫히면 남은 창을 내고 끝난다. 빌드: swiftc -O sound-classify.swift -o otto-sound-classify (core 가 처음 쓸 때 스스로 한다).
import AVFoundation
import Foundation
import SoundAnalysis

setvbuf(stdout, nil, _IOLBF, 0)
let rate = 16000.0
let fmt = AVAudioFormat(commonFormat: .pcmFormatFloat32, sampleRate: rate, channels: 1, interleaved: false)!
let req: SNClassifySoundRequest
do {
  req = try SNClassifySoundRequest(classifierIdentifier: .version1)
} catch {
  FileHandle.standardError.write("분류기를 못 만듦: \(error)\n".data(using: .utf8)!)
  exit(2)
}
req.windowDuration = CMTime(seconds: 3, preferredTimescale: 16000)
req.overlapFactor = 0
let analyzer = SNAudioStreamAnalyzer(format: fmt)

final class Out: NSObject, SNResultsObserving {
  func request(_ request: SNRequest, didProduce result: SNResult) {
    guard let r = result as? SNClassificationResult else { return }
    let pos = Int((r.timeRange.start.seconds * rate).rounded())
    let top = r.classifications.prefix(5).map { "[\"\($0.identifier)\",\(String(format: "%.3f", $0.confidence))]" }.joined(separator: ",")
    print("{\"pos\":\(pos),\"top\":[\(top)]}")
  }
  func request(_ request: SNRequest, didFailWithError error: Error) {
    FileHandle.standardError.write("분류 실패: \(error)\n".data(using: .utf8)!)
  }
}
let out = Out()
try analyzer.add(req, withObserver: out)

let input = FileHandle.standardInput
var pos: AVAudioFramePosition = 0
var carry = Data()
while true {
  let d = input.availableData
  if d.isEmpty { break }
  carry.append(d)
  let n = carry.count / 2
  if n == 0 { continue }
  let buf = AVAudioPCMBuffer(pcmFormat: fmt, frameCapacity: AVAudioFrameCount(n))!
  buf.frameLength = AVAudioFrameCount(n)
  let dst = buf.floatChannelData![0]
  carry.withUnsafeBytes { (raw: UnsafeRawBufferPointer) in
    let s = raw.bindMemory(to: Int16.self)
    for i in 0..<n { dst[i] = Float(Int16(littleEndian: s[i])) / 32768.0 }
  }
  carry = carry.count % 2 == 1 ? carry.suffix(1) : Data()
  analyzer.analyze(buf, atAudioFramePosition: pos)
  pos += AVAudioFramePosition(n)
}
analyzer.completeAnalysis()
