import { prisma } from './src/config/db'
async function main() {
  const id = 'cms05svwb0000qw85u75zzynj'
  const grouped = await prisma.campaignRecipient.groupBy({ by: ['status'], where: { campaignId: id }, _count: true })
  console.log('recipient truth', grouped)
  const c = await prisma.campaign.findUnique({ where: { id } })
  console.log('campaign counters', { sentCount: c?.sentCount, failedCount: c?.failedCount, bouncedCount: c?.bouncedCount, status: c?.status, totalCount: c?.totalCount })
  process.exit(0)
}
main()
