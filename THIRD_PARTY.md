# Third-party software

FnTV Direct Play's own code uses the MIT license in LICENSE. Third-party software retains its original licenses.

## Mediabunny and @mediabunny/ac3

Copyright Vanilagy and contributors. Both packages use MPL 2.0. They are bundled from the unmodified 1.66.8 npm packages. Their source is available in the accompanying third-party sources archive and in the original [Mediabunny package](https://registry.npmjs.org/mediabunny/-/mediabunny-1.66.8.tgz) and [AC3 package](https://registry.npmjs.org/@mediabunny/ac3/-/ac3-1.66.8.tgz). See licenses/Mediabunny-MPL-2.0.txt and licenses/AC3-MPL-2.0.txt in the extension.

## FFmpeg

This software uses libraries from [FFmpeg](https://ffmpeg.org/) under the GNU Lesser General Public License, version 2.1 or later. Copyright the FFmpeg developers. See licenses/FFmpeg-LGPL-2.1.txt and licenses/FFmpeg-LICENSE.md in the extension. The audio worker uses libavcodec and libavutil compiled to WebAssembly by @mediabunny/ac3, including that project's audio frame queue configuration fix. No other FFmpeg changes were made here.

The same release provides fntv-direct-play-third-party-sources-v1.0.0-beta.5.zip with the [FFmpeg source snapshot](https://github.com/FFmpeg/FFmpeg/tree/60a2818f76dcd1fee3155b1791304af104a0fc1b), patch, bridge, worker source and rebuild instructions. Download this archive alongside the extension and the project's source archive. If you redistribute the extension, provide equivalent access to these materials from the same location and retain all license texts.

You may modify and rebuild these components for your own use, including reverse engineering to debug such changes. Follow licenses/AC3-BUILD.md and the supplied rebuild instructions. Replace ac3.worker.js with the rebuilt worker and reload the unpacked extension. No signing key is needed.

The optional development-only FFmpeg executable for Windows used to create synthetic test videos is not shipped in this extension. No fnOS application code or media files are distributed.
