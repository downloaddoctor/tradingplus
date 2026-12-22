// Window events that open lazy views. They live here so the rail and the phone nav can fire them without importing the view itself (which would pull it into the first chunk).
export const SHORTCUTS_EVENT = 'tradingplus:shortcuts'
export const SYNC_EVENT = 'tradingplus:sync'
