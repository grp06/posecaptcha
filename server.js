import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { nodeHandler } from './lib/node.js'
import demo from './api/posecaptcha.js'
if (process.getBuiltinModule('fs').existsSync('.env.local')) process.loadEnvFile('.env.local')
const port = Number(process.env.PORT || 4187)
const api = nodeHandler(demo.fetch)
const types = {
  js: 'text/javascript',
  html: 'text/html',
  css: 'text/css',
  svg: 'image/svg+xml',
  png: 'image/png',
}
createServer(async (req, res) => {
  if (!['localhost:' + port, '127.0.0.1:' + port].includes(req.headers.host))
    return res.writeHead(403).end()
  const path = new URL(req.url, 'http://localhost').pathname
  if (path === '/api/posecaptcha') return api(req, res)
  const file = path === '/' ? '/index.html' : path
  if (!/^\/(posecaptcha\/)?[a-z-]+\.(html|js|css|svg|png)$/.test(file)) return res.writeHead(404).end()
  try {
    const body = await readFile(new URL('./public' + file, import.meta.url))
    res.writeHead(200, { 'Content-Type': types[file.split('.').pop()], 'Cache-Control': 'no-store' })
    res.end(body)
  } catch {
    res.writeHead(404).end()
  }
}).listen(port, '127.0.0.1', () => console.log('http://127.0.0.1:' + port))
