import { emailQueue } from './src/queues/email.queue'
async function main() {
  const campaignId = 'cms05svwb0000qw85u75zzynj'
  for (const state of ['waiting','active','delayed','failed','completed'] as const) {
    const jobs = await (emailQueue as any)[`get${state[0].toUpperCase()}${state.slice(1)}`]()
    const mine = jobs.filter((j: any) => j.data.campaignId === campaignId)
    console.log(state, 'total', jobs.length, 'mine', mine.length)
    for (const j of mine) {
      console.log('  job', j.id, 'attemptsMade', j.attemptsMade, 'recipients', j.data.recipients.length, 'failedReason', j.failedReason)
    }
  }
  process.exit(0)
}
main()
