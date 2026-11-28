# look-detector（U4）の、release のビルド（R8 で縮める・名前を変える）で、守るもの。
# ML Kit の顔・画像のラベル付けと、自分の Kotlin・JNI の部品が、縮める・名前を変える作業で消えたり、
# 名前が変わったりして、読み込めなくならないようにする（release の実機で detector_load_failed になったため。2026-11-28）。
-keep class dev.nekoui.lookdetector.** { *; }
-keep class com.google.mlkit.** { *; }
-keep class com.google.android.gms.internal.mlkit_** { *; }
-dontwarn com.google.mlkit.**
