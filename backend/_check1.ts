import { prisma } from './src/config/db'
async function main() {
  const c = await prisma.campaign.findFirst({ where: { name: { contains: 'Outreach 1', mode: 'insensitive' } }, orderBy: { createdAt: 'desc' } })
  if (!c) { console.log('not found by name, listing recent campaigns'); const all = await prisma.campaign.findMany({ orderBy: { createdAt: 'desc' }, take: 10, select: { id: true, name: true, status: true, sentCount: true, failedCount: true, bouncedCount: true, totalCount: true, createdAt: true } }); console.log(all); process.exit(0) }
  console.log('campaign', c)
  const grouped = await prisma.campaignRecipient.groupBy({ by: ['status'], where: { campaignId: c.id }, _count: true })
  console.log('recipient status breakdown', grouped)
  process.exit(0)
}
main()
