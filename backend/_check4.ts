import { prisma } from './src/config/db'
async function main() {
  const c = await prisma.campaign.findFirst({ orderBy: { createdAt: 'desc' } })
  console.log('latest campaign', c)
  if (c) {
    const grouped = await prisma.campaignRecipient.groupBy({ by: ['status'], where: { campaignId: c.id }, _count: true })
    console.log('breakdown', grouped)
  }
  process.exit(0)
}
main()
