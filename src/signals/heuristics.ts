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
    // multi-part cheap like biz.id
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

export const heuristicSignals: Signal[] = [tldPriorSignal]
