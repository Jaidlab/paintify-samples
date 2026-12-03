# paintify-samples

## Crop desk

[paintify-crop.hive.lan](https://paintify-crop.hive.lan/) prepares named, resolution-independent crop presets. Choose an original from `src/input` or `src/corpus`, or drop PNG, WebP, JXL or JPEG files anywhere on the page. A dropped `hey_guys.muse.painting.jxl` selects `input/hey_guys`. If both collections have that stem, select the intended entry. Unrecognized images get a `local/<stem>` entry; the **Entry** selector lets you change the association without changing the reference image.

Choose an aspect ratio, drag the frame to position it and drag its lower-right corner to resize it. The inspector also accepts exact numbers. The preview uses [normal-crop](https://github.com/Jaid/normal-crop/blob/main/src/main.ts): `ratio` is width ÷ height × 100 (omit for source aspect), `size` is a percentage of the largest fitting rectangle and `x`/`y` are percentages of the remaining travel, not of the source dimensions. The MIT implementation is vendored unmodified at revision `99ffc4a` so building does not require access to another repository.

Edits autosave to the current entry and preset in this browser. **Save as…** keeps another framing. **Copy JavaScript** copies an object literal for `normalCrop({width, height, ...options})`. Ratios are division expressions rather than rounded decimals; **Source** omits `ratio`. **Export library** downloads `paintify-crops.js` as an ES module:

```js
export default {
  "input/hey_guys": {
    landscape: {ratio: 4 / 3 * 100, size: 80, x: 50, y: 35},
  },
}
```

**Import library** reads this data-only module or an earlier JSON backup and asks before replacing matching names. It parses object literals and numeric fractions without executing code from the file.

Dropped images stay in the tab. JPEG XL falls back to a self-hosted WASM decoder in a worker when native decoding is unavailable. Presets do not overwrite the images or change generation settings in `src/input.yml`.

```sh
bun run crop:build   # build the static site in dist/crop and refresh its sample catalog
bun run crop:deploy  # rebuild and publish to ~/serve/paintify-crop on Hive over SSH
```
