import Bull from 'bull'
import { env } from '../config/env'

export const emailQueue = new Bull('email-campaign', {
  redis: env.REDIS_URL
    ? env.REDIS_URL
    : { host: env.REDIS_HOST, port: env.REDIS_PORT, maxRetriesPerRequest: null, enableReadyCheck: false },
  // Resend's default account rate limit is 2 requests/sec (docs:
  // resend.com/docs/knowledge-base/account-quotas-and-limits#rate-limits).
  // Exceeding it returns 429s that email.worker.ts must retry, not fail —
  // but staying under the limit here avoids most of those retries.
  limiter: { max: 2, duration: 1000 },
  defaultJobOptions: {
    attempts: 3,
    backoff: { type: 'exponential', delay: 2000 },
    removeOnComplete: 100,
    removeOnFail: 500,
  },
})
