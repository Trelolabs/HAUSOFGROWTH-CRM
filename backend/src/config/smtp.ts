import nodemailer from 'nodemailer'
import { env } from './env'
import { createSmtpTransportOptions } from './smtp.options'

const options = createSmtpTransportOptions({
  host: env.SMTP_HOST,
  port: env.SMTP_PORT,
  user: env.SMTP_USER,
  pass: env.SMTP_PASS,
  from: env.SMTP_FROM,
})

export const smtpTransport = nodemailer.createTransport(options)
export const smtpFrom = options.from
