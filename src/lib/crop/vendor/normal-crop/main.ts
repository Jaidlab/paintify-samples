type SlidableAxesReport = {
  x: boolean
  y: boolean
}

type Fields = {
  /**
   * Height of the input
   */
  height: number
  /**
   * Percentage position (0 is the lowest possible crop position, 100 is the highest)
   * - If no axis is slidable, this value is ignored.
   * - If a single axis is slidable, this value is the position of the slidable axis.
   * - If both axes are slidable, this value will affect both of them. You should use x and y to set the position of each axis individually.
   */
  position: number
  /**
   * Width ratio of the output
   * Example ratios:
   * square = 100
   * 2.39:1 = 239
   * 21:9 = 233.33
   * 1.85:1 = 185
   * 16:9 = 177.77
   * 3:2 = 150
   * 4:3 = 133.33
   */
  ratio: number
  /**
   * Percentage of the output size relative to the input size
   */
  size: number
  /**
   * Width of the input
   */
  width: number
  /**
   * - If x-axis is slidable, this value is the position of the x-axis, where 0 will make the crop area touch the left edge and 100 will make it touch the right edge.
   * - If x-axis is not slidable, this value is ignored.
   */
  x: number
  /**
   * - If y-axis is slidable, this value is the position of the y-axis, where 0 will make the crop area touch the top edge and 100 will make it touch the bottom edge.
   * - If y-axis is not slidable, this value is ignored.
   */
  y: number
}

type Options = Pick<Fields, 'height' | 'width'> & Partial<Pick<Fields, 'position' | 'ratio' | 'size' | 'x' | 'y'>>

type Result = {
  height: number
  width: number
  x: number
  y: number
}

interface NormalCropFunction {
  (options: Options): Result
  countSlidableAxes: (options: Options) => number
  getSlidableAxes: (options: Options) => SlidableAxesReport
}

type CropData = {
  canSlideOnX: boolean
  canSlideOnY: boolean
  cropHeight: number
  cropWidth: number
  inputRatio: number
  maxCropHeight: number
  maxCropWidth: number
  maxCropX: number
  maxCropY: number
  normalSize: number
  outputRatio: number
}
const calculateCropData = (options: Options): CropData => {
  const inputRatio = options.width / options.height
  const outputRatio = options.ratio ? options.ratio / 100 : inputRatio
  const size = options.size ?? 100
  let normalSize = size / 100
  if (normalSize <= 0) {
    return {
      inputRatio,
      outputRatio,
      normalSize,
      maxCropWidth: 0,
      maxCropHeight: 0,
      cropWidth: 0,
      cropHeight: 0,
      maxCropX: options.width,
      maxCropY: options.height,
      canSlideOnX: true,
      canSlideOnY: true,
    }
  }
  if (normalSize >= 1) {
    if (inputRatio === outputRatio) {
      return {
        inputRatio,
        outputRatio,
        normalSize: 1,
        maxCropWidth: options.width,
        maxCropHeight: options.height,
        cropWidth: options.width,
        cropHeight: options.height,
        maxCropX: 0,
        maxCropY: 0,
        canSlideOnX: false,
        canSlideOnY: false,
      }
    }
    normalSize = 1
  }
  let maxCropWidth = options.width
  let maxCropHeight = options.height
  if (outputRatio > inputRatio) { // Output is wider than input; height is limited
    maxCropHeight = options.width / outputRatio
  } else if (outputRatio < inputRatio) { // Output is taller than input; width is limited
    maxCropWidth = options.height * outputRatio
  }
  const cropWidth = Math.round(maxCropWidth * normalSize)
  const cropHeight = Math.round(maxCropHeight * normalSize)
  const maxCropX = options.width - cropWidth
  const maxCropY = options.height - cropHeight
  const canSlideOnX = maxCropX > 0
  const canSlideOnY = maxCropY > 0
  return {
    inputRatio,
    outputRatio,
    normalSize,
    maxCropWidth,
    maxCropHeight,
    cropWidth,
    cropHeight,
    maxCropX,
    maxCropY,
    canSlideOnX,
    canSlideOnY,
  }
}
export const normalCrop: NormalCropFunction = (options: Options): Result => {
  const cropData = calculateCropData(options)
  if (cropData.normalSize <= 0) {
    return {
      x: 0,
      y: 0,
      width: 0,
      height: 0,
    }
  }
  if (cropData.normalSize >= 1 && cropData.inputRatio === cropData.outputRatio) {
    return {
      x: 0,
      y: 0,
      width: options.width,
      height: options.height,
    }
  }
  const getSlideValue = (individualValue: number | undefined): number => {
    if (individualValue !== undefined) {
      return individualValue / 100
    } else if (options.position !== undefined) {
      return options.position / 100
    }
    return 0.5
  }
  const x = cropData.canSlideOnX ? Math.round(cropData.maxCropX * getSlideValue(options.x)) : 0
  const y = cropData.canSlideOnY ? Math.round(cropData.maxCropY * getSlideValue(options.y)) : 0
  return {
    height: cropData.cropHeight,
    width: cropData.cropWidth,
    x,
    y,
  }
}
normalCrop.getSlidableAxes = (options: Options): SlidableAxesReport => {
  const cropData = calculateCropData(options)
  return {
    x: cropData.canSlideOnX,
    y: cropData.canSlideOnY,
  }
}
normalCrop.countSlidableAxes = (options: Options): number => {
  const cropData = calculateCropData(options)
  return Number(cropData.canSlideOnX) + Number(cropData.canSlideOnY)
}
export default normalCrop
