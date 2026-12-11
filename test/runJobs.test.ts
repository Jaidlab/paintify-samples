import {expect, test} from 'bun:test'

import {parseOptions} from '../src/lib/generation/options.ts'
import {runJobs} from '../src/lib/generation/runJobs.ts'

test.each([[false, 2], [true, 1], [true, 2]] as const)('parallel models = %s with concurrency %i', async (parallel, limit) => {
  const options = parseOptions([...(limit === 1 ? [] : ['--concurrency', String(limit)]), ...(parallel ? ['--parallel-models'] : [])])
  const models = ['gpt', 'muse'] as const
  const requests = ['oil', 'painting'].flatMap(style => models.map(modelId => ({modelId, style})))
  const jobs = requests.flatMap(request => [1, 2, 3].map(shot => ({...request, shot})))
  const blocked = Promise.withResolvers<void>()
  const active = {gpt: 0, muse: 0}
  const peaks = {gpt: 0, muse: 0}
  let peakTotal = 0
  const completed: string[] = []
  const batch = runJobs(jobs, options, async ({modelId, style, shot}) => {
    peaks[modelId] = Math.max(peaks[modelId], ++active[modelId])
    peakTotal = Math.max(peakTotal, active.gpt + active.muse)
    if (modelId === 'gpt') await blocked.promise
    else await Promise.resolve()
    active[modelId]--
    completed.push(`${modelId}/${style}/${shot}`)
  })
  try {
    // Let all unblocked work drain while GPT's first jobs still hold their slots.
    await Bun.sleep(0)
    expect(active.gpt).toBe(limit)
    expect(completed.length).toBe(parallel ? 6 : 0)
  } finally {
    blocked.resolve()
    await batch
  }
  expect(peaks).toEqual({gpt: limit, muse: limit})
  expect(peakTotal).toBe(parallel ? 2 * limit : limit)
  expect(completed.sort()).toEqual(requests.flatMap(({modelId, style}) => [1, 2, 3].map(shot => `${modelId}/${style}/${shot}`)).sort())
})
