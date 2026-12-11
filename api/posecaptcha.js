import { createPoseCaptcha } from '../lib/server.js'
import config from '../posecaptcha.config.json' with { type: 'json' }
const demo = createPoseCaptcha({ action: 'public-demo', config })
export default { fetch: demo.handle }
