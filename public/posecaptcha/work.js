// Run in a disposable worker so leaving the widget cancels the computation.
self.onmessage = async ({ data: { challenge, bits } }) => {
  const encode = new TextEncoder()
  const deadline = performance.now() + 30000
  for (let n = 0; performance.now() < deadline; n += 128) {
    const batch = await Promise.all(
      Array.from({ length: 128 }, (_, i) =>
        crypto.subtle.digest('SHA-256', encode.encode(challenge + ':' + (n + i))),
      ),
    )
    const i = batch.findIndex((buf) => new DataView(buf).getUint32(0) < 2 ** (32 - bits))
    if (i >= 0) {
      postMessage(String(n + i))
      return
    }
  }
  postMessage(null)
}
