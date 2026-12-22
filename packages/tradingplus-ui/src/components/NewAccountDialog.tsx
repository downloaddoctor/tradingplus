import { Icon } from './Icon'
import { Modal } from './Modal'
import { ProviderIcon } from './ProviderIcon'
import { listBrokers } from '@tradingplus/data-adapters'

export type NewBroker = string

const CARD =
  'flex w-full items-center gap-3 rounded-lg border border-border px-3 py-2.5 text-start hover:border-accent hover:bg-hover2'

function Card(p: { icon: React.ReactNode; title: string; text: string; onClick: () => void }) {
  return (
    <button type="button" onClick={p.onClick} className={CARD}>
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-raised text-fg">
        {p.icon}
      </span>
      <span className="min-w-0 flex-1 leading-tight">
        <span className="block text-sm font-semibold text-strong">{p.title}</span>
        <span className="block truncate text-[11px] text-muted">{p.text}</span>
      </span>
      <Icon name="chevron-right" size={14} className="shrink-0 text-muted" />
    </button>
  )
}

const Label = ({ children }: { children: string }) => (
  <div className="px-1 pb-1.5 pt-3 text-[10px] font-semibold uppercase tracking-wide text-muted first:pt-0">
    {children}
  </div>
)

/** 'New account': practice with a demo, bring past orders, or log in to a broker (each broker has its own login popup). */
export function NewAccountDialog(p: {
  onClose: () => void
  onDemo: () => void
  onImport: () => void
  onBroker: (id: NewBroker) => void
}) {
  return (
    <Modal title="New account" onClose={p.onClose} width="w-[26rem]" align="center">
      <Label>Practice</Label>
      <Card
        icon={<Icon name="circle-dollar-sign" size={18} />}
        title="Demo account"
        text="Virtual money, your own starting capital"
        onClick={p.onDemo}
      />
      <Label>Real accounts</Label>
      <div className="flex flex-col gap-2">
        {listBrokers().map((b) => (
          <Card
            key={b.id}
            icon={<ProviderIcon id={b.id} name={b.name} size={36} />}
            title={b.name}
            text="Log in to see balance, positions and orders"
            onClick={() => p.onBroker(b.id)}
          />
        ))}
      </div>
      <Label>Past trades</Label>
      <Card
        icon={<Icon name="upload" size={18} />}
        title="Imported orders"
        text="Read-only report from a CSV or contract note"
        onClick={p.onImport}
      />
    </Modal>
  )
}
