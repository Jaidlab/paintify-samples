import type {Seed} from 'text-graph'

/** What every style takes. Subclasses that take more, like `ArtworkStyle`, extend it. */
export type PromptOptions = {
  /** Picks the variation of a sampled prompt. Without it, every call samples anew. */
  seed?: Seed
}

/** A way to restyle an image. Presets live in `src/styles/<id>/Style.ts`. */
export abstract class Style {
  /** The name of the preset’s folder, which also names its results, like `out/results/<corpus>/<style>/…`. */
  abstract readonly id: string

  /** The prompt for one take. */
  abstract makePrompt(options?: PromptOptions): string
}
