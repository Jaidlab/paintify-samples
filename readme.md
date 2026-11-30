# paintify-samples

## Crop desk

[paintify-crop.hive.lan](https://paintify-crop.hive.lan/) prepares named, resolution-independent crop presets. Choose an original from `src/input` or `src/corpus`, or drop PNG, WebP, JXL or JPEG files anywhere on the page. A dropped `hey_guys.muse.painting.jxl` selects `input/hey_guys`. If both collections have that stem, select the intended entry. Unrecognized images get a `local/<stem>` entry; the **Entry** selector lets you change the association without changing the reference image.

Choose an aspect ratio, drag the frame to position it and drag its lower-right corner to resize it. The inspector also accepts exact numbers. The preview uses [normal-crop](https://github.com/Jaid/normal-crop/blob/main/src/main.ts): `ratio` is width ÷ height × 100 (omit for source aspect), `size` is a percentage of the largest fitting rectangle and `x`/`y` are percentages of the remaining travel, not of the source dimensions. The MIT implementation is vendored unmodified at revision `99ffc4a` so building does not require access to another repository.

Edits autosave to the current entry and preset in this browser. **Save as…** keeps another framing. **Copy JSON** copies just the options for `normalCrop({width, height, ...options})`. **Export library** downloads `paintify-crops.json`; **Import JSON** merges that file and asks before replacing matching names. For example:

```json
{
  "input/hey_guys": {
    "square": {"ratio": 100, "size": 80, "x": 50, "y": 35}
  }
}
```

Dropped images stay in the tab. JPEG XL falls back to a self-hosted WASM decoder in a worker when native decoding is unavailable. Presets do not overwrite the images or change generation settings in `src/input.yml`.

```sh
bun run crop:build   # build the static site in dist/crop and refresh its sample catalog
bun run crop:deploy  # rebuild and publish to ~/serve/paintify-crop on Hive over SSH
```
