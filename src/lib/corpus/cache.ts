import {randomUUID} from 'node:crypto'
import {mkdir, readFile, rename, rm, writeFile} from 'node:fs/promises'
import path from 'node:path'

export async function readCache(file: string) {
  return readFile(file).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return undefined
    throw error
  })
}

/** Publish a complete cache file, even if another process prepares the same entry concurrently. */
export async function writeCache(file: string, bytes: Uint8Array) {
  await mkdir(path.dirname(file), {recursive: true})
  const temporary = file + '.' + randomUUID() + '.tmp'
  try {
    await writeFile(temporary, bytes, {flag: 'wx'})
    await rename(temporary, file)
  } finally {
    await rm(temporary, {force: true})
  }
}
