import path from 'node:path'

export function cachePaths(root: string) {
  const cache = path.join(root, 'temp/cache')
  return {
    corpus: path.join(cache, 'corpus'),
    reviewThumbnails: path.join(cache, 'review/thumbs-jxl-v1'),
  }
}

export type CachePaths = ReturnType<typeof cachePaths>
