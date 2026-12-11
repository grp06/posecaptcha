import { randomBytes, createHash } from 'node:crypto'
import { mkdtempSync, writeFileSync, chmodSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

// Off-project credential files are generated only when an operator asks for them.
export function provision(origin, action, endpoint, base = homedir()) {
  if (
    !URL.canParse(origin) ||
    new URL(origin).origin !== origin ||
    !origin.startsWith('https://') ||
    !URL.canParse(endpoint) ||
    !endpoint.startsWith('https://') ||
    new URL(endpoint).href !== endpoint ||
    new URL(endpoint).username ||
    new URL(endpoint).password ||
    new URL(endpoint).search ||
    new URL(endpoint).hash ||
    !/^[a-zA-Z0-9_/-]{1,200}$/.test(action || '')
  )
    throw Error('Use site <https-origin> <action> <https-gateway-url>')
  const secret = randomBytes(32).toString('base64url'),
    site = randomBytes(16).toString('hex')
  const secretHash = createHash('sha256').update(secret).digest('hex')
  const directory = mkdtempSync(join(base, '.posecaptcha-site-'))
  chmodSync(directory, 0o700)
  const config = {
    mode: 'adaptive',
    protect: true,
    invisibleCheck: 'turnstile',
    fallback: 'turnstile',
  }
  writeFileSync(
    join(directory, 'site.json'),
    JSON.stringify({ [site]: { secretHash, origin, action, config } }, null, 2) + '\n',
    { mode: 0o600, flag: 'wx' },
  )
  writeFileSync(
    join(directory, 'client.env'),
    [
      'POSECAPTCHA_GATEWAY=' + endpoint,
      'POSECAPTCHA_SITE_KEY=' + site,
      'POSECAPTCHA_SECRET=' + secret,
      'POSECAPTCHA_ORIGIN=' + origin,
      '',
    ].join('\n'),
    { mode: 0o600, flag: 'wx' },
  )
  return directory
}
