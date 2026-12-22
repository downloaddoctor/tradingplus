// One folder per broker (brokers/<id>/): its API, data provider and BrokerAdapter. See AGENTS.md to add one.
export { registerBroker, listBrokers, getBroker } from './registry'
export type { BrokerAdapter } from './registry'
