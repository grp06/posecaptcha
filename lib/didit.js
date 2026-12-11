import { randomBytes } from 'node:crypto'

const base = 'https://verification.didit.me/v3/session/'
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i
export function diditReady(env = process.env) {
  return Boolean(env.DIDIT_API_KEY?.trim() && uuid.test(env.DIDIT_WORKFLOW_ID))
}
async function call(path, body) {
  if (!diditReady()) throw Error('Missing liveness credentials')
  const res = await fetch(base + path, {
    method: body ? 'POST' : 'GET',
    headers: { 'x-api-key': process.env.DIDIT_API_KEY, 'content-type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(10000),
  })
  if (!res.ok) throw Error('Liveness unavailable')
  return res.json()
}
export async function newSession() {
  const vendor = randomBytes(24).toString('hex')
  const workflow = process.env.DIDIT_WORKFLOW_ID
  const data = await call('', { workflow_id: workflow, vendor_data: vendor })
  const link = new URL(data.url)
  if (
    !uuid.test(data.session_id) ||
    data.vendor_data !== vendor ||
    link.origin !== 'https://verify.didit.me' ||
    link.username ||
    link.password
  )
    throw Error('Invalid liveness session')
  return { id: data.session_id, vendor, workflow, url: link.href }
}
export async function decision({ id, vendor, workflow }) {
  const d = await call(id + '/decision/')
  if (
    d.session_id !== id ||
    d.workflow_id !== workflow ||
    workflow !== process.env.DIDIT_WORKFLOW_ID ||
    d.vendor_data !== vendor ||
    d.environment !== 'live'
  )
    return 'deny'
  if (['Not Started', 'In Progress', 'In Review', 'Started', 'Not Finished'].includes(d.status))
    return 'pending'
  return d.status === 'Approved' &&
    Array.isArray(d.liveness_checks) &&
    d.liveness_checks.length > 0 &&
    d.liveness_checks.every((c) => c.status === 'Approved')
    ? 'approved'
    : 'deny'
}
