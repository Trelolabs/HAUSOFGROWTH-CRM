export function isTemporarySmtpError(err: unknown): boolean {
  const name = (err as { name?: string })?.name
  const code = (err as { code?: string })?.code
  if (name === 'rate_limit_exceeded' || ['421', '450', '451', '454', 'ETIMEDOUT', 'ECONNRESET'].includes(code ?? '')) {
    return true
  }

  const message = err instanceof Error ? err.message : String(err ?? '')
  return /rate limit|temporar|try again|fetch failed|ECONNRESET|socket hang up|timeout/i.test(message)
}
