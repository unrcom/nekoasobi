//
//  LookDetector.swift
//  look-detector（Expo Local Module）
//
//  v0.2 Code Generation（Revision 2・Step 16・Step 20・Step 22）
//
//  カメラの 1 フレーム（CVPixelBuffer）から、iOS の Vision フレームワークで
//  「ネコが映っているか・関節（姿勢）が取れるか」「人間の顔が映っているか・
//  その向き（yaw）」を検出し、JS 側（apps/catcha/app/camera-probe.tsx）に
//  結果を返す Expo Local Module（Expo Modules API の Module/ModuleDefinition）。
//
//  これは apps/catcha/ios/CATCHA/LookDetector.swift（React Native の
//  レガシーネイティブモジュール、RCT_EXTERN_MODULE 経由）を置き換えるもの。
//  Expo の autolinking（npx expo prebuild 時に expo-modules-autolinking が
//  apps/catcha/modules/ 配下の expo-module.config.json を検出し、pod 化して
//  AppDelegate へ自動登録する。Xcode への手作業は不要）。詳しい根拠は
//  code-summary.md 参照。
//
//  呼び出し経路：
//    camera-probe.tsx の useFrameOutput({ onFrame }) ワークレット内で
//    frame.getNativeBuffer().pointer（CVPixelBufferRef を指す UInt64、
//    react-native-vision-camera v5 の Frame.getNativeBuffer() の契約）を
//    文字列化して取得し、scheduleOnRN で JS スレッドに渡したあと、この
//    Expo Module を LookDetector.detect(pointerString, orientation, isMirrored)
//    として非同期に呼ぶ。
//
//  iOS バージョン分岐（Step 16）：
//    VNDetectAnimalBodyPoseRequest は iOS 17 以上専用（apps/catcha の
//    最低対応バージョンは 16.4、ios/Podfile 参照）。iOS 16 系の端末では
//    Vision の動物姿勢検出を呼ばず、戻り値の supported を false にする
//    （エラーにはしない。人間の顔検出は iOS 16 系でも行う）。
//    JS 側（camera-probe.tsx）は supported=false を見分けできない旨の
//    表示に変換する。
//
//  向き・ミラー（Step 20）：
//    react-native-vision-camera v5 の Frame.orientation（'up'|'right'|'down'|'left'、
//    Frame に対する相対回転）と Frame.isMirrored（出力がミラーされているのに
//    対し、実ピクセルバッファ自体はミラーされていないか）を、JS 側から
//    文字列・真偽値で受け取り、VNImageRequestHandler に渡す
//    CGImagePropertyOrientation に変換する。前のカメラ（フロントカメラ）は
//    CameraOutputConfiguration.mirrorMode のデフォルトが 'auto' であり、
//    フロントカメラでは自動的に出力がミラーされる設計（node_modules 相当の
//    react-native-vision-camera ソース確認、code-summary.md 参照）。
//    実ピクセルバッファの左右反転の有無は isMirrored で判定し、Vision に渡す
//    orientation の left/right を入れ替えることで吸収する（下記
//    orientationFor(frameOrientation:isMirrored:) 参照）。
//
//  実機で確かめるべき点（不確実、code-summary.md にも記載）：
//    - orientationFor の left/right 入れ替えが、実機のフロントカメラの
//      実際の見え方（鏡像）と一致するか（isMirrored=true のケースを
//      実機でまだ確かめていない）
//    - VNDetectAnimalBodyPoseRequest・VNDetectFaceRectanglesRequest の
//      実機での検出精度・処理の速さ（NFR2 相当の滑らかさを崩さないか）
//
import AVFoundation
import ExpoModulesCore
import Foundation
import Vision

/// 1 対象（ネコ・人間）ぶんの見分け結果。JS 側の `SubjectFrame`
/// （present・looking）に対応する。
struct LookSubjectResult: Record {
  @Field var present: Bool = false
  @Field var looking: Bool = false
}

/// `LookDetector.detect()` の戻り値。`supported` が false の場合、
/// JS 側（camera-probe.tsx）はこの端末では見分けできない旨の表示に切り替える
/// （Step 16。iOS 16 系では常に false、cat は常に absent）。
struct LookDetectionResult: Record {
  @Field var supported: Bool = true
  @Field var cat: LookSubjectResult = LookSubjectResult()
  @Field var human: LookSubjectResult = LookSubjectResult()
}

public class LookDetectorModule: Module {
  public func definition() -> ModuleDefinition {
    Name("LookDetector")

    AsyncFunction("detect") { (pointerString: String, orientation: String, isMirrored: Bool) throws -> LookDetectionResult in
      try Self.detect(pointerString: pointerString, orientation: orientation, isMirrored: isMirrored)
    }
  }

  /// フレームのポインタ（UInt64 を 10 進文字列にしたもの）から Vision で
  /// 検出した結果。JS 側の `SubjectFrame`（present・looking）に対応する
  /// 結果を cat／human それぞれぶん返す。
  ///
  /// ポインタは文字列で受け取る：JS の `number` は IEEE754 double であり、
  /// 2^53 を超える 64bit ポインタ値を `number` のまま渡すと精度が落ちる
  /// おそれがある。JS 側（camera-probe.tsx）で `pointer.toString()`
  /// （bigint → string）にしてから渡す前提にし、ここで `UInt64` に戻す。
  private static func detect(pointerString: String, orientation: String, isMirrored: Bool) throws -> LookDetectionResult {
    guard let pointerValue = UInt64(pointerString) else {
      throw InvalidPointerException(pointerString)
    }
    guard let pointer = UnsafeMutableRawPointer(bitPattern: UInt(pointerValue)) else {
      throw InvalidPointerException(pointerString)
    }

    // CVPixelBufferRef は Core Foundation のオブジェクトなので、Unmanaged で受け取る。
    // frame.getNativeBuffer() が +1 retain した参照を、ここで引き取る（takeRetainedValue）。
    // この関数を抜けると ARC が release するので、呼び出し側は NativeBuffer.release() を
    // 呼ばない。以前は JS 側で release() していたが、worklet から JS スレッドへ渡した
    // NativeBuffer・Frame は写しになり、返却が元の箱に届かなかった。そのため 15 コマほどで
    // カメラの箱が尽き、映像が止まった（build 6 の実機で確認）。
    let pixelBuffer = Unmanaged<CVPixelBuffer>.fromOpaque(pointer).takeRetainedValue()

    let cgOrientation = orientationFor(frameOrientation: orientation, isMirrored: isMirrored)
    let requestHandler = VNImageRequestHandler(cvPixelBuffer: pixelBuffer, orientation: cgOrientation, options: [:])

    var catPresent = false
    var catLooking = false
    var humanPresent = false
    var humanLooking = false

    let faceRequest = VNDetectFaceRectanglesRequest()

    // ネコの関節・姿勢（VNDetectAnimalBodyPoseRequest）は iOS 17 以上専用。
    // iOS 16 系の端末では呼ばず、unsupported_os として呼び出し元へ伝える
    // （Step 16）。人間の顔検出（iOS 13+）はそのまま行う。
    if #available(iOS 17, *) {
      let animalRequest = VNDetectAnimalBodyPoseRequest()
      do {
        try requestHandler.perform([animalRequest, faceRequest])
      } catch {
        throw VisionFailedException(error.localizedDescription)
      }

      if let animalResults = animalRequest.results, let first = animalResults.first {
        catPresent = true
        catLooking = isAnimalFacingCamera(first)
      }
      if let faceResults = faceRequest.results, let firstFace = faceResults.first {
        humanPresent = true
        humanLooking = isFaceFacingCamera(firstFace)
      }

      var result = LookDetectionResult()
      result.supported = true
      result.cat = LookSubjectResult()
      result.cat.present = catPresent
      result.cat.looking = catLooking
      result.human = LookSubjectResult()
      result.human.present = humanPresent
      result.human.looking = humanLooking
      return result
    } else {
      // iOS 16.4〜16.x：ネコの見分けは対象外。人間の顔検出だけ行い、
      // ネコは常に absent（present=false）として返す。`supported: false` で
      // 「この端末では見分けできません（iOS 17 以上が必要）」の表示に
      // JS 側が切り替える（Step 16）。
      do {
        try requestHandler.perform([faceRequest])
      } catch {
        throw VisionFailedException(error.localizedDescription)
      }

      if let faceResults = faceRequest.results, let firstFace = faceResults.first {
        humanPresent = true
        humanLooking = isFaceFacingCamera(firstFace)
      }

      var result = LookDetectionResult()
      result.supported = false
      result.cat = LookSubjectResult()
      result.human = LookSubjectResult()
      result.human.present = humanPresent
      result.human.looking = humanLooking
      return result
    }
  }

  /// react-native-vision-camera の Frame.orientation（Frame に対する相対回転、
  /// 'up'|'right'|'down'|'left'）と Frame.isMirrored（実ピクセルバッファが
  /// 出力のミラーと一致していないか）から、VNImageRequestHandler に渡す
  /// CGImagePropertyOrientation を決める（Step 20）。
  ///
  /// isMirrored が true の場合、実ピクセルバッファは鏡像のまま（出力側だけが
  /// ミラー表示されている）ため、Vision に正しい見え方を伝えるには
  /// left/right を入れ替えた向きを渡す（鏡像の 90°回転は、回転方向が
  /// 逆になるため）。前のカメラ（フロントカメラ）は mirrorMode のデフォルトが
  /// 'auto' で、選択的に自動ミラーされる設計（react-native-vision-camera
  /// のソース確認、code-summary.md 参照）なので、isMirrored を必ず考慮する。
  static func orientationFor(frameOrientation: String, isMirrored: Bool) -> CGImagePropertyOrientation {
    if isMirrored {
      switch frameOrientation {
      case "up": return .upMirrored
      case "down": return .downMirrored
      // ミラーされた画像を 90° 回転するときは、回転の左右が反転する
      // （鏡像のまま回転すると見かけの回転方向が逆になるため）。
      case "left": return .rightMirrored
      case "right": return .leftMirrored
      default: return .upMirrored
      }
    }
    switch frameOrientation {
    case "up": return .up
    case "down": return .down
    case "left": return .left
    case "right": return .right
    default: return .up
    }
  }

  /// ネコの関節（鼻・両目など）が検出でき、かつ左右の目の間隔がある程度あれば、
  /// 顔がカメラにある程度正面を向いていると簡易に見なす（本実装で精緻化する前提の試作）。
  @available(iOS 17, *)
  private static func isAnimalFacingCamera(_ observation: VNAnimalBodyPoseObservation) -> Bool {
    guard
      let points = try? observation.recognizedPoints(.all),
      let nose = points[.nose],
      let leftEye = points[.leftEye],
      let rightEye = points[.rightEye],
      nose.confidence > 0.3, leftEye.confidence > 0.3, rightEye.confidence > 0.3
    else {
      return false
    }
    // 両目の距離が、鼻からの距離に対してある程度あれば正面寄りと判定する
    // （横顔だと片方の目の検出信頼度が落ちる、という前提の簡易判定）。
    let eyeDistance = hypot(leftEye.location.x - rightEye.location.x, leftEye.location.y - rightEye.location.y)
    return eyeDistance > 0.02
  }

  /// 人間の顔の向き（yaw）が、画面（カメラ）にある程度正面を向いていれば
  /// 「見ている」とする。VNFaceObservation.yaw は iOS 13+ で、検出できた
  /// 場合のみ値が入る（nil の場合は顔の向きとして「見ている」とはみなさない）。
  private static func isFaceFacingCamera(_ observation: VNFaceObservation) -> Bool {
    guard let yaw = observation.yaw?.doubleValue else { return false }
    // yaw はラジアン。おおむね正面から ±30度程度（0.52 rad）以内を「見ている」とする。
    // この閾値は試作値であり、実機の結果を見て調整する前提（camera-probe-findings.md）。
    return abs(yaw) < 0.52
  }
}

private final class InvalidPointerException: GenericException<String> {
  override var reason: String {
    "CVPixelBuffer のポインタ文字列を数値に変換できません: \(param)"
  }
}

private final class VisionFailedException: GenericException<String> {
  override var reason: String {
    "Vision の検出に失敗しました: \(param)"
  }
}
