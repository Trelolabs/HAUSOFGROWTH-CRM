import { z } from 'zod'
import dotenv from 'dotenv'

dotenv.config()

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.string().default('4000').transform(Number),
  DATABASE_URL: z.string().url('DATABASE_URL must be a valid PostgreSQL URL'),
  REDIS_URL: z.string().optional(),
  REDIS_HOST: z.string().default('localhost'),
  REDIS_PORT: z.string().default('6379').transform(Number),
  RESEND_API_KEY: z.string().min(1, 'RESEND_API_KEY is required'),
  RESEND_FROM_EMAIL: z.string().email('RESEND_FROM_EMAIL must be a valid email'),
  // Svix signing secret from the Resend webhook settings (whsec_…). Optional so
  // existing deployments keep working; when set, incoming webhooks that fail
  // signature verification are rejected.
  RESEND_WEBHOOK_SECRET: z.string().optional(),
  // SMTP settings are introduced alongside Resend during the migration.
  // They become required once the email worker switches transports.
  SMTP_HOST: z.string().default('smtp.gmail.com'),
  SMTP_PORT: z.string().default('587').transform(Number),
  SMTP_USER: z.string().email('SMTP_USER must be a valid email').optional(),
  SMTP_PASS: z.string().min(1, 'SMTP_PASS cannot be empty').optional(),
  SMTP_FROM: z.string().email('SMTP_FROM must be a valid email').optional(),
  TWILIO_ACCOUNT_SID: z.string().min(1, 'TWILIO_ACCOUNT_SID is required'),
  TWILIO_AUTH_TOKEN: z.string().min(1, 'TWILIO_AUTH_TOKEN is required'),
  TWILIO_PHONE_NUMBER: z.string().min(1, 'TWILIO_PHONE_NUMBER is required'),
  ABSTRACT_API_KEY: z.string().min(1, 'ABSTRACT_API_KEY is required'),
  FRONTEND_URL: z
    .string()
    .default('http://localhost:3000')
    .transform((val) => val.split(',').map((u) => u.trim())),
})

const parsed = envSchema.safeParse(process.env)

if (!parsed.success) {
  console.error('❌ Invalid environment variables:')
  parsed.error.issues.forEach((issue) => {
    console.error(`  ${issue.path.join('.')}: ${issue.message}`)
  })
  process.exit(1)
}

export const env = parsed.data
export type Env = typeof env
