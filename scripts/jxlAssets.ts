import path from 'node:path'
import sharp from 'sharp'

import {encodeLosslessPng as losslessAsset, resolveJxlEncoder} from '../src/encodeJxl.ts'
export {losslessAsset}

export async function jxlThumbnail(image: sharp.Sharp, width: number, height: number) {
  const png = await image.autoOrient().resize({width, height, fit: 'inside', withoutEnlargement: true}).png({compressionLevel: 0}).toBuffer()
  return new Uint8Array(await Bun.$`${resolveJxlEncoder()} - - --quality 90 --effort 5 --num_threads=1 < ${png}`.quiet().arrayBuffer())
}

export async function publishMark(sourceDir: string, dest: string) {
  const png = await sharp(path.join(sourceDir, 'mark.svg')).resize(64, 64).png().toBuffer()
  await Bun.write(path.join(dest, 'mark.jxl'), await losslessAsset(png))
}
