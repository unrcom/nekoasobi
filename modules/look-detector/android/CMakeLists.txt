cmake_minimum_required(VERSION 3.13)
project(nekoui_lookframe)

# コマの箱（AHardwareBuffer）を、1 回だけ読んで、1 回だけ返すための小さな橋（R-08）。
# 通信・保存の言葉は持たない（NFR1.1）。
add_library(nekoui_lookframe SHARED src/main/cpp/frame_bridge.cpp)

find_library(android-lib android)
find_library(log-lib log)

target_link_libraries(nekoui_lookframe ${android-lib} ${log-lib})
