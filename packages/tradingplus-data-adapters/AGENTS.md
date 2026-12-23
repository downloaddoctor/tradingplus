# tradingplus-data-adapters

## PROJECT
market data, broker login and parsing layer; TypeScript, no React, no DOM beyond fetch, WebSocket and localStorage; imports no other package

## ENTRY-POINTS
src/index.ts — public API: parsers (parseCsv, parseJson, parseByName), export (toCsv, toJson), toSeconds, gap tools, mergeBars, BoundedMap, instrument helpers, market, provider and broker registries, reliability, api layer, navia*, flattrade*, upstox* calls
src/market.ts — market object: the app's one door to market data, addressed by instrument id
src/api.ts — registerApi, apiFetch, apiCall, apiJson, wsTarget, credentials, proxy detection

## MODULES
src/types.ts — Bar {time, open, high, low, close, volume?, rt?}, ParseResult {bars, skipped, warnings}
src/normalize.ts — toSeconds (values above 1e11 are ms), toBar, finalize (sort, dedupe timestamps, warnings)
src/csv.ts — parseCsv: delimiter , ; or tab, header aliases, headerless fallback time,o,h,l,c,v
src/json.ts — parseJson: array of arrays or objects, or the first array inside an object
src/export.ts — toCsv, toJson ([time,o,h,l,c,v][])
src/gaps.ts — detectGaps (median step, gap = spacing above 1.5x), closeGaps, createGapCloser (incremental), markTailPatch
src/merge.ts — mergeBars(existing, incoming, replace|append|merge)
src/boundedMap.ts — BoundedMap: LRU with max size, optional ttl and onEvict; no timers
src/exchange.ts — normalizeExchange, cleanTicker
src/instrument.ts — instrumentId '<provider>:<symbol>', parseInstrument, instrumentKey, instrumentLabel, Instrument, DEFAULT_TICK_SIZE 0.01
src/reliability.ts — guarded(): timeout, retry with backoff and jitter for GET HEAD OPTIONS only, circuit breaker per provider; ProviderUnavailableError
src/api.ts — ProviderApi registry, credential store, proxy host selection, session-expiry hook
src/market.ts — search, quotes, latest, newer, older, fetch, stream, info, instrument, tickSize, leverage (last provider-reported leverage of an id, absent when none), providers, defaults, known, cacheEpochs
src/providers/types.ts — DataProvider, FetchRange, LiveStream, LiveUpdate, ProviderSymbol, Quote
src/providers/registry.ts — registerProvider, unregisterProvider, listProviders, getProvider
src/providers/index.ts — registers binance, yahoo, upstox, navia, flattrade in that order
src/providers/live.ts — openSocket (reconnect backoff 1s to 30s), applyUpdate (merge live update into bars)
src/providers/proto.ts — protoFields: schema-less protobuf reader
src/providers/binance.ts — public klines, 24h quotes, symbol search (USDT pairs), kline socket; live kind bars
src/providers/yahoo.ts — chart and search endpoints, synthetic-tail cleanup, split-week merge, quote socket; live kind ticks
src/brokers/registry.ts — BrokerAdapter contract, registerBroker, listBrokers, getBroker
src/brokers/navia/index.ts — Navia API activities, OTP and TOTP login, positions, funds, search, DataProvider, broker registration
src/brokers/navia/market.ts — candles on napi.nscript.com, shared socket.io quote hub, naviaSnapshot, istOpen
src/brokers/navia/orderFeed.ts — onNaviaOrder: order-update socket (wss port 9004, AuthToken in the query, 'My Ping' every 15 s); each OrderInfo frame notifies
src/providers/orderPush.ts — orderPush(id, start): the one `pushed` subscribe function of a broker (subscriber set, credential check, first subscriber starts the feed, last one stops it); used by navia and flattrade
src/brokers/flattrade/index.ts — Pi API routes, request-code login, candles, search, shared socket for prices and order updates, DataProvider, broker registration
src/brokers/upstox/index.ts — ROUTES table, token connect, orders, candles, search, protobuf market feed, DataProvider, broker registration

## ARCHITECTURE
apiFetch always goes through the proxy; no proxy means no call; node scripts and tests (no location) call direct → AGENTS.md FLOW
proxy host — page origin (offline server or Vite dev via packages/tradingplus-ui/hostProxy.ts), else http://localhost:24730 then 24731; found with GET /proxy/__ping, then watched over a WebSocket /proxy/__link
request shape — <proxy>/proxy/<host><path>?__px=<base64url control> with the headers to set and remove
market.quotes — live price from a 1m stream overlaid on REST quotes; REST only for ids without a stream price or when the 24h change is older than 5 min; closed market with a stored quote skips REST
market.latest and older — empty window retried with a doubled span (up to 6 and 5 times); closed-market results cached
live updates — applyUpdate returns the new bars, 'resync' when candles are missing, or null when stale
brokers — one folder per broker, data provider and BrokerAdapter register themselves in the same file; the UI never names a broker
provider fetchBars contract — partial=true fetches newest window first so a failure keeps an unbroken run to the newest bar; onEnd reports 'limit' or 'start'

## SCHEMA
Bar, ParseResult — src/types.ts
DataProvider, FetchRange, LiveStream, LiveUpdate, Quote, ProviderSymbol — src/providers/types.ts
ProviderApi, ApiEndpoint, ApiAuth, ConnectStep, CallArgs — src/api.ts
BrokerAdapter — src/brokers/registry.ts
Instrument — src/instrument.ts

## ENV
credentials — localStorage key tradingplus.apiAuth, plain text, one secret per provider slot
other keys — navia:account, navia:apikey, flattrade:account, upstox:caps, tradingplus.upstoxLabels
test — pnpm test:unit runs test/adapters.test.ts, which imports this package from src

## INVARIANTS
a write call (non GET HEAD OPTIONS) is sent exactly once, never retried
a caller abort is never a provider fault and never retried
only a session token, ids and caps are stored, never passwords, OTPs or API secrets
bar times are epoch seconds; Bar.rt holds real time when gaps are closed
instrument id is '<provider>:<symbol>'; imported datasets keep their plain name
Indian providers shift timestamps with IST=19800 on requests and responses

## GOTCHAS
Upstox single-order calls use the api-hft host and may need a registered static IP
Upstox Analytics Token is data-only; upstoxCaps().portfolio=false and it is never dropped as an expired session
Flattrade day token expires at 05:00 IST; symbol id is '<exchange>:<tsym>:<token>'
Navia cancel takes cl_ord_id in both ordno and cl_ord_id
Navia and Flattrade market-hours are fixed sessions, exchange holidays are unknown
Yahoo 1m history is limited to 30 days, requests to 7-day windows
module-level state (registries, breakers, caches, socket hubs) is shared by every consumer

## DEBT
src/brokers/upstox/index.ts upstoxFunds types the reply as Record<string, any>
credentials sit in localStorage in plain text

## MAP
src/api.ts → ENTRY-POINTS MODULES ARCHITECTURE ENV INVARIANTS
src/market.ts → MODULES ARCHITECTURE
src/providers/** → MODULES ARCHITECTURE GOTCHAS
src/brokers/** → MODULES GOTCHAS ENV
src/gaps.ts → MODULES
src/index.ts → ENTRY-POINTS
