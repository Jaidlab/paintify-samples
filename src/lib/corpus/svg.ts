/**
 * Corpus and comparison SVGs are static, self-contained assets. Preserve the
 * original bytes, but reject content that depends on a page or another resource.
 */
export function validateCorpusSvg(bytes: Buffer): void {
  const text = bytes.toString('utf8')
  if (/<(?:[\w.-]+:)?(?:script|foreignObject)\b|\bon[a-z]+\s*=|<!ENTITY|<!DOCTYPE|<\?xml-stylesheet|@import/i.test(text)) {
    throw new Error('SVG contains active or external content; supply a self-contained SVG')
  }
  for (const match of text.matchAll(/(?:href|src)\s*=\s*["']([^"']*)["']/gi)) {
    if (!match[1].trim().startsWith('#')) throw new Error('SVG references an external resource')
  }
  for (const match of text.matchAll(/url\(\s*["']?([^)"']+)/gi)) {
    if (!match[1].trim().startsWith('#')) throw new Error('SVG references an external resource')
  }

  // librsvg can infer dimensions from painted bounds for an unsized document.
  // That silently changes framing, so require a declared, positive viewport.
  const root = text.replace(/<!--[\s\S]*?-->/g, '').match(/<svg\b([^>]*)>/)?.[1]
  if (root === undefined) throw new Error('SVG has no measurable viewport')
  const attribute = (name: string) => {
    const pattern = new RegExp('(?:^|\\s)' + name + '\\s*=\\s*(["\'])(.*?)\\1', 's')
    return root.match(pattern)?.[2]
  }
  const viewBox = attribute('viewBox')
  const box = viewBox?.trim().split(/[\s,]+/).map(Number)
  const validBox = Boolean(box && box.length === 4 && box.every(Number.isFinite) && box[2] > 0 && box[3] > 0)
  if (viewBox !== undefined && !validBox) throw new Error('SVG has an invalid viewBox')
  const absoluteLength = (value: string | undefined) => Boolean(value
    && /^\s*\+?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?(?:px|in|cm|mm|pt|pc|q)?\s*$/i.test(value)
    && Number.parseFloat(value) > 0)
  if (!validBox && !(absoluteLength(attribute('width')) && absoluteLength(attribute('height')))) {
    throw new Error('SVG has no measurable viewport; provide positive width and height or a viewBox')
  }
}

/** Raster working size for model inputs and crop previews; the SVG remains the master. */
export const corpusSvgEdge = 4096
