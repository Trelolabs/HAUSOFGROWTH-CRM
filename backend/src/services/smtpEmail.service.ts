import type { SendMailOptions, SentMessageInfo, Transporter } from 'nodemailer'

export interface SmtpEmailRecipient {
  name: string
  email: string
  subject: string
  bodyType: 'HTML' | 'TEXT'
  htmlContent?: string
  textContent?: string
}

export interface SmtpEmailAttachment {
  filename: string
  content: string
}

export function buildSmtpMailOptions(
  recipient: SmtpEmailRecipient,
  from: string,
  attachments?: SmtpEmailAttachment[],
): SendMailOptions {
  const body = recipient.bodyType === 'HTML'
    ? { html: (recipient.htmlContent ?? '').replace(/\{\{name\}\}/gi, recipient.name) }
    : { text: (recipient.textContent ?? '').replace(/\{\{name\}\}/gi, recipient.name) }

  return {
    from,
    to: recipient.email,
    subject: recipient.subject,
    ...body,
    ...(attachments?.length
      ? {
          attachments: attachments.map((attachment) => ({
            filename: attachment.filename,
            content: Buffer.from(attachment.content, 'base64'),
          })),
        }
      : {}),
  }
}

export async function sendSmtpEmail(
  transporter: Pick<Transporter, 'sendMail'>,
  recipient: SmtpEmailRecipient,
  from: string,
  attachments?: SmtpEmailAttachment[],
): Promise<SentMessageInfo> {
  return transporter.sendMail(buildSmtpMailOptions(recipient, from, attachments))
}
