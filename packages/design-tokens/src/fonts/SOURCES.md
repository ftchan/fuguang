# Offline design fonts

The downloaded Figma Make v45 stylesheet specifies DM Sans and Noto Sans SC, weights 400/500/600/700.

Upstream sources and licenses:

- [DM Sans — Google Fonts](https://github.com/google/fonts/tree/main/ofl/dmsans), [bundled OFL](./DM-Sans-OFL.txt).
- [Noto Sans SC — Google Fonts](https://github.com/google/fonts/tree/main/ofl/notosanssc), [bundled OFL](./Noto-Sans-SC-OFL.txt).

Generated, renamed family: **Shiye Sans**. Latin glyphs come from DM Sans; Chinese comes from Noto Sans SC. The subset includes the GB2312 repertoire and all current UI characters supported by the upstream font. Other characters, including unsupported rare ideographs and emoji, use the platform's normal fallback. Font scaling remains enabled.

The app ships TTF faces for native UI and embeds WOFF2 faces inside the offline editor HTML. Neither path fetches fonts at runtime. Font licenses are also included in the app's open-source license page.

`manifest.json` records upstream input SHA-256 hashes and generated output hashes. Regeneration is optional; normal app builds use these saved assets:

```sh
python3 -m venv /tmp/shiye-font-builder
/tmp/shiye-font-builder/bin/pip install 'fonttools[woff]==4.68.0'
/tmp/shiye-font-builder/bin/python scripts/build-design-fonts.py --source-dir /path/to/upstream-inputs
npm run editor:bundle
```

The input directory contains `DM-Sans.ttf`, `Noto-Sans-SC.ttf` and both OFL text files. The build script derives static faces at the four design weights, merges the subsets and writes both TTF and WOFF2 assets.

The paper texture in `../paper-noise.png` is rasterized from `../paper-noise.svg`, the original design's 160×160 fractal-noise SVG (seed 0, frequency .85, three octaves, original color matrix). It is tiled over the gradient instead of approximating the grain with a flat fill.
