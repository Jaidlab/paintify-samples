import sharp from 'sharp'

export const resolveJxlEncoder = () => {
  const encoder = Bun.which('cjxl')
  if (!encoder) throw new Error('cjxl is required to encode JXL outputs. Install it and add it to PATH.')
  return encoder
}

/** Lossless rasters for prepared-image caches and static assets, including RGB under transparent pixels. */
export async function encodeLosslessPng(png: Uint8Array) {
  return new Uint8Array(await Bun.$`${resolveJxlEncoder()} - - --quality 100 --keep_invisible 1 --effort 5 --num_threads=2 < ${png}`.quiet().arrayBuffer())
}

export default async (input: Uint8Array, mediaType: string, encoder = resolveJxlEncoder(), lossless = false) => {
  if (lossless) {
    const bytes = ['image/png', 'image/jpeg'].includes(mediaType) ? input : await sharp(input).keepMetadata().png().toBuffer()
    const args = mediaType === 'image/jpeg' ? ['--lossless_jpeg', '1'] : ['--quality', '100', '--keep_invisible', '1']
    return Bun.$`${encoder} - - --effort 7 ${args} < ${bytes}`.quiet().arrayBuffer()
  }
  const nativeFormats = ['image/png', 'image/jpeg', 'image/gif', 'image/jxl']
  const bytes = nativeFormats.includes(mediaType)
    ? input
    : await sharp(input).keepMetadata().png().toBuffer()
  return Bun.$`${encoder} - - --allow_expert_options --effort 11 --brotli_effort 11 --iterations 100 --keep_invisible 0 --lossless_jpeg 0 --quality 90 < ${bytes}`.quiet().arrayBuffer()
}
