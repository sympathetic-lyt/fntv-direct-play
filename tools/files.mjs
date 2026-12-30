const names=paths=>paths.trim().split(/\s+/);
const inDir=(dir,paths)=>names(paths).map(name=>dir+'/'+name);
export const sourceFiles=[
  ...names('.gitignore .gitattributes LICENSE README.md THIRD_PARTY.md PRIVACY.md 使用说明.md package.json package-lock.json'),
  ...inDir('docs','开发与验证.md 发布.md 音频组件.md bind.png popup.png sites.png menu-local.png menu-native.png'),
  ...inDir('src',`
    action.js adapter.js background.js buffer.js chooser.js common.js content.js details.js engine.js
    frame.js handoff.js hdr.js input.js localmenu.js matroska.js native-tracks.js native.js origin.js
    picture.js player.css player.html player.js popup.css popup.html popup.js qualities.js
    render.js site.js tempo.js track-selection.js tracks.js transport.js vision.js widgets.js
  `),
  ...inDir('tests',`
    binding.mjs browser.mjs buffer.test.mjs centering.mjs display.mjs harness.mjs hdr.mjs hdr.test.mjs input.test.mjs live.mjs modes.mjs
    native-fixture.mjs native-ui.mjs origin.test.mjs perf.mjs pixels.mjs platform.mjs probe.mjs
    quality.test.mjs reader.test.mjs release.mjs shimmer.mjs site.mjs startup.mjs
    meter.mjs tempo.mjs tempo.test.mjs track-ui.mjs tracks.test.mjs background.test.mjs package.test.mjs
  `),
  ...inDir('tools',`
    audit.mjs build.mjs files.mjs fixtures.mjs icon.mjs package.mjs rebuild-audio.sh
    relink.mjs upstream.mjs zip.mjs
  `)
].sort();
export const runtimeFiles=[
  ...names(`
    manifest.json LICENSE 使用说明.md THIRD_PARTY.md PRIVACY.md
    adapter.js background.js content.js frame.html frame.js player.html player.css player.js
    popup.html popup.css popup.js ac3.worker.js icon16.png icon32.png icon48.png icon128.png
  `),
  ...inDir('licenses',`
    AC3-BUILD.md AC3-MPL-2.0.txt Mediabunny-MPL-2.0.txt FFmpeg-LGPL-2.1.txt
    FFmpeg-LICENSE.md bridge.c ffmpeg-ac3-encoder-audio-frame-queue.patch
  `)
].sort();
