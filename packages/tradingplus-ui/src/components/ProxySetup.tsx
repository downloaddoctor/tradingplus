import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { proxyLost } from '@tradingplus/data-adapters'
import batSource from '../../../../scripts/start-tradingplus.bat?raw'
import shSource from '../../../../scripts/start-tradingplus.sh?raw'
import { GHOST_BTN } from './Field'
import { Icon } from './Icon'
import { Modal } from './Modal'
import { ProxyIcon, probeProxy, useProxyState } from './ProxyStatus'

// The proxy window. ProxyGate opens it by itself whenever the proxy link is not connected (never connected, or lost);
// the Data sources dialog and the status icon open it on demand. Layout: status card, then 1 pick your system,
// 2 the steps for it (download the launcher, run it), 3 where to work. The launcher installs Node if missing,
// downloads the proxy from this site, and the proxy opens the website itself.
type Os = 'win' | 'mac' | 'linux' | 'android'

interface Launcher {
  label: string
  name: string
  text: string
  icon: string
}

const LAUNCHERS: Record<Os, Launcher> = {
  win: {
    label: 'Windows',
    name: 'start-tradingplus.bat',
    text: batSource.replace(/\r?\n/g, '\r\n'),
    icon: 'monitor'
  },
  mac: { label: 'macOS', name: 'start-tradingplus.command', text: shSource, icon: 'laptop' },
  linux: { label: 'Linux', name: 'start-tradingplus.sh', text: shSource, icon: 'terminal' },
  android: { label: 'Android', name: 'start-tradingplus.sh', text: shSource, icon: 'smartphone' }
}
const OS_ORDER: Os[] = ['win', 'mac', 'linux', 'android']

export const PROXY_SETUP_EVENT = 'tradingplus:proxy-setup'

// a terminal command with a copy button
type Step = { text: ReactNode; cmd?: string }

const STEPS: Record<Os, Step[]> = {
  win: [
    { text: 'Download the launcher with the button above and put it in an empty folder.' },
    {
      text: (
        <>
          <b className="font-semibold text-fg">Double-click</b> it. A black window opens, which is
          normal. On the first run it installs a private Node.js (no admin rights) and downloads the
          proxy.
        </>
      )
    },
    { text: 'Keep the black window open. The website opens by itself.' }
  ],
  mac: [
    { text: 'Download the launcher with the button above and put it in an empty folder.' },
    {
      text: 'Open Terminal in that folder and allow it to run once:',
      cmd: 'chmod +x start-tradingplus.command'
    },
    {
      text: (
        <>
          <b className="font-semibold text-fg">Double-click</b> the file. Keep its window open; the
          website opens by itself.
        </>
      )
    }
  ],
  linux: [
    { text: 'Download the launcher with the button above and put it in an empty folder.' },
    { text: 'Allow it to run once:', cmd: 'chmod +x start-tradingplus.sh' },
    {
      text: (
        <>
          <b className="font-semibold text-fg">Double-click</b> it (choose Run), or start it from a
          terminal. Keep it open; the website opens by itself.
        </>
      ),
      cmd: './start-tradingplus.sh'
    }
  ],
  android: [
    {
      text: (
        <>
          Install <b className="font-semibold text-fg">Termux</b> from F-Droid (the Play Store build
          is outdated).
        </>
      )
    },
    { text: 'Download the launcher with the button above. It lands in Downloads.' },
    { text: 'Open Termux and install Node.js:', cmd: 'pkg install nodejs' },
    { text: 'Give Termux access to your files (tap Allow):', cmd: 'termux-setup-storage' },
    {
      text: 'Copy the launcher into a charts folder:',
      cmd: 'mkdir -p ~/charts && cp ~/storage/downloads/start-tradingplus.sh ~/charts/'
    },
    {
      text: 'Run it. The website opens by itself; keep Termux running.',
      cmd: 'cd ~/charts && bash start-tradingplus.sh'
    }
  ]
}

function detectOs(): Os {
  const ua = navigator.userAgent
  if (/Android/i.test(ua)) return 'android'
  if (/Windows/i.test(ua)) return 'win'
  if (/Mac/i.test(ua)) return 'mac'
  return 'linux'
}

// the launcher knows where this copy of the app is hosted (with a trailing slash), so it can download the proxy
function withSite(text: string): string {
  const site = location.origin + location.pathname.replace(/[^/]*$/, '')
  return text.replace(/__SITE__/g, () => site)
}

function save(name: string, text: string): void {
  const url = URL.createObjectURL(new Blob([withSite(text)], { type: 'application/octet-stream' }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  URL.revokeObjectURL(url)
}

function Heading({ n, children }: { n: number; children: ReactNode }) {
  return (
    <h3 className={'mb-2 flex items-center gap-2 text-sm font-semibold text-fg'}>
      <span className="flex h-5 w-5 items-center justify-center rounded-full bg-strong text-[11px] text-bg">
        {n}
      </span>
      {children}
    </h3>
  )
}

function Cmd({ text }: { text: string }) {
  const [done, setDone] = useState(false)
  return (
    <div
      className={
        'mt-1.5 flex items-center gap-2 rounded-md border bg-raised py-1 pe-1 ps-2.5 border-border'
      }
    >
      <code
        className={'min-w-0 flex-1 overflow-x-auto whitespace-nowrap font-mono text-[11px] text-fg'}
      >
        {text}
      </code>
      <button
        type="button"
        title="Copy"
        className="icon-btn h-6 w-6 shrink-0"
        onClick={() => {
          void navigator.clipboard?.writeText(text)
          setDone(true)
          window.setTimeout(() => setDone(false), 1200)
        }}
      >
        <Icon
          name={done ? 'check' : 'copy'}
          size={13}
          style={done ? { color: 'var(--color-up)' } : undefined}
        />
      </button>
    </div>
  )
}

// what the user is promised, shown in the proxy window
const PROMISES: { icon: string; title: string; text: string }[] = [
  { icon: 'eye-off', title: 'No logging', text: 'We never log or collect your data.' },
  { icon: 'cloud-off', title: 'No hosting', text: 'Nothing is stored on our side.' },
  { icon: 'key-round', title: 'Keys stay with you', text: 'Logins stay in your browser only.' },
  { icon: 'hard-drive', title: 'Local first', text: 'Works offline after the first run.' }
]

function Promises() {
  return (
    <div className={'grid grid-cols-2 gap-x-4 gap-y-2 rounded-lg border p-3 border-border'}>
      {PROMISES.map((p) => (
        <div key={p.title} className="flex items-start gap-2">
          <Icon name={p.icon} size={14} className="mt-0.5 shrink-0 text-accent" />
          <div className="min-w-0">
            <div className={'text-xs font-semibold text-fg'}>{p.title}</div>
            <div className={'text-[11px] leading-4 text-muted'}>{p.text}</div>
          </div>
        </div>
      ))}
    </div>
  )
}

export function ProxyModal({ onClose }: { onClose: () => void }) {
  const state = useProxyState()
  const up = state.up === true
  const lost = proxyLost()
  const [os, setOs] = useState<Os>(detectOs)
  const l = LAUNCHERS[os]
  return (
    <Modal
      title="Trading+ local proxy"
      growOnly
      onClose={onClose}
      width="w-[460px]"
      align="center"
      z="z-[var(--z-popup)]"
      onOk={onClose}
      okLabel="Close"
    >
      <div className={'flex flex-col gap-5 text-xs max-md:gap-3 text-fg'}>
        <div className={'flex items-center gap-3 rounded-lg border p-3 border-border'}>
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-raised">
            <ProxyIcon state={state} size={22} />
          </span>
          <div className="min-w-0 flex-1">
            <div className={'flex items-center gap-1.5 text-sm font-semibold text-fg'}>
              {up && <Icon name="check" size={14} style={{ color: 'var(--color-up)' }} />}
              {up ? 'Proxy connected' : lost ? 'Proxy disconnected' : 'Proxy not connected'}
            </div>
            <div className={'mt-0.5 text-[11px] text-muted'}>
              {up
                ? 'Market data is flowing through your device. You can close this window.'
                : state.busy
                  ? 'Looking for the proxy on this device...'
                  : (lost ? 'New data will not come. ' : '') +
                    'Trying again in ' +
                    state.left +
                    ' s'}
            </div>
          </div>
          {!up && (
            <button
              type="button"
              className={GHOST_BTN + ' flex !h-8 shrink-0 items-center gap-1.5'}
              disabled={state.busy}
              onClick={() => probeProxy()}
            >
              <Icon name="refresh-cw" size={13} />
              Retry
            </button>
          )}
        </div>

        <p className="text-muted">
          Market data providers block browsers, so every call goes through a small proxy on your
          device. {lost ? 'Start the launcher again; ' : 'Start it once; '}this window closes and
          data flows again by itself.
        </p>

        <div>
          <Heading n={1}>Choose your system</Heading>
          <div className="flex gap-2">
            {OS_ORDER.map((k) => (
              <button
                key={k}
                type="button"
                aria-pressed={os === k}
                onClick={() => setOs(k)}
                className={
                  'flex flex-1 flex-col items-center gap-1 rounded-lg border py-2 text-[11px] font-semibold ' +
                  (os === k
                    ? 'border-accent bg-raised text-fg'
                    : 'border-border hover:bg-hover2 text-muted')
                }
              >
                <Icon name={LAUNCHERS[k].icon} size={16} />
                {LAUNCHERS[k].label}
              </button>
            ))}
          </div>
        </div>

        <div>
          <Heading n={2}>Set up {l.label}</Heading>
          <button
            type="button"
            onClick={() => save(l.name, l.text)}
            className="mb-3 flex h-9 w-full items-center justify-center gap-2 rounded-md bg-strong text-xs font-semibold text-bg hover:bg-fg"
          >
            <Icon name="download" size={14} />
            Download {l.name}
          </button>
          <ol className="space-y-2.5">
            {STEPS[os].map((s, i) => (
              <li key={os + i} className={'flex gap-2 text-xs leading-5 text-muted'}>
                <span
                  className={
                    'mt-px flex h-5 w-5 shrink-0 items-center justify-center rounded-full border font-mono text-[10px] border-border'
                  }
                >
                  {i + 1}
                </span>
                <div className="min-w-0 flex-1">
                  <span>{s.text}</span>
                  {s.cmd && <Cmd text={s.cmd} />}
                </div>
              </li>
            ))}
          </ol>
        </div>

        <div>
          <Heading n={3}>Then use the app</Heading>
          <p className="text-muted">
            Stay on this page and it connects by itself, or open{' '}
            <a href="http://localhost:24730" className="font-semibold text-accent underline">
              localhost:24730
            </a>{' '}
            (24731 if taken; the launcher prints the address). The local copy works offline after
            the first run.
          </p>
        </div>

        <Promises />
      </div>
    </Modal>
  )
}

/** Opens the proxy window by itself whenever the proxy is not connected; closing it hides it until the state changes. */
export function ProxyGate() {
  const { up } = useProxyState()
  const [hidden, setHidden] = useState(false)
  // opened on demand (status icon): shown even while connected
  const [asked, setAsked] = useState(false)
  useEffect(() => {
    setHidden(false)
    if (up) setAsked(false)
  }, [up])
  useEffect(() => {
    const show = () => setAsked(true)
    window.addEventListener(PROXY_SETUP_EVENT, show)
    return () => window.removeEventListener(PROXY_SETUP_EVENT, show)
  }, [])
  if (!asked && (up !== false || hidden)) return null
  return (
    <ProxyModal
      onClose={() => {
        setAsked(false)
        setHidden(true)
      }}
    />
  )
}
