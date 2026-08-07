/**
 * Re-enqueue recipients stranded by lost Bull jobs.
 *
 * Root cause: Redis here runs with no persistence (aof disabled, no reliable
 * RDB snapshot). CampaignRecipient rows are created in Postgres up front, but
 * the send jobs only exist in Redis — if Redis restarts/crashes mid-campaign,
 * any not-yet-completed jobs vanish while their recipients stay PENDING
 * forever with the campaign stuck in SENDING. This finds exactly that state
 * (PENDING recipients with zero matching job in the queue, in any state) and
 * re-enqueues them using the same batching sendCampaign uses.
 *
 * Usage (from backend/):
 *   ./node_modules/.bin/ts-node src/scripts/resume-stalled-campaigns.ts               # dry run
 *   ./node_modules/.bin/ts-node src/scripts/resume-stalled-campaigns.ts --apply
 *   ./node_modules/.bin/ts-node src/scripts/resume-stalled-campaigns.ts --apply --campaignId=xxx
 */
import { prisma } from '../config/db'
import { emailQueue } from '../queues/email.queue'
import { smsQueue } from '../queues/sms.queue'
import { CampaignStatus, CampaignType, RecipientStatus } from '../types/prisma'

const JOB_BATCH_SIZE = 100

function parseArgs() {
  const args = process.argv.slice(2)
  const apply = args.includes('--apply')
  const campaignId = args.find((a) => a.startsWith('--campaignId='))?.split('=')[1]
  return { apply, campaignId }
}

async function queuedRecipientIds(queue: typeof emailQueue | typeof smsQueue, campaignId: string) {
  const jobs = await Promise.all([queue.getWaiting(), queue.getActive(), queue.getDelayed()])
  const ids = new Set<string>()
  for (const list of jobs) {
    for (const job of list) {
      if (job.data.campaignId !== campaignId) continue
      for (const r of job.data.recipients as { recipientId: string }[]) ids.add(r.recipientId)
    }
  }
  return ids
}

async function main() {
  const { apply, campaignId } = parseArgs()
  console.log(`[resume] mode=${apply ? 'APPLY' : 'DRY-RUN'}${campaignId ? ` campaignId=${campaignId}` : ''}`)

  const campaigns = await prisma.campaign.findMany({
    where: { status: CampaignStatus.SENDING, ...(campaignId && { id: campaignId }) },
  })

  for (const campaign of campaigns) {
    const pending = await prisma.campaignRecipient.findMany({
      where: { campaignId: campaign.id, status: RecipientStatus.PENDING },
    })
    if (pending.length === 0) continue

    const queue = campaign.type === CampaignType.EMAIL ? emailQueue : smsQueue
    const queuedIds = await queuedRecipientIds(queue, campaign.id)
    const stranded = pending.filter((r) => !queuedIds.has(r.id))

    if (stranded.length === 0) {
      console.log(`[resume] ${campaign.name} (${campaign.id}): ${pending.length} pending, all already queued — skipping`)
      continue
    }

    console.log(`[resume] ${campaign.name} (${campaign.id}): ${stranded.length}/${pending.length} pending recipients have no queued job`)
    if (!apply) continue

    if (campaign.type === CampaignType.EMAIL) {
      const template = await prisma.emailTemplate.findUnique({ where: { id: campaign.templateId! } })
      if (!template) {
        console.error(`[resume]   skipping — templateId ${campaign.templateId} not found`)
        continue
      }
      const rawAttachments = template.attachments as { filename: string; content: string }[] | null
      const attachments = rawAttachments?.length ? rawAttachments.map((a) => ({ filename: a.filename, content: a.content })) : undefined

      for (let i = 0; i < stranded.length; i += JOB_BATCH_SIZE) {
        const batch = stranded.slice(i, i + JOB_BATCH_SIZE)
        await emailQueue.add({
          campaignId: campaign.id,
          recipients: batch.map((r) => ({
            recipientId: r.id,
            name: r.name,
            email: r.email!,
            subject: template.subject,
            bodyType: template.bodyType as 'HTML' | 'TEXT',
            htmlContent: template.htmlContent ?? undefined,
            textContent: template.textContent ?? undefined,
          })),
          attachments,
        })
      }
    } else {
      const template = await prisma.sMSTemplate.findUnique({ where: { id: campaign.templateId! } })
      if (!template) {
        console.error(`[resume]   skipping — templateId ${campaign.templateId} not found`)
        continue
      }
      for (let i = 0; i < stranded.length; i += JOB_BATCH_SIZE) {
        const batch = stranded.slice(i, i + JOB_BATCH_SIZE)
        await smsQueue.add({
          campaignId: campaign.id,
          recipients: batch.map((r) => ({ recipientId: r.id, name: r.name, phone: r.phone!, content: template.content })),
        })
      }
    }
    console.log(`[resume]   re-enqueued ${stranded.length} recipients in ${Math.ceil(stranded.length / JOB_BATCH_SIZE)} job(s)`)
  }

  process.exit(0)
}

main()
