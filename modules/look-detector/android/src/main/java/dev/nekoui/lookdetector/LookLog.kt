package dev.nekoui.lookdetector

import android.content.Context
import android.content.pm.ApplicationInfo
import android.util.Log
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicLong

/**
 * 開発用だけ出すログの口（SD4・LP7）。Kotlin の側は、これを通さずにログを出さない。
 * アプリが開発用のビルド（debuggable）のときだけ出す。リリースのビルドでは何も出さない。
 * 確かめ用の表示（FR11.5）は、ここを切りかえない。
 *
 * 映像・位置・顔や体の特徴は出さない（NFR1.3）。出してよいのは、かかった時間・点数・向きの角度・数だけ。
 * 判定は、ライブラリの BuildConfig.DEBUG ではなく、アプリの debuggable の印で行う
 * （ライブラリの中の BuildConfig.DEBUG は、アプリが開発用でも false になることがあるため。SD4）。
 */
internal object LookLog {
    private const val TAG = "LookDetector"

    /**
     * アプリの Context を、使うときに取り出す入れ物（モジュールが作られた時点では、まだ取れないことがあるため）。
     * 取れるまでは「出さない」側に倒す（リリースのビルドで出てしまうより安全）。
     */
    @Volatile
    private var contextProvider: (() -> Context?)? = null

    @Volatile
    private var resolved: Boolean? = null
    private val counters = ConcurrentHashMap<String, AtomicLong>()

    fun attach(provider: () -> Context?) {
        contextProvider = provider
    }

    private fun enabled(): Boolean {
        resolved?.let { return it }
        val context = contextProvider?.invoke() ?: return false
        val debuggable = (context.applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE) != 0
        resolved = debuggable
        return debuggable
    }

    /** 開発用のビルドだけ、1 行出す。 */
    fun d(message: String) {
        if (enabled()) Log.d(TAG, message)
    }

    /** 誤りの名前だけは、リリースのビルドでも出してよい（細かい値を含まないため。SD3・SD4）。 */
    fun error(code: String) {
        Log.w(TAG, "error=$code")
    }

    /** 数だけを数える。開発用のビルドでは、数をログに出す（箱を 1 回だけ返した証拠。R-08 の (d)）。 */
    fun counter(name: String) {
        val value = counters.getOrPut(name) { AtomicLong(0) }.incrementAndGet()
        if (enabled()) Log.d(TAG, "count[$name]=$value")
    }
}
