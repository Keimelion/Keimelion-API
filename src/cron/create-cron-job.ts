import { Cron } from 'croner'
import { logger } from '../shared/utils/logger.js'

export interface CronJob {
  start: () => void
  stop: () => void
}

export interface CronJobOptions {
  name: string
  schedule: string
  run: () => Promise<number>
}

const SCHEDULE_TIMEZONE = 'UTC'

export function createCronJob({ name, schedule, run }: CronJobOptions): CronJob {
  let scheduledJob: Cron | null = null
  let isRunning = false

  // Own overlap guard rather than croner's `protect`: a blocked croner job re-checks every 30 s and
  // fires off its schedule once the previous run ends; here a busy slot is skipped.
  const tick = async (): Promise<void> => {
    if (isRunning) return

    isRunning = true
    try {
      const processedCount = await run()
      logger.info({ processedCount }, `${name} completed`)
    } catch (error) {
      logger.error({ error }, `${name} failed`)
    } finally {
      isRunning = false
    }
  }

  return {
    start: () => {
      scheduledJob = new Cron(schedule, { timezone: SCHEDULE_TIMEZONE }, tick)
      logger.info({ schedule, nextRunAt: scheduledJob.nextRun() }, `${name} scheduled`)
    },
    stop: () => {
      scheduledJob?.stop()
      scheduledJob = null
    },
  }
}
