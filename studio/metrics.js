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
      (t.camera || ['standard', 'absurd'].includes(t.method)),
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

// Keep unanswered trials visible and distinguish a classifier match from a full pass.
export function benchmark(rows) {
  if (
    !Array.isArray(rows) ||
    rows.some(
      (t) => !t || !['unlabeled', 'person', 'recording', 'synthetic', 'photo'].includes(t.sample),
    )
  )
    throw Error('Expected a Studio JSON export.')
  const cohorts = ['person', 'photo', 'recording', 'synthetic']
  return cohorts.map((sample) => {
    const trials = rows.filter(
      (t) =>
        t.sample === sample &&
        !t.fallback &&
        (t.camera || ['standard', 'absurd'].includes(t.method)),
    )
    const finished = trials.filter((t) => ['passed', 'failed', 'rejected'].includes(t.outcome))
    const accepted = finished.filter((t) => t.outcome === 'passed').length
    const times = finished
      .filter((t) => t.outcome === 'passed' && Number.isFinite(t.elapsedMs))
      .map((t) => t.elapsedMs)
      .sort((a, b) => a - b)
    return {
      sample,
      trials: trials.length,
      decided: finished.length,
      passed: accepted,
      incomplete: trials.length - finished.length,
      errorRate: finished.length
        ? (sample === 'person' ? finished.length - accepted : accepted) / finished.length
        : null,
      p95PassMs: times.length ? times[Math.ceil(0.95 * times.length) - 1] : null,
    }
  })
}
