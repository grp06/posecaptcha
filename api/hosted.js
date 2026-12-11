import { createVerificationGateway } from '../lib/server.js'

// Operator-managed sites only. The public game does not provision credentials.
let gateway
export default {
  async fetch(req) {
    if (!process.env.POSECAPTCHA_SITES) return new Response(null, { status: 404 })
    try {
      gateway ??= createVerificationGateway(JSON.parse(process.env.POSECAPTCHA_SITES))
      return await gateway(req)
    } catch {
      return new Response(null, { status: 503 })
    }
  },
}
