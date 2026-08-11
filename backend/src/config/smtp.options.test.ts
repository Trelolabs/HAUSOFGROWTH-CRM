import { describe, expect, it } from 'vitest'
import { createSmtpTransportOptions } from './smtp.options'

describe('createSmtpTransportOptions', () => {
  it('configures Gmail submission with STARTTLS on port 587', () => {
    expect(
      createSmtpTransportOptions({
        host: 'smtp.gmail.com',
        port: 587,
        user: 'sender@gmail.com',
        pass: 'app-password',
      }),
    ).toEqual({
      host: 'smtp.gmail.com',
      port: 587,
      secure: false,
      auth: { user: 'sender@gmail.com', pass: 'app-password' },
      from: 'sender@gmail.com',
    })
  })

  it('uses implicit TLS for port 465', () => {
    expect(
      createSmtpTransportOptions({
        host: 'smtp.example.com',
        port: 465,
        user: 'sender@example.com',
        pass: 'secret',
        from: 'noreply@example.com',
      }).secure,
    ).toBe(true)
  })

  it('does not create partial authentication credentials', () => {
    expect(
      createSmtpTransportOptions({
        host: 'smtp.example.com',
        port: 587,
        user: 'sender@example.com',
      }),
    ).not.toHaveProperty('auth')
  })
})
