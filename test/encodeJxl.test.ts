import {expect, test} from 'bun:test'
import sharp from 'sharp'
import encodeJxl from '#src/encodeJxl.ts'

const encoderAvailable = Boolean(Bun.which('cjxl') && Bun.which('djxl'))

for (const format of ['png', 'jpeg', 'webp'] as const) {
  test.skipIf(!encoderAvailable)(`encodes ${format} as decodable JXL`, async () => {
    const input = await sharp({create: {width: 16, height: 16, channels: 4, background: {r: 120, g: 80, b: 40, alpha: 0.5}}})[format]().toBuffer()
    const encoded = await encodeJxl(input, `image/${format}`)
    expect(encoded.byteLength).toBeGreaterThan(0)
    const decoded = await Bun.$`djxl - - --output_format PNG < ${encoded}`.quiet().arrayBuffer()
    const metadata = await sharp(decoded).metadata()
    expect(metadata.width).toBe(16)
    expect(metadata.height).toBe(16)
    expect(metadata.hasAlpha).toBe(format !== 'jpeg')
  }, 120_000)
}

test.skipIf(!encoderAvailable)('rejects invalid input instead of returning a partial output', async () => {
  await expect(encodeJxl(new Uint8Array([1, 2, 3]), 'image/png')).rejects.toThrow()
})

test.skipIf(!encoderAvailable)('lossless storage reconstructs JPEG bytes and preserves RGBA pixels', async () => {
  const rgba = Buffer.from([255, 0, 0, 0, 10, 128, 200, 190])
  const image = sharp(rgba, {raw: {width: 2, height: 1, channels: 4}})
  const jpeg = await image.clone().jpeg().toBuffer()
  const jpegXl = await encodeJxl(jpeg, 'image/jpeg', undefined, true)
  const decodedJpeg = await Bun.$`djxl - - --output_format jpg < ${jpegXl}`.quiet().arrayBuffer()
  expect(new Uint8Array(decodedJpeg)).toEqual(new Uint8Array(jpeg))
  const pngXl = await encodeJxl(await image.png().toBuffer(), 'image/png', undefined, true)
  const decodedPng = await Bun.$`djxl - - --output_format png < ${pngXl}`.quiet().arrayBuffer()
  expect(await sharp(decodedPng).raw().toBuffer()).toEqual(rgba)
})
