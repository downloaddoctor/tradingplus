// Broker adapters: what a trading login of one provider can do, behind one contract. The UI and the trading layer read
// this registry and never name a broker. Each broker lives in brokers/<id>/ and registers itself there; its
// order calls stay in that folder and are reached through the trading layer.

export interface BrokerAdapter {
  // provider id, also the api credential slot of the login token
  id: string
  name: string
  // every credential slot a login of this broker occupies (token first)
  slots: string[]
  // false = orders carry no stop loss or target (an exit is a plain opposite order)
  exits: boolean
  // true when the stored login can trade (a data-only token is not usable)
  usable(): boolean
  // true when saved credentials of this broker form a real account (data-only logins are never saved)
  isFullLogin(creds: Record<string, string>): boolean
  // account id of the stored login ('' when the broker has none)
  ident(): string
  // holder name of the stored login, when known
  holderName(): string | undefined
  // available cash; login = saved credentials of an account that is not the logged in one
  funds(login?: Record<string, string>): Promise<number>
}

const byId = new Map<string, BrokerAdapter>()
let listed: readonly BrokerAdapter[] = []

/** Adds a broker, or replaces the one with the same id. */
export function registerBroker(b: BrokerAdapter): void {
  byId.set(b.id, b)
  listed = [...byId.values()]
}

/** Every registered broker, in registration order. */
export const listBrokers = (): readonly BrokerAdapter[] => listed

export const getBroker = (id: string): BrokerAdapter | undefined => byId.get(id)
