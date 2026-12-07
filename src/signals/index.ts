import { allowlistSignal } from './allowlist.js'
import { relaySignal } from './relay.js'
import { typoSignal } from './typo.js'
import { staticDomainSignal } from './static-domain.js'
import { relayMxSignal } from './relay-mx.js'
import { infraMxSignal } from './infra-mx.js'
import { infraIpSignal } from './infra-ip.js'
import { heuristicSignals } from './heuristics.js'
import type { Signal } from '../types.js'

export const defaultOfflineSignals: Signal[] = [
  allowlistSignal,
  relaySignal,
  typoSignal,
  staticDomainSignal,
]

export const defaultNetworkSignals: Signal[] = [relayMxSignal, infraMxSignal, infraIpSignal]

export { heuristicSignals }

export {
  allowlistSignal,
  relaySignal,
  typoSignal,
  staticDomainSignal,
  relayMxSignal,
  infraMxSignal,
  infraIpSignal,
}
