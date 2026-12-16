cmake_minimum_required(VERSION 3.20)
project(voice_me_native LANGUAGES C CXX)
include(FetchContent)
set(BUILD_SHARED_LIBS OFF CACHE BOOL "" FORCE)
set(WHISPER_BUILD_TESTS OFF CACHE BOOL "" FORCE)
set(WHISPER_BUILD_EXAMPLES OFF CACHE BOOL "" FORCE)
set(WHISPER_BUILD_SERVER OFF CACHE BOOL "" FORCE)
set(GGML_NATIVE OFF CACHE BOOL "" FORCE)
set(GGML_METAL ON CACHE BOOL "" FORCE)
set(GGML_METAL_EMBED_LIBRARY ON CACHE BOOL "" FORCE)
FetchContent_Declare(whisper_cpp
  GIT_REPOSITORY https://github.com/ggml-org/whisper.cpp.git
  GIT_TAG v1.8.4
  GIT_SHALLOW TRUE
)
FetchContent_MakeAvailable(whisper_cpp)
add_executable(voice-whisper whisper.cpp)
target_compile_features(voice-whisper PRIVATE cxx_std_17)
target_link_libraries(voice-whisper PRIVATE whisper)
