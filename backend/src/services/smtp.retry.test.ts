import { describe, expect, it } from 'vitest'
import { isTemporarySmtpError } from './smtp.retry'

describe('isTemporarySmtpError', () => {
  it('recognizes temporary SMTP response codes', () => {
    expect(isTemporarySmtpError({ code: '421' })).toBe(true)
    expect(isTemporarySmtpError({ code: '451' })).toBe(true)
  })

  it('recognizes network timeouts', () => {
    expect(isTemporarySmtpError(new Error('connect timeout'))).toBe(true)
  })

  it('does not retry permanent recipient failures', () => {
    expect(isTemporarySmtpError({ code: '550', message: 'mailbox unavailable' })).toBe(false)
  })
})
