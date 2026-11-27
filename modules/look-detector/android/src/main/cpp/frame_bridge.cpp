// コマの箱（AHardwareBuffer）の橋（U4・R-08・SD8）。
//
// react-native-vision-camera の `Frame.getNativeBuffer()` は、Android では AHardwareBuffer の
// 番号（+1 の参照つき）を返す。受け取った側は、ちょうど 1 回だけ返す（release）。
// 返さないと 15 コマほどで映像が止まり、2 回返すとアプリ全体が落ちる。
//
// ここは、次の 3 つだけを持つ：
//   describe：箱の幅・高さ・形式を返す
//   copyRgba：箱の中身を、決まった並び（RGBA の 4 バイト）で、Kotlin が用意した入れ物に写す
//   release ：箱を 1 回返す
// 通信・保存・ログに映像の値を出すことはしない（NFR1）。

// STL は使わない（build.gradle の `-DANDROID_STL=none`）ので、C の部品（<stdint.h>・<stddef.h>・<string.h>）だけを使う

#include <android/hardware_buffer.h>
#include <jni.h>
#include <stddef.h>
#include <stdint.h>
#include <string.h>

namespace {

AHardwareBuffer* bufferOf(jlong pointer) {
  return reinterpret_cast<AHardwareBuffer*>(static_cast<intptr_t>(pointer));
}

// copyRgba の戻り値（0 のとき成功）
constexpr jint kOk = 0;
constexpr jint kBadFormat = -1;
constexpr jint kBadDestination = -2;
constexpr jint kLockFailed = -3;

}  // namespace

extern "C" JNIEXPORT jintArray JNICALL
Java_dev_nekoui_lookdetector_FrameBridge_describe(JNIEnv* env, jclass, jlong pointer) {
  if (pointer == 0) return env->NewIntArray(0);
  AHardwareBuffer_Desc desc;
  AHardwareBuffer_describe(bufferOf(pointer), &desc);
  const jint values[3] = {static_cast<jint>(desc.width), static_cast<jint>(desc.height), static_cast<jint>(desc.format)};
  jintArray result = env->NewIntArray(3);
  if (result == nullptr) return nullptr;
  env->SetIntArrayRegion(result, 0, 3, values);
  return result;
}

extern "C" JNIEXPORT jint JNICALL
Java_dev_nekoui_lookdetector_FrameBridge_copyRgba(JNIEnv* env, jclass, jlong pointer, jobject destination, jint capacity) {
  if (pointer == 0) return kBadDestination;
  AHardwareBuffer* buffer = bufferOf(pointer);
  AHardwareBuffer_Desc desc;
  AHardwareBuffer_describe(buffer, &desc);

  const bool isRgba = desc.format == AHARDWAREBUFFER_FORMAT_R8G8B8A8_UNORM;
  const bool isRgbx = desc.format == AHARDWAREBUFFER_FORMAT_R8G8B8X8_UNORM;
  if (!isRgba && !isRgbx) return kBadFormat;

  const uint32_t width = desc.width;
  const uint32_t height = desc.height;
  const size_t rowBytes = static_cast<size_t>(width) * 4;
  const size_t needed = rowBytes * height;

  void* destinationAddress = env->GetDirectBufferAddress(destination);
  if (destinationAddress == nullptr || static_cast<size_t>(capacity) < needed) return kBadDestination;

  void* source = nullptr;
  if (AHardwareBuffer_lock(buffer, AHARDWAREBUFFER_USAGE_CPU_READ_OFTEN, -1, nullptr, &source) != 0 || source == nullptr) {
    return kLockFailed;
  }

  // desc.stride は、1 行ぶんの「画素の数」（バイトではない）
  const size_t sourceRowBytes = static_cast<size_t>(desc.stride) * 4;
  const auto* sourceBytes = static_cast<const uint8_t*>(source);
  auto* destinationBytes = static_cast<uint8_t*>(destinationAddress);
  for (uint32_t y = 0; y < height; ++y) {
    memcpy(destinationBytes + y * rowBytes, sourceBytes + y * sourceRowBytes, rowBytes);
  }
  if (isRgbx) {
    // X の 1 バイトは決まっていない値なので、見える色にならないよう、不透明にそろえる
    for (size_t i = 3; i < needed; i += 4) destinationBytes[i] = 0xFF;
  }

  AHardwareBuffer_unlock(buffer, nullptr);
  return kOk;
}

extern "C" JNIEXPORT void JNICALL
Java_dev_nekoui_lookdetector_FrameBridge_release(JNIEnv*, jclass, jlong pointer) {
  if (pointer == 0) return;
  AHardwareBuffer_release(bufferOf(pointer));
}
