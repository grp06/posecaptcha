// Local development only. Production needs atomic consumption across instances.
export function memoryStore() {
  const entries = new Map()
  function get(k) {
    const e = entries.get(k)
    if (e && e.until > Date.now()) return e
    entries.delete(k)
  }
  function put(k, value, seconds) {
    entries.set(k, { value, until: Date.now() + seconds * 1000 })
    if (entries.size > 5000) for (const key of entries.keys()) get(key)
  }
  return {
    put,
    take(k) {
      const e = get(k)
      entries.delete(k)
      return e?.value
    },
    count(k, seconds) {
      const e = get(k)
      if (e) return ++e.value
      put(k, 1, seconds)
      return 1
    },
  }
}

export function redisStore(url, token) {
  if (!url?.startsWith('https://') || !token) throw new Error('Missing Redis REST configuration')
  async function command(...args) {
    const res = await fetch(url, {
      method: 'POST',
      headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
      body: JSON.stringify(args),
      redirect: 'error',
      signal: AbortSignal.timeout(4000),
      cache: 'no-store',
    })
    if (!res.ok) throw new Error('Store unavailable')
    const data = await res.json()
    if (data.error || !Object.hasOwn(data, 'result')) throw new Error('Store command failed')
    return data.result
  }
  return {
    async put(k, v, t) {
      if ((await command('SET', k, JSON.stringify(v), 'EX', t)) !== 'OK') throw new Error('Write failed')
    },
    async take(k) {
      const value = await command('GETDEL', k)
      return value ? JSON.parse(value) : null
    },
    async count(k, t) {
      const n = await command(
        'EVAL',
        "local n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('EXPIRE',KEYS[1],ARGV[1]) end; return n",
        1,
        k,
        t,
      )
      if (!Number.isSafeInteger(n)) throw new Error('Counter unavailable')
      return n
    },
  }
}
