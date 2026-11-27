package dev.nekoui.lookdetector

import android.graphics.Bitmap
import com.google.android.gms.tasks.Tasks
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.face.FaceDetection
import com.google.mlkit.vision.face.FaceDetector
import com.google.mlkit.vision.face.FaceDetectorOptions
import com.google.mlkit.vision.label.ImageLabeler
import com.google.mlkit.vision.label.ImageLabeling
import com.google.mlkit.vision.label.defaults.ImageLabelerOptions
import kotlin.math.abs
import kotlin.math.max

/** 決まりの値（`entities.md` の LookTuning のうち、Android の見分けに関わるもの）。 */
internal object Tuning {
    /** 人間の「見ている」の向き（顔の左右の向きが正面からこの角度以内）。BR4.3。実機で直さない */
    const val HUMAN_YAW_LIMIT_DEG = 30f

    /** ネコの名前（ML Kit の画像のラベル付けの `Cat`）。BR4.4 */
    const val CAT_LABEL = "Cat"

    /** ネコの点数の決まり。初めの値 0.5（`androidCatMinScore`。実機で直す）。点数は結果にも確かめ用の数にも入れない（BR1.1・BR5.1） */
    const val CAT_MIN_SCORE = 0.5f

    /** ネコの見分けに渡す絵の長い辺（`androidCatInputLongSide`。実機で直す）。BR3.6 */
    const val CAT_INPUT_LONG_SIDE = 640
}

/** 人間の 1 コマの答え。点数・角度・位置は、ここから外に出さない（SD2）。 */
internal data class HumanAnswer(val present: Boolean, val looking: Boolean)

/** ネコの 1 コマの答え。Android は「見ている」を見分けないので、映っているかだけ（BR4.4）。 */
internal data class CatAnswer(val present: Boolean)

/**
 * 人間の顔：Google ML Kit の顔の見分け（TD4）。速さ重視の設定で、顔の向き（headEulerAngleY）だけ使う。
 * どれか 1 つの顔が正面から 30 度以内なら「見ている」（D12）。
 * 見分けは、裏の 1 本のスレッドから呼ぶ（TD9）。
 */
internal class HumanFaceDetector {
    private val detector: FaceDetector by lazy {
        FaceDetection.getClient(
            FaceDetectorOptions.Builder()
                .setPerformanceMode(FaceDetectorOptions.PERFORMANCE_MODE_FAST)
                .build(),
        )
    }

    /** 部品を読み込む（読めなければ例外。`capability` の detector_load_failed に使う） */
    fun load() {
        requireNotNull(detector)
    }

    fun detect(bitmap: Bitmap, rotationDegrees: Int): HumanAnswer {
        val faces = Tasks.await(detector.process(InputImage.fromBitmap(bitmap, rotationDegrees)))
        val present = faces.isNotEmpty()
        val looking = faces.any { abs(it.headEulerAngleY) <= Tuning.HUMAN_YAW_LIMIT_DEG }
        return HumanAnswer(present = present, looking = looking)
    }
}

/**
 * ネコ：Google ML Kit の画像のラベル付け（TD6。本人が選んだ。MediaPipe は入れない）。
 * ネコの見分けには、長い辺 640 ほどに縮めた絵を渡す（BR3.6・TD8）。縮めた絵は、見分けのあとで捨てる（SD8）。
 */
internal class CatLabelDetector {
    private val labeler: ImageLabeler by lazy {
        ImageLabeling.getClient(
            ImageLabelerOptions.Builder()
                .setConfidenceThreshold(Tuning.CAT_MIN_SCORE)
                .build(),
        )
    }

    /** 部品を読み込む（読めなければ例外。`capability` の detector_load_failed に使う） */
    fun load() {
        requireNotNull(labeler)
    }

    fun detect(bitmap: Bitmap, rotationDegrees: Int): CatAnswer {
        val longSide = max(bitmap.width, bitmap.height)
        val scaled = if (longSide > Tuning.CAT_INPUT_LONG_SIDE) {
            val scale = Tuning.CAT_INPUT_LONG_SIDE.toFloat() / longSide
            Bitmap.createScaledBitmap(
                bitmap,
                (bitmap.width * scale).toInt().coerceAtLeast(1),
                (bitmap.height * scale).toInt().coerceAtLeast(1),
                true,
            )
        } else {
            bitmap
        }
        try {
            val labels = Tasks.await(labeler.process(InputImage.fromBitmap(scaled, rotationDegrees)))
            return CatAnswer(present = labels.any { it.text == Tuning.CAT_LABEL && it.confidence >= Tuning.CAT_MIN_SCORE })
        } finally {
            if (scaled !== bitmap) scaled.recycle()
        }
    }
}
