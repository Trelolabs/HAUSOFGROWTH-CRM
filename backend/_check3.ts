import { emailQueue } from './src/queues/email.queue'
async function main() {
  const c = await emailQueue.getJobCounts()
  console.log(c)
  process.exit(0)
}
main()
