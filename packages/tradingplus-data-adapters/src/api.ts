// API layer. Each provider declares its own API shape once with registerApi: base URLs, fixed headers, how it
// authenticates (none, bearer, basic, custom header, query key) and named endpoints (market data or anything else the
// provider offers, e.g. account, orders, token refresh). All calls go through apiFetch / apiCall / wsTarget. In dev and
// preview they are routed through the generic proxy (packages/tradingplus-ui/hostProxy.ts), which only forwards: the app
// tells it per request which headers to set and remove (control param '__px'), so the proxy never changes for a new
// provider. The proxy is mandatory: its address is the host of every call (see proxyBases); without it calls fail.

import { guarded } from './reliability'

export type ApiAuth =
  | { type: 'none' }
  | { type: 'bearer' }
  | { type: 'basic' }
  | { type: 'header'; name: string; prefix?: string }
  | { type: 'query'; name: string }

export interface ApiEndpoint {
  method?: string
  // path under base; {name} placeholders are filled from apiCall args.path
  path: string
  // key of ProviderApi.bases to use instead of base (a second host of the same provider)
  host?: string
  // false = call without credentials even when the provider has auth (default: use them when one is stored)
  auth?: boolean
  headers?: Record<string, string>
  // 'text' = args.body is a ready made string
  body?: 'json' | 'form' | 'text'
}

export interface ProviderApi {
  id: string
  // REST base, e.g. https://data-api.binance.vision
  base: string
  // WebSocket base, e.g. wss://data-stream.binance.vision
  ws?: string
  // further named hosts of the same provider (an endpoint picks one with host)
  bases?: Record<string, string>
  auth?: ApiAuth
  // headers the proxy sets on every upstream request (a browser cannot set User-Agent, Origin ... itself)
  headers?: Record<string, string>
  // extra header names the proxy strips; DEFAULT_REMOVE always applies unless removeDefaults is false
  remove?: string[]
  removeDefaults?: boolean
  // named calls for apiCall: market data and anything unrelated to it (account, orders, token refresh ...)
  endpoints?: Record<string, ApiEndpoint>
  // label shown in the Connect dialog (default: id)
  name?: string
  // true when a reply means the stored login is dead (expired or rejected token): the credential is cleared and the onSessionExpired listeners run
  expired?: (status: number, body: unknown) => boolean
  // how a user connects this provider; absent = nothing to connect (open data, no login)
  connect?: {
    steps: ConnectStep[]
    // called by Disconnect before the stored credential is cleared (e.g. a Logout call)
    disconnect?: () => Promise<void>
  }
}

export interface ConnectField {
  name: string
  label: string
  type?: 'text' | 'password' | 'otp'
  placeholder?: string
  // the step can be submitted with this field empty
  optional?: boolean
}

// One screen of the connect flow. run gets every value entered so far (kept in memory only, never stored); the
// string it returns is shown as a message above the next step. The last step finishes the flow.
export interface ConnectStep {
  title: string
  hint?: string
  fields: ConnectField[]
  submit: string
  run: (values: Record<string, string>) => Promise<string | void>
  // true = this step already finished the login, so the remaining steps are skipped
  skipRest?: (values: Record<string, string>) => boolean
}

// browser-identifying headers that must not reach a third-party provider
const DEFAULT_REMOVE = [
  'origin',
  'referer',
  'cookie',
  'sec-fetch-site',
  'sec-fetch-mode',
  'sec-fetch-dest',
  'sec-ch-ua',
  'sec-ch-ua-mobile',
  'sec-ch-ua-platform'
]

const apis = new Map<string, ProviderApi>()
const listeners = new Set<() => void>()

export function listApis(): ProviderApi[] {
  return [...apis.values()]
}

/** Subscribes to credential changes (connect / disconnect); returns the unsubscribe function. */
export function onCredentialChange(fn: () => void): () => void {
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
  }
}

const expiredListeners = new Set<(id: string) => void>()

/** Calls fn(providerId) when a provider rejects the stored login (see ProviderApi.expired); returns the unsubscribe function. */
export function onSessionExpired(fn: (id: string) => void): () => void {
  expiredListeners.add(fn)
  return () => {
    expiredListeners.delete(fn)
  }
}

// The dead login is dropped once: calls still in flight fail the same way and find no credential left.
function expireSession(id: string): void {
  if (!hasCredential(id)) return
  setCredential(id, null)
  for (const l of expiredListeners) l(id)
}

// Reads a copy of the reply, so the caller still gets the untouched response.
function watchSession(id: string, res: Response): Response {
  const check = getApi(id)?.expired
  if (!check) return res
  void res
    .clone()
    .json()
    .then(
      (body: unknown) => body,
      () => null
    )
    .then((body) => {
      if (check(res.status, body)) expireSession(id)
    })
  return res
}

/** Runs the provider's disconnect hook (if any) and clears its credential. */
export async function disconnectApi(id: string): Promise<void> {
  try {
    await apis.get(id)?.connect?.disconnect?.()
  } finally {
    setCredential(id, null)
  }
}

export function registerApi(api: ProviderApi): void {
  apis.set(api.id, api)
}

export function getApi(id: string): ProviderApi | undefined {
  return apis.get(id)
}

// ---- credentials (one secret per provider: token, key, or "user:password" for basic) ----
const CRED_KEY = 'tradingplus.apiAuth'

function creds(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(CRED_KEY) ?? '{}') as Record<string, string>
  } catch {
    return {}
  }
}

/** Stores (or with null clears) the credential of a provider. Kept in localStorage in plain text. */
export function setCredential(id: string, secret: string | null): void {
  const all = creds()
  if (secret) all[id] = secret
  else delete all[id]
  try {
    localStorage.setItem(CRED_KEY, JSON.stringify(all))
  } catch {
    // storage blocked: the credential lasts for this page only
  }
  for (const l of listeners) l()
}

export function getCredential(id: string): string | undefined {
  return creds()[id]
}

export function hasCredential(id: string): boolean {
  return !!creds()[id]
}

/** Every stored credential (used by device sync). */
export function getAllCredentials(): Record<string, string> {
  return creds()
}

/** Replaces all stored credentials at once (used by device sync). */
export function replaceCredentials(all: Record<string, string>): void {
  try {
    localStorage.setItem(CRED_KEY, JSON.stringify(all))
  } catch {
    // storage blocked: lasts for this page only
  }
  for (const l of listeners) l()
}

function authParts(
  api: ProviderApi | undefined,
  use: boolean
): { headers: Record<string, string>; query: Record<string, string> } {
  const out = { headers: {} as Record<string, string>, query: {} as Record<string, string> }
  const a = api?.auth
  if (!api || !a || a.type === 'none' || !use) return out
  const secret = creds()[api.id]
  if (!secret) return out
  if (a.type === 'bearer') out.headers.authorization = 'Bearer ' + secret
  else if (a.type === 'basic') out.headers.authorization = 'Basic ' + btoa(secret)
  else if (a.type === 'header') out.headers[a.name.toLowerCase()] = (a.prefix ?? '') + secret
  else out.query[a.name] = secret
  return out
}

function control(
  api: ProviderApi | undefined,
  scheme: 'http' | 'https',
  set: Record<string, string>,
  remove: string[]
): string {
  const rm = [
    ...(api?.removeDefaults === false ? [] : DEFAULT_REMOVE),
    ...(api?.remove ?? []),
    ...remove
  ]
  const json = JSON.stringify({ set: { ...(api?.headers ?? {}), ...set }, remove: rm, scheme })
  return btoa(json).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function toProxy(
  api: ProviderApi | undefined,
  url: string,
  set: Record<string, string>,
  remove: string[]
): string {
  const u = new URL(url)
  const ws = u.protocol === 'wss:' || u.protocol === 'ws:'
  const secure = u.protocol === 'https:' || u.protocol === 'wss:'
  const root = proxyBase || proxyBases()[0]
  const base = ws ? root.replace(/^http/, 'ws') : root
  return (
    base +
    '/proxy/' +
    u.host +
    u.pathname +
    (u.search ? u.search + '&' : '?') +
    '__px=' +
    control(api, secure ? 'https' : 'http', set, remove)
  )
}

export interface ApiOptions {
  // false = skip the provider's credential for this call
  auth?: boolean
  headers?: Record<string, string>
  remove?: string[]
}

// Where the proxy lives: this page's own origin (pnpm dev / preview / the offline server) or, for a live website,
// the offline proxy on the user's machine (tradingplus-proxy.cjs allows the site it was downloaded from).
const LOCAL_PROXIES = ['http://localhost:24730', 'http://localhost:24731']
let proxyBase = ''
// The proxy is found over REST (GET /proxy/__ping), then watched over one WebSocket (/proxy/__link): open = that
// address is the host of every call, closed = lost, and the REST search starts again.
let checking: Promise<boolean> | null = null
let everUp = false
const statusListeners = new Set<() => void>()

function emitStatus(): void {
  for (const l of statusListeners) l()
}

/** Subscribes to proxy connect / disconnect; returns the unsubscribe function. */
export function onProxyStatus(fn: () => void): () => void {
  statusListeners.add(fn)
  return () => {
    statusListeners.delete(fn)
  }
}

/** True when the proxy was connected before and its link is now closed (new data will not come). */
export function proxyLost(): boolean {
  return everUp && !proxyBase
}

async function pingBase(base: string): Promise<boolean> {
  try {
    const res = await fetch(base + '/proxy/__ping', {
      cache: 'no-store',
      signal: AbortSignal.timeout(2500)
    })
    return res.ok && (await res.text()).trim() === 'tradingplus-proxy'
  } catch {
    return false
  }
}

function openLink(base: string): Promise<boolean> {
  return new Promise((resolve) => {
    let ws: WebSocket
    try {
      ws = new WebSocket(base.replace(/^http/, 'ws') + '/proxy/__link')
    } catch {
      resolve(false)
      return
    }
    let opened = false
    const timer = window.setTimeout(() => ws.close(), 3000)
    ws.onopen = () => {
      window.clearTimeout(timer)
      opened = true
      proxyBase = base
      everUp = true
      emitStatus()
      resolve(true)
    }
    ws.onclose = () => {
      window.clearTimeout(timer)
      if (!opened) return resolve(false)
      proxyBase = ''
      emitStatus()
    }
  })
}

// The proxy is mandatory and its address is the host of every call, so the host is selected first (ping):
// - live site / offline server: this origin (offline server), else the local launcher on 24730, 24731
// - Vite dev: the dev server is the proxy (hostProxy.ts), so this origin
// - Vite dev + ?useProxy=true: works like the live site, the dev server is skipped (local launcher only)
function proxyBases(): string[] {
  const dev =
    typeof document !== 'undefined' && !!document.querySelector('script[src*="/@vite/client"]')
  if (!dev) return [location.origin, ...LOCAL_PROXIES]
  return new URLSearchParams(location.search).get('useProxy') === 'true'
    ? LOCAL_PROXIES
    : [location.origin]
}

/** True when the link is open; otherwise pings the candidates (see proxyBases) and links the first that answers. */
export function checkProxy(): Promise<boolean> {
  if (typeof location === 'undefined') return Promise.resolve(false)
  if (proxyBase) return Promise.resolve(true)
  return (checking ??= (async () => {
    for (const base of proxyBases()) {
      if ((await pingBase(base)) && (await openLink(base))) return true
    }
    return false
  })().finally(() => {
    checking = null
  }))
}

/** fetch for provider `id`: a path is resolved against its base. In a browser it always goes through the proxy. */
export async function apiFetch(
  id: string,
  pathOrUrl: string,
  init?: RequestInit,
  opts: ApiOptions = {}
): Promise<Response> {
  const api = getApi(id)
  const raw = /^https?:\/\//.test(pathOrUrl) ? pathOrUrl : (api?.base ?? '') + pathOrUrl
  const a = authParts(api, opts.auth !== false)
  const u = new URL(raw)
  for (const [k, v] of Object.entries(a.query)) u.searchParams.set(k, v)
  const url = u.toString()
  const set = { ...a.headers, ...(opts.headers ?? {}) }
  // no page (node scripts, tests): there is no browser and no CORS, so the call goes direct
  if (typeof location === 'undefined') {
    const headers = new Headers(init?.headers)
    for (const [k, v] of Object.entries(set)) headers.set(k, v)
    return fetch(url, { ...init, headers })
  }
  // 1. select the host (the proxy address); probed again on every call until one answers, so no reload is needed
  // after starting the launcher. No proxy = no call: nothing goes direct.
  if (!proxyBase) await checkProxy()
  if (!proxyBase) throw new Error('Proxy not running: open Proxy setup in the Providers dialog')
  // 2. the call goes to <host>/proxy/<provider host>/...; timeout, retry and the circuit breaker come from
  // reliability.ts, and a write is never sent twice
  const target = toProxy(api, url, set, opts.remove ?? [])
  return guarded(
    id,
    init?.method ?? 'GET',
    (signal) => fetch(target, { ...init, signal }),
    init?.signal
  )
}

export interface CallArgs {
  path?: Record<string, string | number>
  query?: Record<string, string | number | boolean | undefined>
  body?: unknown
  // extra headers for this call only (e.g. a second key header)
  headers?: Record<string, string>
  signal?: AbortSignal
  // true = a rejected login is not an expired session (the connect flow testing a token)
  quiet?: boolean
}

/** Calls a named endpoint of the provider (registerApi endpoints): fills path params, query and body. */
export function apiCall(id: string, name: string, args: CallArgs = {}): Promise<Response> {
  const api = getApi(id)
  const ep = api?.endpoints?.[name]
  if (!ep) throw new Error('Unknown endpoint ' + id + '.' + name)
  let path =
    (ep.host ? (api?.bases?.[ep.host] ?? '') : '') +
    ep.path.replace(/\{(\w+)\}/g, (_m, k: string) =>
      encodeURIComponent(String(args.path?.[k] ?? ''))
    )
  const q = Object.entries(args.query ?? {}).filter(([, v]) => v !== undefined)
  if (q.length) {
    path +=
      (path.includes('?') ? '&' : '?') +
      q.map(([k, v]) => encodeURIComponent(k) + '=' + encodeURIComponent(String(v))).join('&')
  }
  const init: RequestInit = { method: ep.method ?? 'GET', signal: args.signal }
  const headers: Record<string, string> = {}
  if (args.body !== undefined) {
    if (ep.body === 'text') {
      init.body = String(args.body)
    } else if (ep.body === 'form') {
      init.body = new URLSearchParams(args.body as Record<string, string>)
    } else {
      init.body = JSON.stringify(args.body)
      headers['content-type'] = 'application/json'
    }
  }
  init.headers = headers
  return apiFetch(id, path, init, {
    auth: ep.auth,
    headers: { ...ep.headers, ...args.headers }
  }).then((res) =>
    ep.auth === false || args.quiet || !hasCredential(id) ? res : watchSession(id, res)
  )
}

/** apiCall + JSON body; an HTTP error status throws. */
export async function apiJson<T = unknown>(id: string, name: string, args?: CallArgs): Promise<T> {
  const res = await apiCall(id, name, args)
  if (!res.ok) throw new Error(id + '.' + name + ' HTTP ' + res.status)
  return (await res.json()) as T
}

/** URL to open for a provider socket: a path resolves against the provider's ws base; always the proxy route. */
export function wsTarget(id: string, pathOrUrl: string): string {
  const api = getApi(id)
  const raw = /^wss?:\/\//.test(pathOrUrl) ? pathOrUrl : (api?.ws ?? '') + pathOrUrl
  const a = authParts(api, true)
  const u = new URL(raw)
  for (const [k, v] of Object.entries(a.query)) u.searchParams.set(k, v)
  const url = u.toString()
  return toProxy(api, url, a.headers, [])
}
