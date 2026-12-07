import type { Evidence, Signal } from '../types.js'

/** Cheap-TLD prior — weak only; never blocks alone. */
const CHEAP_TLDS = new Set([
  'cfd',
  'sbs',
  'cyou',
  'click',
  'top',
  'shop',
  'icu',
  'xyz',
  'gq',
  'tk',
  'ml',
  'ga',
  'cf',
  'pw',
  'buzz',
  'monster',
  'bond',
  'quest',
  'zip',
  'mov',
])

export const tldPriorSignal: Signal = {
  id: 'tld_prior',
  tier: 'offline',
  run(ctx): Evidence[] {
    const labels = ctx.registrable.split('.')
    const tld = labels[labels.length - 1] ?? ''
    const last2 = labels.slice(-2).join('.')
    if (CHEAP_TLDS.has(tld) || last2 === 'biz.id') {
      return [
        {
          signal: 'tld_prior',
          leaning: 'disposable',
          strength: 'weak',
          detail: tld || last2,
        },
      ]
    }
    return []
  },
}

/**
 * Lexical entropy prior on the leftmost label — weak only.
 * Together with `tld_prior` this makes `suspicious` reachable under heuristics.
 */
export const lexicalPriorSignal: Signal = {
  id: 'lexical',
  tier: 'offline',
  run(ctx): Evidence[] {
    const left = (ctx.domain.split('.')[0] ?? '').toLowerCase()
    if (left.length < 10) return []
    // High consonant/digit ratio or long hex-like token.
    const hexLike = /^[a-f0-9]{12,}$/.test(left)
    const digitRatio = [...left].filter((c) => c >= '0' && c <= '9').length / left.length
    const looksRandom = hexLike || (left.length >= 14 && digitRatio >= 0.35)
    if (!looksRandom) return []
    return [
      {
        signal: 'lexical',
        leaning: 'disposable',
        strength: 'weak',
        detail: 'random_label',
      },
    ]
  },
}

export const heuristicSignals: Signal[] = [tldPriorSignal, lexicalPriorSignal]
