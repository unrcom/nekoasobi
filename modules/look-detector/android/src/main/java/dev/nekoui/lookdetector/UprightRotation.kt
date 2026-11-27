package dev.nekoui.lookdetector

import android.app.Activity
import android.content.Context
import android.hardware.camera2.CameraCharacteristics
import android.hardware.camera2.CameraManager
import android.view.Surface

/**
 * 前のカメラの絵（センサーのまま・向きを回していない）を、上が上になるために回す角度（時計まわり）を決める（BR4.7）。
 *
 * 決め方は、Android の決まりごとの式：前のカメラは、(センサーの向き + 画面の回転) % 360。
 *   例：縦向き（画面の回転 0）で、前のカメラのセンサーの向きが 270 なら、270 度。横向き（画面の回転 90）なら 0 度
 * センサーの向きは、端末が持つ値（CameraCharacteristics.SENSOR_ORIENTATION）で、画面の回転は、いまの画面（Activity）の値。
 *
 * これを使うわけ：vision-camera の `Frame.orientation` は、「出力の向き（端末の向きの読み取りに従う）に対する
 * 回転」で、読み取りが画面と食い違うと、縦向きでも 180 度などになる（実機で、縦向きに orient=down・
 * 顔が見つからない、を確かめた。R1 の 3 回目）。この式は、端末の値だけで決まるので、それに左右されない。
 *
 * 画面を固定して、端末だけを回したときは、画面の回転が変わらないので合わなくなる（未確認。遊びの画面の向きの固定は U8）。
 */
internal object UprightRotation {
    @Volatile
    private var cachedSensorOrientation: Int? = null

    /** 前のカメラのセンサーの向き（0・90・180・270）。前のカメラがなければ null。許可は要らない。 */
    private fun frontSensorOrientation(context: Context): Int? {
        cachedSensorOrientation?.let { return it }
        val manager = context.getSystemService(Context.CAMERA_SERVICE) as? CameraManager ?: return null
        for (id in manager.cameraIdList) {
            val characteristics = manager.getCameraCharacteristics(id)
            if (characteristics.get(CameraCharacteristics.LENS_FACING) != CameraCharacteristics.LENS_FACING_FRONT) continue
            val sensor = characteristics.get(CameraCharacteristics.SENSOR_ORIENTATION) ?: continue
            cachedSensorOrientation = sensor
            return sensor
        }
        return null
    }

    /** いまの画面の回転を、角度にする（取れないときは 0）。 */
    private fun displayRotationDegrees(activity: Activity?): Int {
        val rotation = try {
            activity?.display?.rotation
        } catch (e: Exception) {
            null
        }
        return when (rotation) {
            Surface.ROTATION_90 -> 90
            Surface.ROTATION_180 -> 180
            Surface.ROTATION_270 -> 270
            else -> 0
        }
    }

    /** 上が上になるための、時計まわりの回転の角度。センサーの向きが取れないときは null。 */
    fun forFrontCamera(context: Context?, activity: Activity?): Int? {
        if (context == null) return null
        val sensor = try {
            frontSensorOrientation(context)
        } catch (e: Exception) {
            null
        } ?: return null
        return (sensor + displayRotationDegrees(activity)) % 360
    }

    /** 画面の回転を、ログに出す（開発用のビルドだけ。見分けの向きの確かめ用）。 */
    fun displayRotationForLog(activity: Activity?): Int = displayRotationDegrees(activity)

    fun sensorOrientationForLog(context: Context?): Int? = try {
        context?.let { frontSensorOrientation(it) }
    } catch (e: Exception) {
        null
    }
}
