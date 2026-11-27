package dev.nekoui.lookdetector

import android.graphics.Bitmap
import java.nio.ByteBuffer

/**
 * コマの箱（AHardwareBuffer の番号）を、1 回だけ読んで、1 回だけ返すための橋（R-08・SD8）。
 * 返すのは [FrameLease.release] だけで、呼び出しは 1 回に限る（2 回返すとアプリ全体が落ちる）。
 */
internal object FrameBridge {
    init {
        System.loadLibrary("nekoui_lookframe")
    }

    /** [幅, 高さ, 形式]。箱が読めないときは空。 */
    @JvmStatic
    external fun describe(pointer: Long): IntArray

    /** 箱の中身を、RGBA の 4 バイトの並びで [destination] に写す。0 なら成功。 */
    @JvmStatic
    external fun copyRgba(pointer: Long, destination: ByteBuffer, capacity: Int): Int

    @JvmStatic
    external fun release(pointer: Long)
}

/** コマを絵に直せなかった（箱の形式・入れ物・読み込みのどれか）。誤りの名前は frame_failed。 */
internal class FrameException(message: String) : Exception(message)

/**
 * 箱の持ち主の印。[release] は何度呼ばれても、箱を返すのは 1 回だけ（BR3.4・SD8・LP1）。
 * 成功・誤り・例外・捨てる、のどの道でも、最後の処理で呼ぶ。
 */
internal class FrameLease(private val pointer: Long) {
    private val released = java.util.concurrent.atomic.AtomicBoolean(false)

    val address: Long get() = pointer

    fun release() {
        if (released.compareAndSet(false, true)) {
            FrameBridge.release(pointer)
            LookLog.counter("frame released")
        }
    }
}

/** 箱を、向きを変えない絵（Bitmap）にする。写しは持たず、呼び出した側が見分けのあとで捨てる（SD8）。 */
internal object FrameConverter {
    fun toBitmap(lease: FrameLease): Bitmap {
        val description = FrameBridge.describe(lease.address)
        if (description.size != 3) throw FrameException("frame_not_readable")
        val width = description[0]
        val height = description[1]
        if (width <= 0 || height <= 0) throw FrameException("frame_empty")

        val buffer = ByteBuffer.allocateDirect(width * height * 4)
        val code = FrameBridge.copyRgba(lease.address, buffer, buffer.capacity())
        if (code != 0) throw FrameException("frame_copy_$code")

        buffer.rewind()
        val bitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
        bitmap.copyPixelsFromBuffer(buffer)
        return bitmap
    }

    /**
     * vision-camera の Frame.orientation を、時計まわりの回転の角度にする。**予備**（端末の値から決められないときと、
     * ログの比べ用だけ。ふだんは [UprightRotation] を使う）。
     *
     * vision-camera の Android は、CameraX の `ImageInfo.rotationDegrees`（時計まわりに回すと、出力の向きに対して
     * 上が上になる角度）を、`fromDegrees` で次のように名前にしている（`CameraOrientation+degrees.kt`）：
     * 0 度 = up、90 度 = **left**、180 度 = down、270 度 = **right**。ここでは、その逆に引いて角度に戻す。
     * （1 回目の実装は 'right' = 90 としていて、逆だった。）
     * ただし、これは「出力の向きに対して」の値で、出力の向きが端末の向きとずれると、縦向きでも 180 度などになる。
     * 鏡像（isMirrored）は、回転のあとの左右反転で、回す向きには影響しない。
     */
    fun rotationFromFrameOrientation(orientation: String): Int = when (orientation) {
        "left" -> 90
        "down" -> 180
        "right" -> 270
        else -> 0
    }
}
