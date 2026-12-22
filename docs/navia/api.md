# Navia API (implemented)

Source: `packages/tradingplus-data-adapters/src/brokers/navia/index.ts` (API layer), `packages/tradingplus-ui/src/trading/brokers/navia/data.ts` (account data), `packages/tradingplus-ui/src/trading/brokers/navia/orders.ts` (order placing).
Basis: the Navia Postman collection plus the web client HARs (kept in `temp/navia-har`, gitignored, they hold real account data).
Status: everything below is covered by format, check:ui, test:arch and test/adapters.test.ts. Nothing was run against the live API.

## Transport

- Base: `https://naviaapt.navia.co.in:9003`
- Every call is `POST /?Activity=<Name>` with a JSON body.
- Headers: `Module` (`DEFAULT` for SendOTP, Login, GetUserInfo, Logout; `OrderService` for the rest), `Source: WEB`, `AuthToken` (`DEFAULT` before login, the session token `susertoken` after it), `APIKey` (every call except SendOTP, when stored).
- SendOTP and Login never send the stored token.
- Generic call: `naviaCall(activity, body)`.

## Credentials

| Key             | Content                                                                       |
| --------------- | ----------------------------------------------------------------------------- |
| `navia`         | session token (susertoken)                                                    |
| `navia:account` | JSON `{uid, actid}` (not secrets; actid = `Clients[0]`)                       |
| `navia:apikey`  | APIKey header value, set by `naviaSetApiKey(key)`; plain text in localStorage |

Password and OTP are never stored. `naviaLogout()` clears token and account even when the call fails.

## Login flow

1. `naviaSendOtp(uid, pwd)` sends the OTP to the registered mobile and email. Throws when Status is not OK.
2. `naviaLogin(uid, pwd, otp)` stores the token and account.
3. `naviaAccount()` returns `{uid, actid}` or null before login.
4. `naviaLogout()` ends the session.

The connect dialog has these two steps plus an optional API key field (empty keeps the stored key).

Two ways to log in, both end in the same `Login` call (`otp` = SMS/email code or authenticator code):

1. SMS/email OTP: leave the authenticator field empty, press Continue (SendOTP), then enter the OTP (Login).
2. TOTP (authenticator app): fill the authenticator code in step 1; Login is called at once and step 2 is skipped (`ConnectStep.skipRest`).

Unverified: the HARs only show an SMS/email Login (the login reply has `TOTPEnabled: 1`, `IsTOTPSkip: 1`), so sending the authenticator code as `otp` in Login is an assumption.

## Activities

| Activity                 | Helper                            | Body                                                       |
| ------------------------ | --------------------------------- | ---------------------------------------------------------- |
| SendOTP                  | naviaSendOtp                      | uid, pwd                                                   |
| Login                    | naviaLogin                        | uid, pwd, otp                                              |
| CheckLogin               | naviaCheckLogin                   | none                                                       |
| GetUserInfo              | naviaUserInfo                     | actid                                                      |
| Logout                   | naviaLogout                       | none                                                       |
| Holdings                 | naviaHoldings                     | uid, actid                                                 |
| OrderBook                | naviaOrderBook                    | uid, actid, status `order`                                 |
| ActivityOrderBook        | naviaActivityOrderBook            | uid, actid, prd `''`, status `ALL`                         |
| GetLastOrderStatus       | naviaLastOrderStatus              | uid, actid, prd `''`, status `ORDER`                       |
| GetLastAMOOrderStatus    | naviaLastAmoOrderStatus           | uid, actid, prd `''`, status `AMO`                         |
| SingleOrdHist            | naviaOrderHistory                 | uid, actid, ordno                                          |
| PositionBook             | naviaPositionBook, naviaPositions | uid, actid, prd `''`                                       |
| TradeBook                | naviaTradeBook                    | uid, actid, prd `''`                                       |
| Limits                   | naviaLimits, naviaFunds           | uid, actid                                                 |
| GetOrderMargin           | naviaOrderMargin                  | order fields plus defaults                                 |
| PlaceOrder               | naviaPlaceOrder                   | order fields plus defaults                                 |
| ModifyOrder              | naviaModifyOrder                  | order fields, ordno, cl_ord_id, segment; orderactivity `2` |
| CancelOrder              | naviaCancelOrder                  | uid, actid, ordno, cl_ord_id, ext_remarks                  |
| ProductConversion        | naviaConvertProduct               | exch, token, tsym, qty, prd, prevprd, trantype, postype    |
| GetSecurityInfo          | naviaSecurityInfo                 | exch, token                                                |
| GetMTFBasket             | naviaMtfBasket                    | none                                                       |
| GetAPIKeys, CreateAPIKey | naviaCall only                    | none                                                       |
| GetMarketWatchNames      | naviaWatchlists                   | none                                                       |
| GetMarketWatchSymbolList | naviaWatchlistSymbols             | uid, wlid (list)                                           |
| CreateMarketWatch        | naviaCreateWatchlist              | MarketWatchName                                            |
| DeleteMarketWatch        | naviaDeleteWatchlist              | MarketWatchId, IsDeleted `1`                               |
| AddMarketWatchSymbols    | naviaAddWatchlistSymbol           | wlid, scrips (`NSE\|5900` style)                           |
| DeleteMarketWatchSymbol  | naviaDeleteWatchlistSymbol        | wlid, scrips                                               |

## Symbol search

- `naviaSearch(query)` calls `POST https://web.navia.co.in/turbotrader_api_core/api/search.php?site=rocket&Source=WEB&ucc=<uid>` (endpoint `search`, second host `web` in registerApi bases, no token, form body `term`, header `x-requested-with: XMLHttpRequest`). The reply is an array of hits `{label, type (NSE|BSE|NSEDER), symtype, data.SCCompanyName}`.
- Only NSE equity hits (`type` NSE, `symtype` EQ, label `RVNL-EQ`) are kept, because placeNavia trades only those. Each becomes the instrument id `navia:RVNL-EQ`.
- Navia is a DataProvider registered via registerProvider (brokers/navia/index.ts, id `navia`, symbol id = trading symbol `RVNL-EQ`, instrument id `navia:RVNL-EQ`). Its `search` returns hits only when connected; `market.search` needs no Navia code. fetchBars, live, quotes and info all use Navia's own hosts (brokers/navia/market.ts, see Market data).
- `naviaChartSym` gives `navia:<tsym>` for NSE rows and `navia:BSE:<tsym>:<token>` for BSE rows that carry a token (a BSE row without a token is not listed); `naviaTarget` accepts `navia:RVNL-EQ[:token]` only.
- A search hit carries the exchange token (`data.NSCToken`, same as `id`), so the search id is `RVNL-EQ:9552` (instrument id `navia:RVNL-EQ:9552`) and naviaToken reads the token from it without another search call. Ids without a token (`navia:RVNL-EQ`, from account rows and older watchlists) still work: the token is looked up once by search. naviaTarget accepts both.
- BSE equity hits (`type` BSE, `symtype` EQ, `data.BSCScripCode` above 0) are listed too: id `BSE:ADANIGREEN-A:541450` (instrument id `navia:BSE:ADANIGREEN-A:541450`), candle and socket key `BSE_EQ_541450`. naviaToken returns the full key (`NSE_EQ_<NSCToken>` or `BSE_EQ_<scrip code>`). BSE ids chart, stream and quote from Navia; placeNavia does not trade them (naviaTarget returns null).
- Other calls of the web host in the HAR (search_buy_sell_data.php quote, get_ticksize.php tick size, check_mw.php) are not used. Unverified live.

## Market data

Source: `brokers/navia/market.ts`. No login needed; both hosts want the web client Origin (`https://web.navia.co.in`, set by the proxy header). Stocks are named `NSE_EQ_<token>`; the token is `data.NSCToken` of the search hit (`naviaToken(sym)` in brokers/navia/index.ts, cached per symbol; the search call needs no login).

- Candles: `GET https://napi.nscript.com:1001/?Interval=<code>&Symbol=NSE_EQ_9552&From=<s>&To=<s>&ts=<now>&site=rocket`. Reply `{t[], o[], h[], l[], c[], v[], oi[], s:'ok', nor}`. From, To and every `t` are IST wall-clock seconds (epoch + 19800); fetchNaviaBars converts. Interval codes: 1, 2, 3, 5, 10, 15, 30, 60, 120, 240, D, W (`naviaStep` = nativeInterval).
- An empty reply (`t: []`, `nor: 0`) for a window of 10 days or more is reported as `onEnd('start')` (no older data); a smaller empty window can be a closure and is not.
- Probed span limits per request: 1m times out at 30 days (25 works), so windows are 20 days; 5m/15m serve a year, 60m and D several years (D back to 2019). fetchBars splits a range into windows of the longest span that answered.
- Live: socket.io EIO 4 at `wss://broadcast.navia.co.in:1805/socket.io/?EIO=4&transport=websocket` (api `ws` base, through the proxy). Server sends `0{...}`, client `40`; server pings `2`, client answers `3`. Subscribe with `42["LTP","CLEAR SYMBOLS"]` then `42["LTP","[\"NSE_EQ_9552\"]"]` (the array is a JSON string). Reply `42["LTP","NSE_EQ_9552 0 <ltp> <ltp> <qty> <istTime> <vol> ..."]`: type 0 = trade (1 and 2 are other records). `DEPTHN` event gives 5-level depth (not used). live is kind `ticks`.
- Other web host calls (search_buy_sell_data.php, get_ticksize.php, check_mw.php) are not used.

## Reply shape

`{Status, Message, ResponceDataObject}`. Status `OK` means success; anything else throws `Message`. Lists live under `ResponceDataObject`: `Positions` (PositionBook), `AllOrders` (ActivityOrderBook), `AllTrades` (TradeBook), `AllMargins` (Limits). The key spelling `ResponceDataObject` is Navia's.

## Typed helpers

- `naviaPositions()` returns `NaviaPosition[]` (exch, tsym, token, prd, netqty, netavgprc, lp, rpnl, urmtom, mult, ls, day buy/sell qty and avg). netqty 0 means closed; its rpnl is the day's realized P&L.
- `naviaFunds()` returns `{available, used, remaining}` from `AllMargins[0]` fields `Cash_Margin_Available`, `UsedMargin`, `ReamainingMargin`.

## App integration

- `useNaviaData()` (brokers/navia/data.ts) returns AccountData and loads per view: the orders panel calls `AccountData.setView(tab)`, and only that tab's calls run (open: PositionBook, plus TradeBook once a position card is opened for its execution rows; pending: ActivityOrderBook; closed: TradeBook), once on switching tab, then every 10 s while the tab is visible and no refresh is still running. Limits (balance) loads with every refresh because the account card always shows it:
  - open positions from PositionBook (netqty not 0, avg netavgprc, ltp lp)
  - pending orders from ActivityOrderBook, which is an activity log (several rows per order: 'Order Received', 'ORDER PENDING', 'ORDER MODIFIED', 'ORDER TRADED'): rows are grouped by ordno, an order is pending only when none of its rows is traded, rejected, cancelled or expired and one row is pending or modified; the newest such row gives price and cl_ord_id; cancel via CancelOrder; clicking a pending order expands a compact log and an Open chart button (next to Cancel order; the card has no onOpen, so expanding never moves the chart) (PendingItem.log) with one line per event, the first showing the order and the next ones only the fields that changed (price, qty, trigger, type, status)
  - closed trades from TradeBook
  - realized P&L is the sum of rpnl
  - balance is `naviaFunds().available` (AccountData.balance); the account panel shows it as Balance in live mode (`--` until loaded or when Limits fails)
- `naviaChartSym(exch, tsym, token?)`: `RVNL-EQ` on NSE becomes `navia:RVNL-EQ`; on BSE with a PositionBook token `navia:BSE:<tsym>:<token>`, else null: the row is not listed (positions, pending orders and trades; no other provider's data is shown for the broker account).
- `naviaTarget(sym)`: `navia:<SYM>-EQ[:token]` maps to NSE `<SYM>-EQ`.
- `tradeKey(sym)`: uses the live broker from `liveBrokerNow()`.
- `placeLive(ticket)` routes to `placeNavia` when the live broker is Navia.
- Live broker: `useTrading.broker` (picked under Real in the account panel switch popup, default Upstox); `pickBroker` falls back to the other broker when the picked one is not connected. Every connected broker is listed under Real.

## placeNavia mapping

| Ticket                                                                                         | Navia field                                                                                                                                                                                        |
| ---------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| side BUY/SELL                                                                                  | trantype `Buy`/`Sell`                                                                                                                                                                              |
| product I/D                                                                                    | prd `MIS`/`CNC`                                                                                                                                                                                    |
| MARKET                                                                                         | prctyp `MARKET`, prc `0`                                                                                                                                                                           |
| LIMIT                                                                                          | prctyp `LIMIT`, prc = price                                                                                                                                                                        |
| STOP                                                                                           | prctyp `SL_M`, trgprc = price                                                                                                                                                                      |
| fixed                                                                                          | segment `EQ`, ext_remarks `Trading+`                                                                                                                                                               |
| closes a held position (opposite side, qty up to the net qty, same product, from PositionBook) | `IsSquareOff: true`, as the web client sends                                                                                                                                                       |
| any other order                                                                                | GetOrderMargin first (prctyp `Limit`, prc = limit price or ltp); `ordermargin` above `AvailableMargin` throws 'Not enough margin' before PlaceOrder; a failed margin call does not block the order |

A ticket with stop loss or target is rejected (no bracket support).

## Known limits

- Not tested live. The HAR PlaceOrder used `MARKET` and ModifyOrder used `LMT`. `SL_M` is listed in `orarr` of the login reply (MKT, LIMIT, SL_M, SL_L), but no HAR order used it. The HAR closing order (Sell, MARKET) also sent `IsSquareOff: true`; placeNavia now sends it for orders that close a held position (unverified live). Full HAR dumps: temp/web.navia.co.in-api.md (Navia API calls only) and temp/web.navia.co.in-full.md (all hosts), made by scripts/har-to-md.cjs (generic: node scripts/har-to-md.cjs in.har out.md --host=a,b --keys=regex; same secret value = same <REDACTED_n>).
- Holdings have no UI (funds show only as the account panel Balance). The HAR Holdings reply was empty, so its row shape is unverified.
- BSE live orders are unsupported (series suffixes vary).
- `liveRows` and `cancelLive` in TradeWidget are Upstox-only; Navia pending orders show only in the account panel.
- The collection has no candle, quote or WebSocket endpoint; the DataProvider gets candles and live ticks from the web client hosts (see Market data). Quotes are a one-shot socket snapshot (LTP fields 2 price, 7/8 sign and change %), info is the IST session window Mon-Fri 09:15-15:30 (holidays unknown). Unverified in the app (the hosts were probed by hand only).
