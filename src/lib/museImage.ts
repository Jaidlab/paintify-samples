export const musePixelBudgetLabel = '2.56 MP'

type Shape = {
  ratio: string
  sourceSize?: {width: number; height: number}
}

// Muse uses size only as an aspect ratio, not as a resolution setting.
export const museImageFields = ({ratio, sourceSize}: Shape) => ({
  size: sourceSize
    ? `${sourceSize.width}x${sourceSize.height}`
    : ratio.split(':').map(part => Math.round(Number(part) * 1000)).join('x'),
  reasoning_strength: 'high',
  output_format: 'png',
  // Omit tool_enablement: image search, web search and shell are all enabled by default.
})
