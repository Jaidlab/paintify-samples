# paintify-samples

## Crop desk

[paintify-crop.hive.lan](https://paintify-crop.hive.lan/) prepares named, resolution-independent crop presets. Choose an original from `src/input` or `src/corpus`, or drop PNG, WebP, JXL or JPEG files anywhere on the page. A dropped `hey_guys.muse.painting.jxl` selects `input/hey_guys`. If both collections have that stem, select the intended entry. Unrecognized images get a `local/<stem>` entry; the **Entry** selector lets you change the association without changing the reference image.

Choose an aspect ratio, drag the frame to position it and drag its lower-right corner to resize it. The inspector also accepts exact numbers. `ratio` is width ÷ height: `1` means square, `4 / 3` means landscape and omitting it keeps the source aspect. Only `size` and `x`/`y` are percentages: size is relative to the largest fitting rectangle and position is relative to the remaining travel. The preview uses the vendored [normal-crop](https://github.com/Jaid/normal-crop/blob/99ffc4a18a364f91cdf43b6af85bc6c3cb62c079/src/main.ts) geometry, adapted to accept mathematical ratios.

Edits autosave to the current entry and preset in this browser. **Save as…** keeps another framing. **Copy JavaScript** copies an object literal for `normalCrop({width, height, ...options})`. The output omits `size` at 100 and each of `x` and `y` at 50. It also omits `ratio` in **Source** mode or when the active preset’s ratio exactly matches the reference image. A fully default crop is `{}`. Otherwise, an explicit square ratio is `ratio: 1` and other ratios use division expressions. **Export library** downloads `paintify-crops.js` as an ES module:

```js
// paintify-crops: ratio = width / height
export default {
  "input/hey_guys": {
    landscape: {ratio: 4 / 3, size: 80, y: 35},
  },
}
```

New modules include a comment identifying their ratio units. **Import library** reads them directly and converts old JSON backups from percentages. For a JavaScript file without that comment, choose **Legacy %** if it came from an older Crop desk or **Width ÷ height** for mathematical ratios. The importer never executes the file. Existing presets in browser storage migrate automatically.

Dropped images stay in the tab. JPEG XL falls back to a self-hosted WASM decoder in a worker when native decoding is unavailable. Presets do not overwrite the images or change generation settings in `src/input.yml`.

```sh
bun run crop:build   # build the static site in dist/crop and refresh its sample catalog
bun run crop:deploy  # rebuild and publish to ~/serve/paintify-crop on Hive over SSH
```
