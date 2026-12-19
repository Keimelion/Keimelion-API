import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

vi.mock('../shared/utils/logger.js', () => ({
  logger: {
    info: vi.fn(),
    error: vi.fn(),
  },
}))

import { logger } from '../shared/utils/logger.js'
import { ONE_DAY_MS, ONE_HOUR_MS, ONE_MINUTE_MS, ONE_SECOND_MS } from '../shared/utils/time.js'
import { createCronJob } from './create-cron-job.js'
import type { CronJob } from './create-cron-job.js'

const JOB_NAME = 'Test job'
const DAILY_AT_THREE_UTC = '0 3 * * *'
const EVERY_MINUTE = '* * * * *'
const BOOT_TIME = new Date('2026-12-09T14:37:12.345Z')
const NEXT_THREE_UTC = new Date('2026-12-10T03:00:00.000Z')

describe('createCronJob', () => {
  const run = vi.fn<() => Promise<number>>()
  let job: CronJob | null = null

  function startJob(schedule: string): CronJob {
    job = createCronJob({ name: JOB_NAME, schedule, run })
    job.start()
    return job
  }

  function recordRunTimes(): Date[] {
    const runTimes: Date[] = []
    run.mockImplementation(() => {
      runTimes.push(new Date())
      return Promise.resolve(0)
    })
    return runTimes
  }

  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(BOOT_TIME)
    vi.clearAllMocks()
  })

  afterEach(() => {
    job?.stop()
    job = null
    vi.useRealTimers()
  })

  it('does not run at startup and logs its next run', () => {
    startJob(DAILY_AT_THREE_UTC)

    expect(run).not.toHaveBeenCalled()
    expect(logger.info).toHaveBeenCalledExactlyOnceWith(
      { schedule: DAILY_AT_THREE_UTC, nextRunAt: NEXT_THREE_UTC },
      `${JOB_NAME} scheduled`,
    )
  })

  it.each([
    ['in the afternoon', '2026-12-09T14:37:12.345Z'],
    ['a second before the slot', '2026-12-10T02:59:59.000Z'],
    ['just after midnight UTC', '2026-12-10T00:00:01.000Z'],
  ])('fires at the next 03:00 UTC whatever the boot time (boot %s)', async (_label, bootTime) => {
    vi.setSystemTime(new Date(bootTime))
    const runTimes = recordRunTimes()

    startJob(DAILY_AT_THREE_UTC)
    await vi.advanceTimersByTimeAsync(NEXT_THREE_UTC.getTime() - Date.now() - ONE_SECOND_MS)
    expect(run).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(ONE_SECOND_MS)
    expect(runTimes).toEqual([NEXT_THREE_UTC])
  })

  it('fires again at the same UTC time the following days', async () => {
    const runTimes = recordRunTimes()

    startJob(DAILY_AT_THREE_UTC)
    await vi.advanceTimersByTimeAsync(NEXT_THREE_UTC.getTime() - Date.now() + 2 * ONE_DAY_MS)

    expect(runTimes).toEqual([
      NEXT_THREE_UTC,
      new Date(NEXT_THREE_UTC.getTime() + ONE_DAY_MS),
      new Date(NEXT_THREE_UTC.getTime() + 2 * ONE_DAY_MS),
    ])
  })

  it('logs the processed count after each run', async () => {
    run.mockResolvedValueOnce(4)

    startJob(EVERY_MINUTE)
    await vi.advanceTimersByTimeAsync(ONE_MINUTE_MS)

    expect(logger.info).toHaveBeenCalledWith({ processedCount: 4 }, `${JOB_NAME} completed`)
  })

  it('logs the error without crashing and runs again on the next slot', async () => {
    const error = new Error('DB failure')
    run.mockRejectedValueOnce(error).mockResolvedValueOnce(2)

    startJob(EVERY_MINUTE)
    await vi.advanceTimersByTimeAsync(ONE_MINUTE_MS)

    expect(logger.error).toHaveBeenCalledExactlyOnceWith({ error }, `${JOB_NAME} failed`)

    await vi.advanceTimersByTimeAsync(ONE_MINUTE_MS)

    expect(run).toHaveBeenCalledTimes(2)
    expect(logger.info).toHaveBeenCalledWith({ processedCount: 2 }, `${JOB_NAME} completed`)
  })

  it('skips the slots reached while the previous run is still in progress', async () => {
    let resolveFirstRun!: (processedCount: number) => void
    const runTimes: Date[] = []
    run.mockImplementation(() => {
      runTimes.push(new Date())
      if (runTimes.length > 1) return Promise.resolve(0)
      return new Promise<number>((resolve) => {
        resolveFirstRun = resolve
      })
    })

    startJob(EVERY_MINUTE)
    await vi.advanceTimersByTimeAsync(3 * ONE_MINUTE_MS)

    expect(runTimes).toEqual([new Date('2026-12-09T14:38:00.000Z')])

    resolveFirstRun(1)
    await vi.advanceTimersByTimeAsync(ONE_MINUTE_MS)

    expect(runTimes).toEqual([
      new Date('2026-12-09T14:38:00.000Z'),
      new Date('2026-12-09T14:41:00.000Z'),
    ])
  })

  it('stop cancels the scheduled runs', async () => {
    startJob(EVERY_MINUTE).stop()
    await vi.advanceTimersByTimeAsync(ONE_HOUR_MS)

    expect(run).not.toHaveBeenCalled()
  })

  it('can be started again after a stop', async () => {
    run.mockResolvedValue(0)
    const restartedJob = startJob(EVERY_MINUTE)
    restartedJob.stop()

    restartedJob.start()
    await vi.advanceTimersByTimeAsync(ONE_MINUTE_MS)

    expect(run).toHaveBeenCalledOnce()
  })
})
