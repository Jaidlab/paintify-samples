export type Model = {
  title: string | {
    provider: string
    brand?: string
    family: string
    version?: string | number
    variant?: string
    modifier?: string
  }
  upstreamId: string
}

export const gpt: Model = {
  title: {
    provider: 'OpenAI',
    brand: 'GPT',
    family: 'Image',
    version: '2.5',
    variant: 'Sunburst',
  },
  upstreamId: 'gpt-image-2.5-sunburst',
}

export const imagine: Model = {
  title: {
    provider: 'xAI',
    brand: 'Grok',
    family: 'Imagine',
    version: '2.0',
  },
  upstreamId: 'grok-imagine-image-2.0',
}

export const mai: Model = {
  title: {
    provider: 'Microsoft',
    brand: 'MAI',
    family: 'Image',
    version: '2.6',
  },
  upstreamId: 'microsoft/mai-image-2.6',
}

export const gemini: Model = {
  title: {
    provider: 'Google',
    brand: 'Gemini',
    family: 'Nano Banana',
    version: '3.1',
    variant: 'Flash Image',
  },
  upstreamId: 'gemini-3.1-flash-image',
}

export const qwen: Model = {
  title: {
    provider: 'Alibaba',
    brand: 'Qwen',
    family: 'Image',
    version: 3,
    variant: 'Pro',
  },
  upstreamId: 'qwen/qwen-image-3-pro',
}

export const muse: Model = {
  title: {
    provider: 'Meta',
    brand: 'Muse',
    family: 'Image',
    version: '1.0',
  },
  upstreamId: 'muse-image-1.0',
}
