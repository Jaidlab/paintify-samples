# paintify-samples

`bun run generate` produces shots. `bun run build` **never calls an image model**: it builds a static review SPA from saved shots. These entry points replace the former `build` generation command and the private Muse runner.

**Image format:** All three static apps publish JXL images only, including thumbnails, input references, downloads and icons. Prepared-image caches also use lossless JXL. Original source material and exact provider payloads inside traces keep their original bytes; PNG used between codecs or for provider requests is not a published image format. Install `cjxl` and `djxl` on PATH for builds and image preparation.

```sh
bun run generate --only-image ankha --only-model muse,gpt --style oil,watercolor --shots 3 --dry-run
bun run generate --only-image ankha --only-model muse,gpt --style oil,watercolor --shots 3 --concurrency 2
bun run build
bun run review:serve   # http://127.0.0.1:5194
```

## Generation

The default is all six models (`gemini`, `gpt`, `imagine`, `mai`, `muse` and `qwen`), one style per entry (`painting` unless overridden in YAML), one shot and one worker. `--only-model`, `--only-image`, `--style` (alias `--only-style`) and `--only-orb` take comma-separated or repeated selections. `--shots N` fills the seeds 1 through N; increasing it adds seeds without redoing intact ones. Use `--dry-run` to prepare all selected inputs and print resolved prompts, provider fields and job count before spending requests.

- `--all-styles` sweeps every preset in `src/styles`: the artwork styles `painting`, `oil`, `watercolor`, `impressionist`, `impasto`, `abstract`, `3d`, `hyperrealistic` and `svg`, then the standalone prompts `enhance`, `ps1`, `chaos`, `planes`, `knife_drip`, `propaganda`, `claymation`, `ms_paint`, `pop_art`, `cubism`, `stained_glass`, `corporate_memphis`, `frutiger_aero`, `synthwave`, `uncanny`, `fauvism` and `renaissance`. `svg` is a vector-friendly raster style. `enhance` asks for a sharper, cleaner image and sometimes, in a second paragraph, for recovered details and repaired artifacts; it does not change the model’s output resolution. `ps1` asks for PlayStation 1–style low-poly graphics. `--attributes "dimensional,well-balanced,bold"` replaces the normal restyling attributes but does not modify standalone prompts.
- Every take is a **seed** from 1 to 65 536, the range of Slop Gallery’s seeds. The seed picks the wording of sampled styles and Orbs, and models that accept a seed (currently Qwen) receive it, so a seed is one environment: every input and model of seed 3 gets the same prompt.
- A standalone prompt can be a [`TextGraph`](https://github.com/Jaid/text-graph) instead of a string. Such a **sampled style** words each seed differently. `ps1` has 92 160 wordings: it says “restyle”, “change”, “transform” or “convert”, names the image as “it”, “this image”, “the provided input” and so on or not at all, says “to” or “into”, “low-poly”, “lowpoly” or “low poly”, “graphics”, “visuals” or “optics” and “PlayStation 1” or “PS1”, may add “cheap”, “retro”, “3D” and “old”, and may follow “game” with “screenshot”, “world” or “scene”. `enhance` has hundreds of millions: one of six verbs, an optional object like “it”, “this image” or “the provided input”, one to three of eight quality words in random order, and half of the time a second paragraph like “Restore fine details and contrast and fix compression artifacts where needed”, whose repair clause and its condition are optional in turn. Graphs are written with the helpers `space`, `paragraph`, `maybe` and `oneOf` from `src/lib/sentence.ts`; an array passed to `maybe` or `oneOf` is a sequence of segments rather than a list of strings to pick from. Every graph begins with the instruction start of `GraphStyle`: “Please”, a verb from `getInstructionWords()` and an object from `getInstructionObject()`, like “this image” or “the provided input”, which a preset can override.
- Each preset is a class in `src/styles/<id>/Style.ts`, listed in `src/styles/index.ts` in sweep order. Fixed standalone prompts extend `PromptStyle` with a `prompt` string. Sampled ones extend `GraphStyle` and return what follows the instruction start from `getStyle()`. Artwork styles extend `ArtworkStyle`, a `GraphStyle` with the fixed start “Please restyle this image” and a description built from the take’s options, and override its `suffixAttributes`, `noun` and `instruction`. All of them build on `src/styles/base/Style.ts`.
- `--only-orb frost,paint` or `--all-orbs` loads prompt Orbs from the `promptOrbs` registry of a **trusted local** Slop Gallery checkout (`~/git/slop.gallery`, configurable with `--gallery-dir`), whose modules are evaluated. Each Orb asks with its own prompt for the seed, as in the gallery. With no style selector these run alone.
- `--prompt "Restyle this as a woodcut." --prompt-id woodcut` sends verbatim text, with its own review column. It is an alternative to styles, attributes and Orbs.
- The old Muse sweep is `bun run generate --only-model muse --all-styles --all-orbs --strict-crops --lossless`. Strict preflight requires an explicit crop or a natural 1:1, 4:3, 3:4, 16:9 or 9:16 ratio. Neither restriction nor lossless storage is Muse-specific.
- Jobs continue after individual failures. A timestamped JSON in `out/reports/generation/` records the results root and counts for generated, already present, content-rejected, empty-response, resilient upstream skips and unexpected failures. Unexpected failures set a nonzero exit status. `--resilient` does not suppress input, credential configuration or local storage errors. Use `--help` for all options.
- By default, `--concurrency N` limits jobs across all models combined. With `--parallel-models`, it limits each model independently: three models with `--concurrency 2` can run up to six jobs at once. With the default concurrency of one, each model runs one job at a time without waiting for the others.

Each completed shot is a pair in the folder of its seed: `out/results/<corpus_id>/<style_id>/<model_id>/<seed>/<corpus_id>_<style_id>.jxl` and a matching `.msgpack`. For example, the oil painting of `ankha` by Muse for seed 1 is `out/results/ankha/oil/muse/1/ankha_oil.{jxl,msgpack}`, so a copied file still says what it shows. Presets use their style ID; Orbs use `orb_<id>` and custom prompts use `prompt_<id>`. Attributes are recorded in the trace rather than creating more directories. `--output-dir` replaces `out/results`, not the three directories beneath it. To review an alternate results root stored elsewhere under `out/`, build with `--results-dir` pointing to it, or with `--include-archives` to review all of `out/`.

Rerunning skips a seed when its fingerprint and JXL digest match. Otherwise, such as after a changed upload, prompt, effective provider setting or storage profile, or for a failed, damaged or incomplete attempt, the run moves everything in the seed folder to `out/results_superseded/<run>/` under the same relative path and generates the seed anew. The run summary names that archive. `--output-dir` roots get a `<root>_superseded` beside them. Historical layouts remain reviewable but do not fill new seeds. A transient `.lock` in the seed folder excludes other writers to the same take; remove a stale lock after a hard kill only once its writer has stopped.

Default storage is JXL quality 90, effort 11, Brotli effort 11 and 100 iterations. `--lossless` uses effort 7, preserving PNG pixels or losslessly transcoding JPEG. The `.msgpack` file is plain, uncompressed MessagePack: decoding it gives `[metadata, trace]`. Metadata includes the seed, resolved request, variant, fingerprint, dimensions, hashes and timing. The trace retains the exact upload and original provider bytes or error. The trace is committed before the JXL; a failed provider attempt has a trace but no image and is not shown in review. There is no per-shot JSON sidecar.

Muse Image 1.0 uses a fixed 2.56 MP output budget (1600 × 1600 for square images). Input sizes (1K/2K) do not affect Muse; the requested size only specifies the aspect ratio. Muse always requests high reasoning and PNG output, with all planning tools left enabled. Each generation still returns one sample.

## Corpus inputs

By default, `bun run generate` reads entries from `src/corpus/<id>/meta.ts`. Each entry needs a local `image.jxl`, a local `image.svg` or a direct HTTP(S) image URL in its metadata `source` field. The directory ID is the input name for `--only-image` and generated output directories. The default-exported metadata may specify a crop, for example:

```ts
export default {
  title: 'two-eyed Mike Wazowski',
  source: 'https://i.kym-cdn.com/photos/images/original/001/561/343/e75.jpg',
  crop: {ratio: 1, radius: 54, x: 71.6, y: 73},
}
```

- `ratio` is width ÷ height. Omit it to keep the source aspect.
- `radius` is the crop’s short side as a percentage of the image’s short edge (default 100, at most 400). It never depends on the ratio or on where the crop would touch the image bounds. On a 1600 × 900 image, `radius: 100` gives 900 × 900 at ratio 1, 900 × 1200 at ratio 3 / 4 and the full image at ratio 16 / 9.
- `x` and `y` are the crop’s center as percentages of the image width and height (default 50).

A crop may extend past the image. The excess repeats the nearest edge pixels, like NumPy’s `pad(mode='edge')`. A crop is invalid if it rounds to zero pixels or its long side exceeds 400% of the image’s long edge, which only extreme ratios reach. The former `size` and `position` options, and x/y measured along the remaining travel, are rejected rather than reinterpreted.

Local source precedence is `image.jxl` → `image.svg` → the metadata source URL. If neither local image exists, the source is fetched only when the entry is needed and the original response bytes are saved at `temp/cache/corpus/<id>/source/<sha256-of-url>.bin`. Subsequent loads reuse that file offline; changing the URL selects a different source cache key. Delete the cached source file to refresh the same URL. Failed downloads and invalid images are not cached. The corpus directory itself is never modified.

On load, `djxl` decodes JPEG XL and Sharp decodes supported raster formats such as JPEG, PNG and WebP. A static, self-contained SVG remains unchanged as the vector master and is rendered to a lossless PNG with its longest edge at 4096 pixels before cropping. SVGs need positive dimensions or a positive viewBox; external resources and active content are rejected. Aspect ratio and transparency are preserved. The same pixel geometry as the crop desk is used to extract the crop (the whole image if no crop is specified), padding any overflow with edge pixels, alpha included. Each model receives a lossless PNG with no alpha channel: transparent and partially transparent pixels are composited onto pure white (`#FFFFFF`) before upload. The cropped dimensions determine the output aspect ratio unless explicitly overridden. The original images and crop-desk previews retain their transparency.

Cropped images are cached at `temp/cache/corpus/<id>/<sha256>.jxl`. The key covers the source image bytes, normalized crop options and preparation algorithm version, not the title or source URL. If the crop has an alpha channel, its white-composited upload is cached separately at `temp/cache/corpus/<id>/upload/<sha256>.jxl`. The generator reconstructs the provider PNG in memory and fingerprints those wire bytes, not the JXL container. Review builds can still match historical uploads against older PNG caches.

`out/` holds generation results, reports and historical runs. Reusable caches belong in `temp/cache/`, including review thumbnails under `temp/cache/review/`. When upgrading an existing checkout, move the contents of `out/cache/` into `temp/cache/` to keep downloaded sources and historical references available offline.

Use `bun run generate --prepare-only` to populate the cache without calling an image model. It also accepts `--only-image <id>`.

An explicit `--input-dir` may point to another structured corpus or a legacy directory of images; `--output-dir` keeps separate generations apart. Optional generation settings are read from the YAML file beside the input directory (for example `src/corpus.yml`). Both `djxl` for corpus input preparation and `cjxl` for generated output encoding must be on PATH when needed.

## Source comparison

[paintify-compare.hive.lan](https://paintify-compare.hive.lan/) compares the current corpus with researched alternatives. The 2026-12-08 follow-up covers the 17 entries missing from the first source audit and opens with **Newly audited** selected. The filter also exposes entries with suggestions, the complete corpus, recommendations, alternatives needing review and undecided entries. Earlier accepted replacements and keep decisions are recorded in the research notes; resolved suggestions are retired. The build reads the live corpus, so later additions remain visible as **Added since audit**.

Use **Side by side** for different framing, **Wipe** for a draggable divider or **Toggle** to hold Space for the current image and release for the suggestion. Toggle also has a hold button for touch and keyboard use. Scroll over either image to zoom and drag to pan. **Fit** fits each source independently; **100%** maps one source pixel to one CSS pixel. Pan shares normalized image coordinates. Neither view stretches images with different aspect ratios. **Pixel edges** disables interpolation, and the background selector helps inspect transparency.

**Full image** shows the uncropped current source. **Current crop** displays its exact generation crop while leaving the candidate in full, because a different source can need different crop coordinates. Dimensions, full JXL downloads, source pages, framing notes and provenance remain available below the viewer. Multiple candidates have a source selector, and the URL identifies the open entry and alternative.

**Keep current**, **Use candidate** and **Revisit** save decisions and notes in this browser; they do not modify corpus files. **Export review** downloads JSON with the choices, selected alternatives and source references. **Import** validates and merges an export for the current catalog. Follow-up audits use separate browser storage, preserving earlier decisions while starting the new review undecided. Browser storage failures leave choices in memory and show an export reminder. Outside text fields and the image stage, **← / →** move between entries; within the stage, arrow keys pan. **0** fits and **1** selects actual size.

```sh
bun run compare:build   # build dist/compare from the live corpus and saved suggestions
bun run compare:serve   # serve the built app at http://127.0.0.1:5193
bun run compare:deploy  # build and atomically publish to ~/serve/paintify-compare on Hive
```

The audited metadata is in `compare/suggestions.json`. Candidate originals default to `private/agent/downloads/corpus-quality-<auditDate>` using the date in the suggestions file; pass `--candidates <directory>` to `scripts/buildCompare.ts` to use another copy. Missing direct raster downloads can be recovered from their recorded URLs. Extracted video stills and the exact SVG must be restored from the saved candidate files, so retain that directory. The built app publishes original JXLs unchanged and uses lossless JXL renditions for other sources, including rendered vectors. Small navigation thumbnails are JXL too. Source format and byte count describe the audited original, not the download. Browsers do not fetch comparison images from third-party websites. Set `COMPARE_PORT` to change the local server port.

## Generation review SPA

The matrix chooses its axes from the items, styles and models left by the filters that have saved shots among each other. The item search counts too: narrowing it to one visible corpus entry has the same effect as checking only that entry in **Items**. Likewise, a checked model without shots of the visible items counts as unchecked.

| Visible selection | Rows | Columns |
| --- | --- | --- |
| Multiple items and styles | One row per corpus item and model | Styles |
| One style | Corpus items | Models |
| One item | Styles | Models |
| One item and one style | Shot 1, Shot 2, … | Models |
| One item and one model | Styles | Shot 1, Shot 2, … |
| One style and one model | Corpus items | Shot 1, Shot 2, … |

Rows and columns without a single saved shot are left out, so a checked model, item or style only appears where it has shots.

Where the takes unroll into shot rows or columns, clicking a thumbnail opens that exact shot, even if you last viewed a different take in the stack. Shorter stacks leave empty cells. Comparing models does not change the toolbar’s model selection.

Each numbered thumbnail opens the **shots** for its item, style and model. A dash means an empty cell. Click the large image or use **← / →** to cycle with wraparound. Hold **Space** (or hold **Original** on touchscreens) to compare with the input when available. **C** copies the shot’s file path on the build machine, such as `C:/Users/jaid/git/.as/jaidlab/paintify-samples/out/results/e/oil/muse/1/e_oil.jxl`. **Esc** returns to the matrix. Holding Space in the matrix compares its cover thumbnails with their inputs. The last opened shot of each stack and the visibility choices survive reloads.

Use the **Models**, **Items** and **Styles** checklists to choose what appears in the matrix. Models with saved shots are checked by default. Empty models stay in the list, unchecked, and add no column even when checked. Item and style defaults follow the checked models; explicit choices take precedence. **Items** shows a small input thumbnail beside each name, including entries without shots. All three lists are searchable; **Show matches** and **Hide matches** affect only the current search. Close the list with **Done** or **Esc**. Your choices survive a reload; an untouched model becomes visible when it gets its first shot.

Inside a stack, the **Model** picker jumps to the same entry and style on another checked model. The number beside each model is the stack size. It keeps your shot position when possible and otherwise selects the last available take; models with no matching shots are disabled.

**Lock style** is checked by default. Uncheck it to cycle through the enabled styles for the same corpus item, even if the quick style filter is set to a single column. At a stack boundary the viewer moves to the next or previous nonempty style in column order, wrapping within the row. Checking the box again locks the current style. The preference is saved in this browser.

The viewer toolbar includes a scrollable filmstrip. Click a thumbnail to jump directly to that shot. With **Lock style** checked it shows the current stack; unchecked, it groups the item’s shots by enabled style in navigation order. The highlighted thumbnail follows the displayed image, not a pending request.

Search by title or corpus ID, or filter to a single style. The top bar counts the shots in the filtered matrix. The grid, filmstrip and Items picker load small JXL thumbnails, not full-resolution shots. The viewer opens the saved full-resolution JXL, with the same self-hosted decoder fallback as the crop desk. The filename below the viewer identifies the source relative to `out/`.

```sh
bun run build          # rebuild dist/review from out/results/; no generation calls
bun run build --include-archives  # also include results_old/ and other runs under out/
bun run build --results-dir out/experimentation/restyles  # review another results root instead of out/results/
bun run review:serve   # serve dist/review locally (REVIEW_PORT defaults to 5194)
bun run review:deploy  # build, sync and atomically publish to ~/serve/paintify-samples on Hive
bun run build --results-dir out/experimentation/restyles && bun scripts/deployReview.ts  # publish another results root
```

By default the builder discovers shots only beneath `out/results/`. If that directory is missing or empty, the review shows no shots, even if archives exist. `--results-dir` replaces `out/results/` with another directory beneath `out/`, relative to the repository root or absolute, for example the `--output-dir` of an experimental generation. It cannot be combined with `--include-archives`. `--include-archives` expands discovery to all of `out/`, including superseded seeds, earlier fingerprint-named JXL/JSON pairs, historical `run_muse` and `run_muse_*` pairs (including nested custom prompts) and `<entry>.<model>.<style>[.<attributes>].jxl` in the legacy `generated`, `corpus`, `sunburst-corpus` and `muse-smoke-test` directories.

Shots appear in numeric order within each stack. Completed shots for retired or alternate inputs remain visible if they are in the selected tree. Repeated takes stay separate even if their media bytes are identical; attributes share the base style’s column. Originals come from matching cached uploads or successful traces. When neither exists, a current corpus image is labeled as a fallback; an archived entry without a reference can still be reviewed. Only images, the catalog and static app assets are published – never traces or raw sidecars. Deploying publishes to [paintify-samples.hive.lan](https://paintify-samples.hive.lan/); the `muse:build` and `muse:deploy` aliases do the same.

## Crop desk

[paintify-crop.hive.lan](https://paintify-crop.hive.lan/) prepares named, resolution-independent crop presets. The catalog lists entries with `meta.ts` and a local `image.jxl`, a local `image.svg` or a source URL. Building the static crop desk publishes uncropped JXL references, so the deployed site does not need to contact the source server. A dropped `two_eyed_mike_wazowski.muse.painting.jxl` selects `corpus/two_eyed_mike_wazowski`. You can still open PNG, WebP, JXL or JPEG files and assign them to a corpus entry without changing the reference image. Presets belonging to removed or legacy entries remain stored and exportable, but do not appear in the entry selector.

The desk has three columns: controls, the crop editor and a large output preview. In narrow tiling cells, the editor and preview stack beside the controls. Choose an aspect ratio, drag the frame to move its center and drag its lower-right corner to resize it around that center. The controls also accept exact numbers, using the [corpus crop options](#corpus-inputs): `ratio` (width ÷ height), `radius` (short side as % of the image’s short edge) and the center `x`/`y` (% of the image). The radius slider reaches 200; the number field accepts up to 400. A crop that fills an axis can still move along it. When the crop extends past the image, the stage widens to show the whole frame. Stripes mark where edge pixels will repeat, and the output preview shows the padded result. The view holds still while you drag and refits when you let go.

A checkmark (✓) in both corpus dropdowns identifies an entry with a valid explicit crop in `meta.ts`. A diamond (◇) marks an uncropped original whose pixel dimensions have an exact aspect ratio of 1:1, 4:3, 3:4, 16:9 or 9:16. An unmarked entry still needs a crop. An explicit crop must produce a nonempty pixel rectangle within the 400% padding limit; edge padding is fine. Invalid crops and browser-local drafts do not count. When an original has a crop in `meta.ts`, the desk opens the full reference with **Corpus crop (meta.ts)** selected. Editing that framing creates a separate local draft; it never changes the repository crop or overwrites older browser presets. Copy the crop options back into `meta.ts` and rebuild to change the generation input. Other edits autosave to the current entry and preset in this browser. **Save as…** keeps another framing. **Copy JavaScript** copies the crop options as an object literal. The output omits `radius` at 100 and each of `x` and `y` at 50. It also omits `ratio` in **Source** mode or when the active preset’s ratio exactly matches the reference image. A fully default crop is `{}`. Otherwise, an explicit square ratio is `ratio: 1` and other ratios use division expressions. **Export library** downloads `paintify-crops.js` as an ES module:

```js
// paintify-crops v2: ratio = width / height, radius = % of the short edge, x/y = center %
export default {
  "corpus/two_eyed_mike_wazowski": {
    landscape: {ratio: 4 / 3, radius: 80, y: 35},
  },
}
```

**Import library** only reads modules starting with that header line, and never executes the file. Older exports, including JSON backups and modules with the former `// paintify-crops: ratio = width / height` header, used `size` and x/y along the remaining travel. They can’t be converted without their reference images, so the importer refuses them instead of misreading their positions. Browser presets saved under those rules stay untouched in storage but no longer load. Frame those crops again.

Dropped images stay in the tab. JPEG XL falls back to a self-hosted WASM decoder in a worker when native decoding is unavailable. Browser presets do not overwrite the source images, repository metadata or generation settings.

```sh
bun run crop:build   # build the static site in dist/crop and refresh its sample catalog
bun run crop:deploy  # rebuild and publish to ~/serve/paintify-crop on Hive over SSH
```
