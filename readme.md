# paintify-samples

Generated images are saved as JPEG XL using `cjxl` from PATH: quality 90, effort 11, Brotli effort 11 and 100 iterations. Expert options are enabled and JPEG lossless transcoding is disabled so JPEG responses also use quality 90. Existing image outputs are skipped, not converted. MessagePack traces retain the original provider response bytes.

Outputs use `out/generated/<input>/<input>.<model>.<style>.jxl`, for example `out/generated/hey_guys/hey_guys.imagine.oil.jxl`. Traces use the same stem with `.msgpack.br`; repeated traces receive `_2`, `_3` and so on. Skip checks match the input, model and style. Legacy filenames are left unchanged and do not count as completed outputs under this naming scheme.

Use `--style oil` to override the default painting style (or the per-entry style in `src/corpus.yml`) for all selected inputs. Available presets: `painting`, `oil`, `watercolor`, `impressionist`, `impasto`, `abstract`, `3d`, `hyperrealistic` and `svg`. The SVG preset produces a raster image in a vector-friendly style, not an actual SVG file.

Use `--attributes "dimensional,well-balanced,bold"` to replace the default prompt attributes. Custom attributes are included in image and trace filenames, for example `loss.imagine.painting.dimensional+well-balanced+bold.jxl`.

Muse Image 1.0 uses a fixed 2.56 MP output budget (1600 × 1600 for square images). Input sizes (1K/2K) do not affect Muse; the requested size only specifies the aspect ratio. Muse always requests high reasoning and PNG output, with all planning tools left enabled. Each generation still returns one sample.

## Corpus inputs

By default, `bun run build` reads entries from `src/corpus/<id>/meta.ts`. Each entry needs a local `image.jxl`, a local `image.svg` or a direct HTTP(S) image URL in its metadata `source` field. The directory ID is the input name for `--only-image` and generated filenames. The default-exported metadata may specify a crop in normal-crop units, for example:

```ts
export default {
  title: 'two-eyed Mike Wazowski',
  source: 'https://i.kym-cdn.com/photos/images/original/001/561/343/e75.jpg',
  crop: {ratio: 1, size: 54, x: 81, y: 100},
}
```

Local source precedence is `image.jxl` → `image.svg` → the metadata source URL. If neither local image exists, the source is fetched only when the entry is needed and the original response bytes are saved at `out/cache/corpus/<id>/source/<sha256-of-url>.bin`. Subsequent loads reuse that file offline; changing the URL selects a different source cache key. Delete the cached source file to refresh the same URL. Failed downloads and invalid images are not cached. The corpus directory itself is never modified.

On load, `djxl` decodes JPEG XL and Sharp decodes supported raster formats such as JPEG, PNG and WebP. A static, self-contained SVG remains unchanged as the vector master and is rendered to a lossless PNG with its longest edge at 4096 pixels before cropping. SVGs need positive dimensions or a positive viewBox; external resources and active content are rejected. Aspect ratio and transparency are preserved. The same pixel geometry as the crop desk is used to extract the crop (the whole image if no crop is specified). Each model receives a lossless PNG with no alpha channel: transparent and partially transparent pixels are composited onto pure white (`#FFFFFF`) before upload. The cropped dimensions determine the output aspect ratio unless explicitly overridden. The original images and crop-desk previews retain their transparency.

Cropped PNGs are cached at `out/cache/corpus/<id>/<sha256>.png`. The key covers the source image bytes, normalized crop options and preparation algorithm version, not the title or source URL. Changing the image or crop produces a new cache entry; repeated runs reuse it. If the crop has an alpha channel, its opaque upload PNG is cached separately at `out/cache/corpus/<id>/upload/<sha256>.png`, keyed by the cropped image bytes and upload preparation version/background. Opaque inputs are reused byte-for-byte. The cache is disposable and ignored by Git. Existing generated outputs still follow the normal skip rules, so choose a new output directory or remove the relevant outputs to regenerate after editing a crop.

Use `bun run build --prepare-only` to populate the cache without calling an image model. It also accepts `--only-image <id>`.

An explicit `--input-dir` may point to another structured corpus or a legacy directory of images; `--output-dir` keeps separate generations apart. Optional generation settings are read from the YAML file beside the input directory (for example `src/corpus.yml`). Both `djxl` for corpus input preparation and `cjxl` for generated output encoding must be on PATH when needed.

## Source comparison

[paintify-compare.hive.lan](https://paintify-compare.hive.lan/) compares the current corpus with researched alternatives. The 2026-12-08 follow-up covers the 17 entries missing from the first source audit and opens with **Newly audited** selected. The filter also exposes entries with suggestions, the complete corpus, recommendations, alternatives needing review and undecided entries. Earlier accepted replacements and keep decisions are recorded in the research notes; resolved suggestions are retired. The build reads the live corpus, so later additions remain visible as **Added since audit**.

Use **Side by side** for different framing, **Wipe** for a draggable divider or **Toggle** to hold Space for the current image and release for the suggestion. Toggle also has a hold button for touch and keyboard use. Scroll over either image to zoom and drag to pan. **Fit** fits each source independently; **100%** maps one source pixel to one CSS pixel. Pan shares normalized image coordinates. Neither view stretches images with different aspect ratios. **Pixel edges** disables interpolation, and the background selector helps inspect transparency.

**Full image** shows the uncropped current source. **Current crop** displays its exact generation crop while leaving the candidate in full, because a different source can need different crop coordinates. Dimensions, original downloads, source pages, framing notes and provenance remain available below the viewer. Multiple candidates have a source selector, and the URL identifies the open entry and alternative.

**Keep current**, **Use candidate** and **Revisit** save decisions and notes in this browser; they do not modify corpus files. **Export review** downloads JSON with the choices, selected alternatives and source references. **Import** validates and merges an export for the current catalog. Follow-up audits use separate browser storage, preserving earlier decisions while starting the new review undecided. Browser storage failures leave choices in memory and show an export reminder. Outside text fields and the image stage, **← / →** move between entries; within the stage, arrow keys pan. **0** fits and **1** selects actual size.

```sh
bun run compare:build   # build dist/compare from the live corpus and saved suggestions
bun run compare:serve   # serve the built app at http://127.0.0.1:5193
bun run compare:deploy  # build and atomically publish to ~/serve/paintify-compare on Hive
```

The audited metadata is in `compare/suggestions.json`. Candidate originals default to `private/agent/downloads/corpus-quality-<auditDate>` using the date in the suggestions file; pass `--candidates <directory>` to `scripts/buildCompare.ts` to use another copy. Missing direct raster downloads can be recovered from their recorded URLs. Extracted video stills and the exact SVG must be restored from the saved candidate files, so retain that directory. The built app is self-contained: it publishes lossless PNG comparison images, small navigation thumbnails, unchanged original downloads and the catalog. Browsers do not fetch comparison images from third-party websites. Generated assets remain outside Git. Set `COMPARE_PORT` to change the local server port.

## Muse contact sheet

[paintify-muse.hive.lan](https://paintify-muse.hive.lan/) lays out corpus items by row and styles by column. A numbered thumbnail opens the stack for that cell; a dash means there are no saved shots. Click the large image or use **← / →** to cycle in either direction with wraparound. The shot picker jumps directly to any take. Hold **Space** to compare with the original input and release to return to the same shot. On touchscreens, hold **Hold for original** instead. **Esc** returns to the matrix. Holding Space in the matrix compares the cover thumbnails with their inputs.

Use **Items** and **Styles** in the toolbar to choose which rows and columns are visible. By default, only entries with at least one saved shot in the full catalog are checked. Empty entries remain in the lists so you can show them manually. Both lists are searchable; **Show matches** and **Hide matches** affect only the current search. Close the list with **Done** or **Esc**. Your choices survive a reload; an untouched entry becomes visible when it gets its first shot.

**Lock style** is checked by default. Uncheck it to cycle through the enabled styles for the same corpus item, even if the quick style filter is set to a single column. At a stack boundary the viewer moves to the next or previous nonempty style in column order, wrapping within the row. Checking the box again locks the current style. The preference is saved in this browser.

The viewer toolbar includes a scrollable filmstrip. Click a thumbnail to jump directly to that shot. With **Lock style** checked it shows the current stack; unchecked, it groups the item’s shots by enabled style in navigation order. The highlighted thumbnail follows the displayed image, not a pending request.

Search by title or corpus ID, or filter to a single style. **Next unseen** (**N** in the viewer) visits unreviewed shots in the filtered matrix without making you close each stack. Reviewed counts and the last opened shot in each stack survive a reload in this browser. The grid loads small WebP covers, not thousands of JXLs. The viewer opens the saved full-resolution JXL, with the same self-hosted decoder fallback as the crop desk. The filename below the viewer identifies the source relative to `out/`.

```sh
bun run muse:build   # rebuild dist/muse from existing outputs; no generation calls
bun run muse:deploy  # build, sync and atomically publish to ~/serve/paintify-muse on Hive
```

The build reads `src/corpus`, the `out/run_muse` and numbered `out/run_muse_N` JXL/JSON pairs (including nested custom-prompt runs) and legacy `*.muse.<style>[.<attributes>].jxl` outputs in `generated`, `corpus`, `sunburst-corpus` and `muse-smoke-test` under `out/`. Repeated requests in separate runs are separate shots; attribute variants share the base style’s column. Counts come from saved files, not a frozen inventory. For comparison, the build resolves each recorded input hash against cached uploads or extracts the input image from the matching legacy trace. If neither is available it labels the current prepared corpus input as a fallback. Only images, the review catalog and static app assets are published – not traces or raw sidecars. Deployment requires SSH and rsync (cwRsync on Windows); unchanged media are hard-linked from the previous release on Hive.

## Crop desk

[paintify-crop.hive.lan](https://paintify-crop.hive.lan/) prepares named, resolution-independent crop presets. The catalog lists entries with `meta.ts` and a local `image.jxl`, a local `image.svg` or a source URL. Building the static crop desk materializes full, uncropped references from the shared source cache (SVG and source-only entries are published as PNGs), so the deployed site does not need to contact the source server. A dropped `two_eyed_mike_wazowski.muse.painting.jxl` selects `corpus/two_eyed_mike_wazowski`. You can still open PNG, WebP, JXL or JPEG files and assign them to a corpus entry without changing the reference image. Presets belonging to removed or legacy entries remain stored and exportable, but do not appear in the entry selector.

Choose an aspect ratio, drag the frame to position it and drag its lower-right corner to resize it. The inspector also accepts exact numbers. `ratio` is width ÷ height: `1` means square, `4 / 3` means landscape and omitting it keeps the source aspect. Only `size` and `x`/`y` are percentages: size is relative to the largest fitting rectangle and position is relative to the remaining travel. The preview uses the vendored [normal-crop](https://github.com/Jaid/normal-crop/blob/99ffc4a18a364f91cdf43b6af85bc6c3cb62c079/src/main.ts) geometry, adapted to accept mathematical ratios.

A checkmark (✓) in both corpus dropdowns identifies an entry with a valid explicit crop in `meta.ts`. A diamond (◇) marks an uncropped original whose pixel dimensions have an exact aspect ratio of 1:1, 4:3, 3:4, 16:9 or 9:16. An unmarked entry still needs a crop. An explicit crop must produce a nonempty pixel rectangle; invalid crops and browser-local drafts do not count. When an original has a crop in `meta.ts`, the desk opens the full reference with **Corpus crop (meta.ts)** selected. Editing that framing creates a separate local draft; it never changes the repository crop or overwrites older browser presets. Copy the crop options back into `meta.ts` and rebuild to change the generation input. Other edits autosave to the current entry and preset in this browser. **Save as…** keeps another framing. **Copy JavaScript** copies an object literal for `normalCrop({width, height, ...options})`. The output omits `size` at 100 and each of `x` and `y` at 50. It also omits `ratio` in **Source** mode or when the active preset’s ratio exactly matches the reference image. A fully default crop is `{}`. Otherwise, an explicit square ratio is `ratio: 1` and other ratios use division expressions. **Export library** downloads `paintify-crops.js` as an ES module:

```js
// paintify-crops: ratio = width / height
export default {
  "corpus/two_eyed_mike_wazowski": {
    landscape: {ratio: 4 / 3, size: 80, y: 35},
  },
}
```

New modules include a comment identifying their ratio units. **Import library** reads them directly and converts old JSON backups from percentages. For a JavaScript file without that comment, choose **Legacy %** if it came from an older Crop desk or **Width ÷ height** for mathematical ratios. The importer never executes the file. Existing presets in browser storage migrate automatically.

Dropped images stay in the tab. JPEG XL falls back to a self-hosted WASM decoder in a worker when native decoding is unavailable. Browser presets do not overwrite the source images, repository metadata or generation settings.

```sh
bun run crop:build   # build the static site in dist/crop and refresh its sample catalog
bun run crop:deploy  # rebuild and publish to ~/serve/paintify-crop on Hive over SSH
```
