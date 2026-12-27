cmake_minimum_required(VERSION 3.20)
project(spectrum_whisper LANGUAGES C CXX)
set(CMAKE_CXX_STANDARD 17)
set(BUILD_SHARED_LIBS OFF CACHE BOOL "" FORCE)
set(WHISPER_BUILD_TESTS OFF CACHE BOOL "" FORCE)
set(WHISPER_BUILD_EXAMPLES OFF CACHE BOOL "" FORCE)
set(WHISPER_BUILD_SERVER OFF CACHE BOOL "" FORCE)
set(WHISPER_BUILD_IS_DEV OFF CACHE BOOL "" FORCE)
set(WHISPER_BUILD_COMMIT "96ec4d9823e9d0211944172da35f9f29134af990" CACHE STRING "" FORCE)
set(WHISPER_BUILD_NUMBER 0 CACHE STRING "" FORCE)
# A tarball inside this application's checkout must not inherit its parent Git
# revision as ggml's build identity.
set(GIT_EXE "" CACHE FILEPATH "" FORCE)
set(GGML_BUILD_COMMIT "96ec4d9823e9d0211944172da35f9f29134af990" CACHE STRING "" FORCE)
set(GGML_NATIVE OFF CACHE BOOL "" FORCE)
set(GGML_OPENMP OFF CACHE BOOL "" FORCE)
set(GGML_BLAS OFF CACHE BOOL "" FORCE)
add_subdirectory(${WHISPER_SOURCE} upstream)
add_executable(spectrum_whisper bridge.cpp)
target_link_libraries(spectrum_whisper PRIVATE whisper)
target_link_options(spectrum_whisper PRIVATE --no-entry
  -sMODULARIZE=1 -sEXPORT_ES6=1 -sENVIRONMENT=worker
  -sFILESYSTEM=0 -sALLOW_MEMORY_GROWTH=1 -sINITIAL_MEMORY=67108864
  -sMAXIMUM_MEMORY=2147483648 -sSTACK_SIZE=8388608 -sABORTING_MALLOC=0
  -sEXPORTED_FUNCTIONS=[_stt_init,_stt_run,_stt_result,_stt_free,_malloc,_free]
  -sEXPORTED_RUNTIME_METHODS=[UTF8ToString,HEAPU8,HEAPF32])
if(SPECTRUM_THREADS)
  target_link_options(spectrum_whisper PRIVATE -pthread
    "-sPTHREAD_POOL_SIZE=Math.max(0,Math.min(7,(Module['inferenceThreads']||2)-1))"
    -sPTHREAD_POOL_SIZE_STRICT=1 -sEXPORTED_RUNTIME_METHODS=[UTF8ToString,HEAPU8,HEAPF32,PThread])
endif()

if(GGML_WEBGPU)
  target_compile_definitions(spectrum_whisper PRIVATE SPECTRUM_GPU)
  target_link_options(spectrum_whisper PRIVATE "-sJSPI_EXPORTS=[stt_init,stt_run,stt_free]")
endif()
