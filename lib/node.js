import { Readable } from 'node:stream'
export function nodeHandler(handle) {
  return async (req, res) => {
    try {
      const host = req.headers.host
      const url = (req.socket.encrypted ? 'https://' : 'http://') + host + req.url
      const request = new Request(url, {
        method: req.method,
        headers: req.headers,
        ...(['GET', 'HEAD'].includes(req.method) ? {} : { body: Readable.toWeb(req), duplex: 'half' }),
      })
      const response = await handle(request)
      res.writeHead(response.status, Object.fromEntries(response.headers))
      res.end(Buffer.from(await response.arrayBuffer()))
    } catch {
      res.writeHead(500).end()
    }
  }
}
