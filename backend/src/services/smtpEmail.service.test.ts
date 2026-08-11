import { describe, expect, it, vi } from 'vitest'
import { buildSmtpMailOptions, sendSmtpEmail } from './smtpEmail.service'

const recipient = {
  name: 'Ada Lovelace',
  email: 'ada@example.com',
  subject: 'Hello {{name}}',
  bodyType: 'HTML' as const,
  htmlContent: '<p>Hi {{name}}</p>',
  textContent: 'Hi {{name}}',
}

describe('SMTP email sending', () => {
  it('builds an HTML message with recipient substitution', () => {
    expect(buildSmtpMailOptions(recipient, 'CRM <sender@gmail.com>')).toEqual({
      from: 'CRM <sender@gmail.com>',
      to: 'ada@example.com',
      subject: 'Hello {{name}}',
      html: '<p>Hi Ada Lovelace</p>',
    })
  })

  it('includes attachments without changing the message body', () => {
    expect(buildSmtpMailOptions(recipient, 'sender@gmail.com', [
      { filename: 'brief.pdf', content: Buffer.from('pdf-content').toString('base64') },
    ])).toMatchObject({
      html: '<p>Hi Ada Lovelace</p>',
      attachments: [{ filename: 'brief.pdf', content: Buffer.from('pdf-content') }],
    })
  })

  it('returns the SMTP message id from Nodemailer', async () => {
    const sendMail = vi.fn().mockResolvedValue({ messageId: '<smtp-123>' })

    const result = await sendSmtpEmail({ sendMail }, recipient, 'sender@gmail.com')

    expect(sendMail).toHaveBeenCalledOnce()
    expect(result.messageId).toBe('<smtp-123>')
  })
})
