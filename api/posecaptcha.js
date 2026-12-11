import { createPoseCaptcha } from '../lib/server.js'
// The public game is independent of the installable widget and local Studio.
const config = { mode: 'absurd', rounds: 5, dailyFrames: 1500 }
const demo = createPoseCaptcha({ localOnly: true, action: 'public-demo', config })
export default { fetch: demo.handle }
