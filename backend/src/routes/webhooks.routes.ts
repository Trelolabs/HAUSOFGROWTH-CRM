import { Router } from 'express'
import {
  inboundLead,
  twilioWebhook,
} from '../controllers/webhooks.controller'

const router = Router()

router.post('/lead', inboundLead)
router.post('/twilio', twilioWebhook)

export default router
