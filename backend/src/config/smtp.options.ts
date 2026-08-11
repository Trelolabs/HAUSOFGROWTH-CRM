export type SmtpOptionsInput = {
  host: string
  port: number
  user?: string
  pass?: string
  from?: string
}

export function createSmtpTransportOptions(input: SmtpOptionsInput) {
  return {
    host: input.host,
    port: input.port,
    secure: input.port === 465,
    ...(input.user && input.pass
      ? {
          auth: {
            user: input.user,
            pass: input.pass,
          },
        }
      : {}),
    from: input.from ?? input.user,
  }
}
