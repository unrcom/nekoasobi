package dev.nekoui.lookdetector

import android.os.SystemClock
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.util.concurrent.Executors
import java.util.concurrent.RejectedExecutionException
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Android の見分けの入口（LC5。U4）。iOS の `LookDetector.swift` と同じ `detect` の形を持つ。
 *
 * 決まり：
 *  - 見分けの空きは 1 つだけ（LP2）。動かしている間に頼みが来たら、並べずに、箱をすぐ返して `busy` で断る
 *  - 箱は、成功・誤り・例外・捨てるのどの道でも、最後の処理で 1 回だけ返す（SD8・LP1・BR3.4）
 *  - 見分けは裏の 1 本のスレッドで、顔、ネコの順（TD9）。UI のスレッドと JS のスレッドでは見分けない
 *  - JS の側に返すのは、ネコと人間の 2 つの小さな値（映っているか・見ているか）と、かかった時間だけ。
 *    点数・位置・向きの角度は、ここで捨てる（SD2）。誤りは短い名前だけで、部品の文は返さない（SD3）
 *  - 縮めた絵・コマの写しは、クラスの項目に持たない（SD8）
 */
class LookDetectorModule : Module() {
    private val busy = AtomicBoolean(false)
    private val executor = Executors.newSingleThreadExecutor { runnable ->
        Thread(runnable, "look-detector").apply { isDaemon = true }
    }
    private val human by lazy { HumanFaceDetector() }
    private val cat by lazy { CatLabelDetector() }

    override fun definition() = ModuleDefinition {
        Name("LookDetector")

        OnCreate {
            LookLog.attach { appContext.reactContext }
        }

        OnDestroy {
            executor.shutdown()
        }

        // 3 つ目の引数（鏡像かどうか）は、Android の顔とネコの見分けでは使わない（左右反転しても結果が変わらない。BR4.7）。
        // iOS と同じ呼び方にそろえるために受け取る
        AsyncFunction("detect") { pointerString: String, orientation: String, isMirrored: Boolean, promise: Promise ->
            detect(pointerString, orientation, isMirrored, promise)
        }

        // 見分けの力を聞かれたとき（W1 の 3）。顔とネコの部品を読み込めるかを確かめる。読めなければ detector_load_failed。
        // 部品の誤りの文は返さない（SD3）。前のカメラは、JS の側で調べる
        AsyncFunction("capability") { promise: Promise ->
            capability(promise)
        }
    }

    private fun capability(promise: Promise) {
        try {
            human.load()
            cat.load()
            promise.resolve(mapOf("ok" to true, "platform" to "android"))
        } catch (e: Throwable) {
            // 誤りの種類の名前（クラスの名前）だけ、release でも 1 行出す（部品の誤りの文は出さない。SD3・SD4）
            LookLog.error("detector_load_failed class=${e.javaClass.simpleName}")
            promise.resolve(mapOf("ok" to false, "reason" to "detector_load_failed"))
        }
    }

    private fun detect(pointerString: String, orientation: String, isMirrored: Boolean, promise: Promise) {
        // 箱の番号は、符号なしの 64 ビット（bigint）を 10 進の文字にしたもの。アプリのメモリの番地には、上の 1 バイトに
        // 目印がつく（タグつきの番地。arm64 の Android 11 以上）ので、Long の最大値より大きいことがある。
        // 符号なしで読んで、同じビットの Long にする（`toLongOrNull` は、この大きい番号を読めない）
        val pointer = pointerString.toULongOrNull()?.toLong()
        if (pointer == null) {
            // 返す箱がない（番号が読めない）。何も返さない。開発用のビルドだけ、わけを 1 語ログに出す
            LookLog.d("frame_failed reason=pointer_unreadable digits=${pointerString.length}")
            reject(promise, "frame_failed")
            return
        }
        if (pointer == 0L) {
            LookLog.d("frame_failed reason=pointer_zero")
            reject(promise, "frame_failed")
            return
        }
        LookLog.counter("frame received")
        val lease = FrameLease(pointer)

        // 空きは 1 つ：動かしている間は、並べずに断る（箱はすぐ返す）
        if (!busy.compareAndSet(false, true)) {
            lease.release()
            reject(promise, "busy")
            return
        }

        try {
            executor.execute { runDetection(lease, orientation, isMirrored, promise) }
        } catch (e: RejectedExecutionException) {
            busy.set(false)
            lease.release()
            reject(promise, "unknown")
        }
    }

    private fun runDetection(lease: FrameLease, orientation: String, isMirrored: Boolean, promise: Promise) {
        try {
            val started = SystemClock.elapsedRealtime()
            val bitmap = FrameConverter.toBitmap(lease)
            // 回転は、端末の値（前のカメラのセンサーの向き + 画面の回転）で決める。vision-camera の Frame.orientation は、
            // 出力の向きに対する値で、縦向きでも 180 度などになることがあった（R1 の 3 回目）ので、予備とログの比べ用にする
            val activity = appContext.currentActivity
            val context = appContext.reactContext
            val fromFrame = FrameConverter.rotationFromFrameOrientation(orientation)
            val fromDevice = UprightRotation.forFrontCamera(context, activity)
            val rotation = fromDevice ?: fromFrame
            val frameInfo = "rot=$rotation(device=$fromDevice sensor=${UprightRotation.sensorOrientationForLog(context)} " +
                "display=${UprightRotation.displayRotationForLog(activity)} frame=$fromFrame orient=$orientation mirrored=$isMirrored) " +
                "size=${bitmap.width}x${bitmap.height}"
            // 箱は、絵に写したら、すぐ返す（見分けの間、箱を持たない。カメラが止まらないように）
            lease.release()
            try {
                val humanAnswer = human.detect(bitmap, rotation)
                val catAnswer = cat.detect(bitmap, rotation)
                val elapsed = (SystemClock.elapsedRealtime() - started).toInt()
                LookLog.d("human=${humanAnswer.present}/${humanAnswer.looking} cat=${catAnswer.present} ms=$elapsed $frameInfo")
                promise.resolve(
                    mapOf(
                        // Android のネコは「見ている」を見分けない（BR4.4）。`looking` はいつも "unknown"（分からない）
                        "cat" to mapOf("present" to catAnswer.present, "looking" to "unknown"),
                        "human" to mapOf("present" to humanAnswer.present, "looking" to if (humanAnswer.looking) "yes" else "no"),
                        "ms" to elapsed,
                    ),
                )
            } finally {
                bitmap.recycle()
            }
        } catch (e: FrameException) {
            // わけの 1 語（開発用のビルドだけ。frame_not_readable・frame_empty・frame_copy_<番号>）
            LookLog.d("frame_failed reason=${e.message}")
            reject(promise, "frame_failed")
        } catch (e: Throwable) {
            // 部品の誤りの文は出さず、誤りの種類の名前だけ（開発用のビルドだけ）
            LookLog.d("detector_failed reason=${e.javaClass.simpleName}")
            reject(promise, "detector_failed")
        } finally {
            lease.release()
            busy.set(false)
        }
    }

    /** 誤りは、決まった名前だけ返す（SD3）。部品の誤りの文は捨てる。 */
    private fun reject(promise: Promise, code: String) {
        LookLog.error(code)
        promise.reject("ERR_LOOK_DETECTOR", code, null)
    }
}
