#!/usr/bin/env bash
# Run from an unpacked third-party sources archive in a POSIX environment.
# Uses the options published by @mediabunny/ac3 1.66.8 in ac3/README.md.
set -euo pipefail
cd "$(dirname "$0")/.."
version=60a2818f76dcd1fee3155b1791304af104a0fc1b
export FFMPEG_PATH="$PWD/FFmpeg-$version"
for tool in emcc emmake emconfigure emar emranlib make git tar; do
  command -v "$tool" >/dev/null || { echo "Required tool missing: $tool" >&2; exit 1; }
done
if [[ ! -d "$FFMPEG_PATH" ]]; then
  tar -xzf "FFmpeg-$version.tar.gz"
fi
patch="$PWD/ac3/patches/ffmpeg-ac3-encoder-audio-frame-queue.patch"
(
  cd "$FFMPEG_PATH"
  if git apply --check "$patch" 2>/dev/null; then
    git apply "$patch"
  else
    git apply -R --check "$patch"
  fi
  if [[ -f ffbuild/config.mak ]]; then emmake make distclean; fi
  emconfigure ./configure \
    --target-os=none --arch=x86_32 --enable-cross-compile \
    --disable-asm --disable-x86asm --disable-inline-asm \
    --disable-programs --disable-doc --disable-debug --disable-all \
    --disable-everything --disable-autodetect --disable-pthreads \
    --disable-runtime-cpudetect --enable-avcodec \
    --enable-decoder=ac3 --enable-decoder=eac3 \
    --enable-encoder=ac3 --enable-encoder=eac3 \
    --cc=emcc --cxx=em++ --ar=emar --ranlib=emranlib \
    --extra-cflags="-DNDEBUG -Oz -flto -msimd128" --extra-ldflags="-Oz -flto"
  emmake make
)
cd ac3
mkdir -p build
emcc src/bridge.c \
  "$FFMPEG_PATH/libavcodec/libavcodec.a" "$FFMPEG_PATH/libavutil/libavutil.a" \
  -I"$FFMPEG_PATH" -s MODULARIZE=1 -s EXPORT_ES6=1 -s SINGLE_FILE=1 \
  -s ALLOW_MEMORY_GROWTH=1 -s ENVIRONMENT=web,worker -s FILESYSTEM=0 \
  -s MALLOC=emmalloc -s SUPPORT_LONGJMP=0 -s EXPORTED_RUNTIME_METHODS=cwrap,HEAPU8 \
  -s EXPORTED_FUNCTIONS=_malloc,_free -msimd128 -flto -Oz -o build/ac3.js
echo "Built ac3/build/ac3.js. See docs/音频组件.md for the worker bundling step."
