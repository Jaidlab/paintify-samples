import type {Options} from './options.ts'

export async function runJobs<T extends {modelId: string}>(jobs: T[], {concurrency, parallelModels}: Pick<Options, 'concurrency' | 'parallelModels'>, run: (job: T) => Promise<void>) {
  const pools = parallelModels ? Map.groupBy(jobs, job => job.modelId).values() : [jobs]
  async function runPool(pool: T[]) {
    // Workers share one iterator, so each job runs exactly once.
    const queue = pool.values()
    async function worker() {
      for (const job of queue) await run(job)
    }
    await Promise.all(Array.from({length: Math.min(concurrency, pool.length)}, worker))
  }
  await Promise.all(Array.from(pools, runPool))
}
