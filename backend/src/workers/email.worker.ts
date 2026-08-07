import { emailQueue } from '../queues/email.queue'
import { resendClient } from '../config/resend'
import { prisma } from '../config/db'
import { env } from '../config/env'
import { CampaignStatus, RecipientStatus } from '../types/prisma'

interface EmailRecipient {
  recipientId: string
  name: string
  email: string
  subject: string
  bodyType: 'HTML' | 'TEXT'
  htmlContent?: string
  textContent?: string
}

interface EmailAttachment {
  filename: string
  content: string
}

interface EmailJobData {
  campaignId: string
  recipients: EmailRecipient[]
  attachments?: EmailAttachment[]
}

// Turn any thrown value into a short, human-readable reason for the UI.
// Internal ORM / connection-pool errors must never be shown to end users —
// they are infrastructure problems, not a reason the email itself failed.
function toRecipientError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err ?? 'Send failed')
  if (/prisma\.|invocation|connection pool|timed out|ECONN|socket/i.test(raw)) {
    return 'Temporary sending error'
  }
  return raw.length > 300 ? `${raw.slice(0, 300)}…` : raw
}

// Resend returns this error name (HTTP 429) when the account's requests/sec
// cap is exceeded. Under a large concurrent burst (e.g. attachment sends),
// the rejection sometimes arrives as a dropped connection or a non-JSON body
// (proxy/gateway text) instead of a clean 429 — those recipients were also
// never actually sent, so treat them the same: retry, don't mark FAILED.
function isRateLimited(err: unknown): boolean {
  const name = (err as { name?: string })?.name
  if (name === 'rate_limit_exceeded' || name === 'SyntaxError') return true
  const message = err instanceof Error ? err.message : String(err ?? '')
  return /rate limit|is not valid json|fetch failed|ECONNRESET|socket hang up/i.test(message)
}

// Runs `fn` over `items` with at most `limit` in flight at once. Large
// attachments make an unthrottled Promise.all fan-out (all recipients at
// once) blow way past Resend's requests/sec cap and saturate the network —
// this keeps the attachments send path within the same rate the queue
// limiter already enforces between jobs.
async function runLimited<T>(items: T[], limit: number, fn: (item: T, index: number) => Promise<void>) {
  let next = 0
  async function worker() {
    while (next < items.length) {
      const i = next++
      await fn(items[i], i)
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker))
}

// Campaign.sentCount/failedCount are denormalized counters that can drift
// from the real per-recipient rows (lost increments, historical bugs, etc —
// see CLAUDE.md: recipient rows are the source of truth for reconciliation).
// Deciding "is this campaign done" from the drifted counters can leave a
// campaign stuck in SENDING forever even after every recipient is actually
// processed. Always recompute from CampaignRecipient rows instead, and
// self-heal the counters to match while we're at it.
async function checkCampaignCompletion(campaignId: string, totalCount: number): Promise<void> {
  const grouped = await prisma.campaignRecipient.groupBy({
    by: ['status'],
    where: { campaignId },
    _count: true,
  })
  const countOf = (s: RecipientStatus) => grouped.find((g) => g.status === s)?._count ?? 0
  const sentCount = countOf(RecipientStatus.SENT)
  const failedCount = countOf(RecipientStatus.FAILED)
  const bouncedCount = countOf(RecipientStatus.BOUNCED)
  const pendingCount = countOf(RecipientStatus.PENDING)

  if (sentCount + failedCount + bouncedCount < totalCount && pendingCount > 0) return

  await prisma.campaign.update({
    where: { id: campaignId },
    data: { sentCount, failedCount, bouncedCount, status: CampaignStatus.COMPLETED, completedAt: new Date() },
  })
}

interface SentRecipient {
  recipientId: string
  // Resend's email_id, stored so webhooks can be matched to this exact row.
  providerMessageId: string | null
}

// Persist per-recipient outcomes using grouped updateMany calls instead of one
// query per recipient. A batch of 100 becomes a handful of statements, so it
// never exhausts the pooled DB connection (connection_limit=3) — which is what
// previously timed out and falsely flipped SENT emails to FAILED.
async function persistOutcomes(
  sent: SentRecipient[],
  failed: { id: string; reason: string }[],
  sentAt: Date
): Promise<void> {
  if (sent.length) {
    await prisma.campaignRecipient.updateMany({
      where: { id: { in: sent.map((s) => s.recipientId) } },
      data: { status: RecipientStatus.SENT, sentAt },
    })

    // Backfill the per-row Resend id in a SINGLE statement via unnest() so we
    // stay pool-safe (updateMany can't set a different value per row).
    const withId = sent.filter((s) => s.providerMessageId)
    if (withId.length) {
      const ids = withId.map((s) => s.recipientId)
      const mids = withId.map((s) => s.providerMessageId!)
      await prisma.$executeRaw`
        UPDATE "CampaignRecipient" AS c
        SET "providerMessageId" = d.mid
        FROM (
          SELECT unnest(${ids}::text[]) AS id, unnest(${mids}::text[]) AS mid
        ) AS d
        WHERE c.id = d.id
      `
    }
  }

  // Group failures by reason → one updateMany per distinct reason.
  const byReason = new Map<string, string[]>()
  for (const f of failed) {
    const ids = byReason.get(f.reason) ?? []
    ids.push(f.id)
    byReason.set(f.reason, ids)
  }
  for (const [reason, ids] of byReason) {
    await prisma.campaignRecipient.updateMany({
      where: { id: { in: ids } },
      data: { status: RecipientStatus.FAILED, errorMessage: reason },
    })
  }
}

emailQueue.process(2, async (job) => {
  const { campaignId, recipients, attachments } = job.data as EmailJobData

  const batchPayload = recipients.map((r) => ({
    from: `Haus of Growth <${env.RESEND_FROM_EMAIL}>`,
    to: [r.email],
    subject: r.subject,
    ...(r.bodyType === 'HTML'
      ? { html: r.htmlContent!.replace(/\{\{name\}\}/gi, r.name) }
      : { text: r.textContent!.replace(/\{\{name\}\}/gi, r.name) }),
    ...(attachments?.length ? { attachments } : {}),
  }))

  const now = new Date()
  let batchError: string | null = null

  // Resolve the outcome of every recipient PURELY from the provider response
  // first, then persist once. Persistence errors must never be able to
  // reclassify an email that Resend already accepted as "failed".
  const sent: SentRecipient[] = []
  const failed: { id: string; reason: string }[] = []

  // ponytail: Resend's batch API silently drops attachments, so attachment
  // campaigns fall back to per-recipient sends instead of one batch call.
  // Recipients Resend rate-limited (never actually sent) — requeued below
  // instead of marked FAILED, so a throttling burst doesn't kill real sends.
  const rateLimited: EmailRecipient[] = []

  if (attachments?.length) {
    await runLimited(recipients, 2, async (r, i) => {
      try {
        const result = await resendClient.emails.send(batchPayload[i])
        if (result.error) {
          const e = new Error(result.error.message)
          e.name = result.error.name
          throw e
        }
        sent.push({ recipientId: r.recipientId, providerMessageId: result.data?.id ?? null })
      } catch (err) {
        if (isRateLimited(err)) {
          rateLimited.push(r)
          return
        }
        failed.push({ id: r.recipientId, reason: toRecipientError(err) })
      }
    })
  } else {
    try {
      // batchResult.data is CreateBatchSuccessResponse | null
      // CreateBatchSuccessResponse.data is the actual array of { id: string }
      const batchResult = await resendClient.batch.send(batchPayload)
      if (batchResult.error) {
        const e = new Error(batchResult.error.message)
        e.name = batchResult.error.name
        throw e
      }

      const confirmedIds = batchResult.data?.data ?? []
      recipients.forEach((r, i) => {
        const messageId = confirmedIds[i]?.id
        if (messageId) sent.push({ recipientId: r.recipientId, providerMessageId: messageId })
        else failed.push({ id: r.recipientId, reason: 'Not confirmed by Resend' })
      })
    } catch (err) {
      if (isRateLimited(err)) {
        // Nothing in this batch was sent — rethrow so Bull's own
        // attempts/backoff retries the whole job untouched, instead of
        // permanently failing recipients Resend never actually rejected.
        throw err
      }
      // The whole batch was rejected by Resend — a genuine send failure.
      batchError = toRecipientError(err)
      for (const r of recipients) failed.push({ id: r.recipientId, reason: batchError })
    }
  }

  // Rate-limited recipients from the attachments path: requeue with a short
  // delay rather than failing them or blocking the already-sent recipients.
  if (rateLimited.length) {
    await emailQueue.add({ campaignId, recipients: rateLimited, attachments }, { delay: 2000 })
  }

  const sentCount = sent.length
  const failedCount = failed.length

  // Persist outcomes with pool-safe grouped writes. If this throws (e.g. a
  // transient pool timeout), we log and rethrow so Bull retries the job —
  // recipients keep their prior status instead of being falsely failed.
  await persistOutcomes(sent, failed, now)

  // Atomically increment campaign counters
  await prisma.campaign.update({
    where: { id: campaignId },
    data: {
      sentCount: { increment: sentCount },
      failedCount: { increment: failedCount },
    },
  })

  // Mark campaign complete if all recipients are processed
  const campaign = await prisma.campaign.findUnique({
    where: { id: campaignId },
    select: { totalCount: true },
  })
  if (campaign) await checkCampaignCompletion(campaignId, campaign.totalCount)

  return { sentCount, failedCount, batchError }
})

emailQueue.on('failed', async (job, err) => {
  console.error(`[emailQueue] Job ${job.id} failed after all retries:`, err.message)

  // All Bull attempts (including rate-limit retries) are exhausted — these
  // recipients would otherwise stay PENDING forever. Mark them FAILED so the
  // campaign can complete and the reason is visible in the UI.
  const attemptsMax = job.opts.attempts ?? 1
  if (job.attemptsMade >= attemptsMax) {
    const { campaignId, recipients } = job.data as EmailJobData
    const reason = isRateLimited(err) ? 'Rate limited by Resend — retries exhausted' : toRecipientError(err)
    await prisma.campaignRecipient.updateMany({
      where: { id: { in: recipients.map((r) => r.recipientId) }, status: RecipientStatus.PENDING },
      data: { status: RecipientStatus.FAILED, errorMessage: reason },
    })
    const campaign = await prisma.campaign.findUnique({
      where: { id: campaignId },
      select: { totalCount: true },
    })
    if (campaign) await checkCampaignCompletion(campaignId, campaign.totalCount)
  }
})
