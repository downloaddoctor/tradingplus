import { create } from 'zustand'
import { useSyncExternalStore } from 'react'
import {
  disconnectApi,
  getBroker,
  getCredential,
  hasCredential,
  listBrokers,
  onCredentialChange,
  setCredential
} from '@tradingplus/data-adapters'
import { loadKv, saveKv } from '../data/storage'
import { brokerName, brokerUsable, pickBroker, useTrading } from './trading'
import type { Broker } from './trading'

// Several logins of the same broker. The api layer keeps one credential per provider (the 'slots'); every login seen
// there is saved here as an account, and switching copies the saved credentials back into the slots, so the rest of
// the app (shared cache, cash, broker layer) keeps reading one active login per broker and drops its caches on change.
const KEY = 'brokerAccounts'
const slotsOf = (b: Broker): string[] => getBroker(b)?.slots ?? []

export interface BrokerAccount {
  id: string
  broker: Broker
  // client code of the login (Navia), '' when the broker has none
  ident: string
  label: string
  creds: Record<string, string>
  // real orders of this login are sent on one tap, with no confirmation
  oneTap?: boolean
}

interface State {
  accounts: BrokerAccount[]
  loaded: boolean
  switchTo: (id: string) => void
  remove: (id: string) => void
  setOneTap: (id: string, on: boolean) => void
}

/** The saved login of the shown real account (the picked broker when usable, else another), undefined when none. */
export function useCurrentLogin(): BrokerAccount | undefined {
  const pref = useTrading((s) => s.broker)
  const accounts = useBrokerAccounts((s) => s.accounts)
  const b = useSyncExternalStore(onCredentialChange, () => pickBroker(pref))
  return b ? accounts.find((a) => a.broker === b && isCurrent(a)) : undefined
}

/** True when this saved account is the login the broker slot holds now. */
export const isCurrent = (a: BrokerAccount): boolean =>
  hasCredential(a.broker) && getCredential(a.broker) === a.creds[a.broker]

function save(accounts: BrokerAccount[]): void {
  useBrokerAccounts.setState({ accounts })
  void saveKv(KEY, accounts)
}

export const useBrokerAccounts = create<State>((_set, get) => ({
  accounts: [],
  loaded: false,
  switchTo: (id) => {
    const a = get().accounts.find((x) => x.id === id)
    if (!a) return
    for (const k of slotsOf(a.broker)) setCredential(k, a.creds[k] ?? null)
    useTrading.getState().setBroker(a.broker)
  },
  setOneTap: (id, on) => save(get().accounts.map((x) => (x.id === id ? { ...x, oneTap: on } : x))),
  remove: (id) => {
    const a = get().accounts.find((x) => x.id === id)
    if (!a) return
    const current = isCurrent(a)
    save(get().accounts.filter((x) => x.id !== id))
    if (current) void disconnectApi(a.broker)
  }
}))

const identOf = (b: Broker): string => getBroker(b)?.ident() ?? ''

function snapshot(b: Broker): Record<string, string> {
  const out: Record<string, string> = {}
  for (const k of slotsOf(b)) {
    const v = getCredential(k)
    if (v) out[k] = v
  }
  return out
}

function labelOf(b: Broker, ident: string, all: BrokerAccount[]): string {
  const who = getBroker(b)?.holderName()
  if (who) return who
  if (ident) return brokerName(b) + ' ' + ident
  const n = all.filter((a) => a.broker === b).length
  return brokerName(b) + (n > 0 ? ' ' + (n + 1) : '')
}

// saves every usable login that is not saved yet (a data-only Upstox token never is)
function capture(): void {
  const s = useBrokerAccounts.getState()
  if (!s.loaded) return
  let accounts = s.accounts
  let changed = false
  // an Upstox login is an account only when its stored capabilities say so
  const full = (a: BrokerAccount): boolean => getBroker(a.broker)?.isFullLogin(a.creds) ?? false
  const kept = accounts.filter(full)
  if (kept.length !== accounts.length) {
    accounts = kept
    changed = true
  }
  for (const { id: b } of listBrokers()) {
    if (!brokerUsable(b)) continue
    const token = getCredential(b)
    if (!token || accounts.some((a) => a.broker === b && a.creds[b] === token)) continue
    const ident = identOf(b)
    const creds = snapshot(b)
    const i = ident ? accounts.findIndex((a) => a.broker === b && a.ident === ident) : -1
    accounts =
      i >= 0
        ? accounts.map((a, j) => (j === i ? { ...a, creds } : a))
        : [
            ...accounts,
            {
              id: Date.now().toString(36) + b,
              broker: b,
              ident,
              label: labelOf(b, ident, accounts),
              creds
            }
          ]
    changed = true
  }
  if (changed) save(accounts)
}

// a connect flow changes the credential several times: look once it settled
let timer: ReturnType<typeof setTimeout> | undefined
onCredentialChange(() => {
  clearTimeout(timer)
  timer = setTimeout(capture, 1500)
})

void (async () => {
  const accounts = await loadKv<BrokerAccount[]>(KEY, [])
  useBrokerAccounts.setState({ accounts: Array.isArray(accounts) ? accounts : [], loaded: true })
  capture()
})()
