import { Request, Response } from 'express'
import { z } from 'zod'
import { prisma } from '../config/db'
import { asyncHandler } from '../utils/asyncHandler'
import { RecipientStatus } from '../types/prisma'

const inboundLeadSchema = z.object({
  fullName: z.string().min(1),
  email: z.string().email().optional().or(z.literal('')),
  whatsappNumber: z.string().optional(),
  businessName: z.string().optional(),
  website: z.string().optional(),
  interestedIn: z.array(z.string()).default([]),
  message: z.string().optional(),
})

export const inboundLead = asyncHandler(async (req: Request, res: Response) => {
  // Always return 200 immediately — never timeout the landing page
  res.status(200).json({ success: true })

  try {
    const body = inboundLeadSchema.parse(req.body)
    await prisma.lead.create({
      data: {
        ...body,
        source: 'LANDING_PAGE',
        status: 'NEW',
      },
    })
  } catch (err) {
    // Log but swallow — webhook must never throw back to caller
    console.error('[webhook/lead] Failed to save lead:', err)
  }
})

export const twilioWebhook = asyncHandler(async (req: Request, res: Response) => {
  res.status(200).json({ success: true })

  try {
    const { To, MessageStatus, ErrorMessage } = req.body as {
      To?: string
      MessageStatus?: string
      ErrorMessage?: string
    }

    if (!To || !MessageStatus) return

    const delivered = ['delivered', 'sent'].includes(MessageStatus)
    const failed = ['failed', 'undelivered'].includes(MessageStatus)

    if (!delivered && !failed) return

    await prisma.campaignRecipient.updateMany({
      where: { phone: To, status: RecipientStatus.PENDING },
      data: {
        status: delivered ? RecipientStatus.SENT : RecipientStatus.FAILED,
        ...(delivered && { sentAt: new Date() }),
        ...(ErrorMessage && { errorMessage: ErrorMessage }),
      },
    })
  } catch (err) {
    console.error('[webhook/twilio]', err)
  }
})
