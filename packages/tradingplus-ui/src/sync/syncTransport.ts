// Wire state of device sync: the hub connection flags and the single send path (WebSocket, or POST when the REST fallback is up).
// sync.ts owns the link keys and passes them in; this module knows nothing about stores or sections.

// the open WebSocket to the hub; null while the REST fallback is in use
let socket: WebSocket | null = null
// true only while the REST fallback is connected: otherwise nothing is posted
let rest = false

export const usingRest = (): boolean => rest
export const setSocket = (ws: WebSocket | null): void => {
  socket = ws
}
export const getSocket = (): WebSocket | null => socket
export const setRest = (on: boolean): void => {
  rest = on
}

export function sendText(text: string): void {
  if (socket?.readyState === WebSocket.OPEN) return socket.send(text)
  if (!rest) return
  void fetch('/sync/send', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: text
  }).catch(() => undefined)
}
