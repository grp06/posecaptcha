export function metrics(trials, price) {
  const passed = trials.filter((t) => t.outcome === 'passed')
  const times = passed.map((t) => t.elapsedMs).sort((a, b) => a - b)
  const n = times.length
  const median = n ? (times[Math.floor(n / 2)] + times[Math.floor((n - 1) / 2)]) / 2000 : 0
  const frames = trials.reduce((a, t) => a + t.frames, 0)
  function ratio(count, total) {
    return total ? Math.round((count * 100) / total) + '% (' + count + '/' + total + ')' : '—'
  }
  const judged = trials.filter(
    (t) =>
      ['passed', 'failed', 'rejected'].includes(t.outcome) &&
      !t.fallback &&
      ['standard', 'absurd'].includes(t.method),
  )
  const live = judged.filter((t) => t.sample === 'person')
  const spoof = judged.filter((t) => ['synthetic', 'photo', 'recording'].includes(t.sample))
  return {
    Completion: ratio(n, trials.length),
    'Median pass': n ? median.toFixed(1) + 's' : '—',
    'Camera denied': trials.filter((t) => t.denied).length,
    'Frame requests': frames,
    'Provider errors': trials.reduce((a, t) => a + t.errors, 0),
    'Live rejections': ratio(live.filter((t) => t.outcome !== 'passed').length, live.length),
    'Spoofs accepted': ratio(spoof.filter((t) => t.outcome === 'passed').length, spoof.length),
    'Est. cost per pass':
      n && price !== '' && Number.isFinite(+price) && +price >= 0
        ? '$' + ((frames * price) / 1000 / n).toFixed(4)
        : '—',
  }
}
