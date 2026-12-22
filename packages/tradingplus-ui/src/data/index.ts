// THE persistence layer. UI and stores never touch localStorage, sessionStorage or indexedDB directly.
//   local — sync small settings (localStorage), cached, events, optional debounce
//   kv — async larger data (IndexedDB), batched, coalesced, cross-tab live
//   session — per-tab flags
//   bus — change / saved / error events of both
export { bus } from './events'
export { local, session } from './local'
export { kv } from './kv'
export { tabShown, visibleInterval } from './visible'
