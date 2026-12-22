import { Component, type ErrorInfo, type ReactNode } from 'react'

interface Props {
  children: ReactNode
}
interface State {
  error: Error | null
}

/** Last-resort boundary: a render crash shows a recovery screen instead of a blank page. */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null }

  static getDerivedStateFromError(error: Error): State {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('render crash:', error, info.componentStack)
  }

  render(): ReactNode {
    const { error } = this.state
    if (!error) return this.props.children
    return (
      <div
        role="alert"
        className="fixed inset-0 flex flex-col items-center justify-center gap-3 bg-bg p-6 text-center text-fg"
      >
        <div className="text-base font-semibold">Something went wrong</div>
        <div className="max-w-md break-words text-sm text-muted">{error.message}</div>
        <div className="flex gap-2">
          <button
            type="button"
            className="h-9 rounded-md border border-border px-4 text-sm hover:bg-hover2"
            onClick={() => this.setState({ error: null })}
          >
            Try again
          </button>
          <button
            type="button"
            className="h-9 rounded-md border border-border px-4 text-sm hover:bg-hover2"
            onClick={() => window.location.reload()}
          >
            Reload
          </button>
        </div>
      </div>
    )
  }
}
