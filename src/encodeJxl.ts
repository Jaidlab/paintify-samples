import sharp from 'sharp'

export const resolveJxlEncoder = () => {
  const encoder = Bun.which('cjxl')
  if (!encoder) throw new Error('cjxl is required to encode JXL outputs. Install it and add it to PATH.')
  return encoder
}

export default async (input: Uint8Array, mediaType: string, encoder = resolveJxlEncoder()) => {
  const nativeFormats = ['image/png', 'image/jpeg', 'image/gif', 'image/jxl']
  const bytes = nativeFormats.includes(mediaType)
    ? input
    : await sharp(input).keepMetadata().png().toBuffer()
  return Bun.$`${encoder} - - --allow_expert_options --effort 11 --brotli_effort 11 --iterations 100 --keep_invisible 0 --lossless_jpeg 0 --quality 90 < ${bytes}`.quiet().arrayBuffer()
}
