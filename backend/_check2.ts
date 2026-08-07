import { emailQueue } from './src/queues/email.queue'
async function main() {
  const campaignId = 'cmrzi3x6x0000fiucnt7tfkcw'
  const counts = await emailQueue.getJobCounts()
  console.log('queue-wide counts', counts)
  for (const state of ['waiting','active','delayed','failed','completed'] as const) {
    const jobs = await (emailQueue as any)[`get${state[0].toUpperCase()}${state.slice(1)}`]()
    const mine = jobs.filter((j: any) => j.data.campaignId === campaignId)
    console.log(state, 'total', jobs.length, 'mine', mine.length)
    if (state === 'failed' || state === 'active') {
      for (const j of mine.slice(0, 5)) {
        console.log('  job', j.id, 'attemptsMade', j.attemptsMade, 'failedReason', j.failedReason, 'recipients', j.data.recipients.length, 'timestamp', new Date(j.timestamp))
      }
    }
  }
  process.exit(0)
}
main()
