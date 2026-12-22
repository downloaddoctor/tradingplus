import { GHOST_BTN } from './Field'
import { revealTheme } from '../theme/themeReveal'
import { useStore } from '../state/store'
import {
  ACCENT_TEMPLATES,
  EDITOR_TEMPLATES,
  SYN_KEYS,
  SYN_LABELS,
  BUILT_IN,
  currentAccent,
  currentEditor,
  currentSurface,
  FONT_TEMPLATES,
  EDITOR_FONTS
} from '../state/themeStyle'
import type { SynKey, Surface } from '../state/themeStyle'
import { Color, Row, section } from './canvasSettingsParts'

// Theme and Editor pages of the settings dialog; their changes apply at once (no Ok draft).
export function ThemePage({ onModeChange }: { onModeChange: () => void }) {
  const theme = useStore((s) => s.theme)
  const accentStyle = useStore((s) => s.accentStyle)
  const fontId = useStore((s) => s.fontId)
  return (
    <>
      <div className={section + ' !mt-2'}>Mode</div>
      <Row name="Appearance">
        {(['dark', 'light'] as const).map((t) => (
          <button
            key={t}
            type="button"
            onClick={(e) => {
              const apply = () => {
                onModeChange()
                useStore.getState().setTheme(t)
              }
              if (t === theme) apply()
              else revealTheme(e.currentTarget, apply)
            }}
            className={GHOST_BTN + (theme === t ? ' !border-accent text-strong' : '')}
          >
            {t === 'dark' ? 'Dark' : 'Light'}
          </button>
        ))}
      </Row>
      <div className={section}>Accent and background templates</div>
      <div className="grid grid-cols-3 gap-2 max-md:grid-cols-2">
        {ACCENT_TEMPLATES.map((tp) => {
          const on =
            (tp.style === null && accentStyle === null) ||
            (tp.style !== null && accentStyle?.accent === tp.style.accent)
          const surf = tp.style?.[theme]
          return (
            <button
              key={tp.id}
              type="button"
              onClick={(e) => {
                const apply = () => useStore.getState().setAccentStyle(tp.style)
                if (on) apply()
                else revealTheme(e.currentTarget, apply)
              }}
              className={
                'flex items-center gap-2 rounded-md border px-3 py-2 text-start text-sm text-fg hover:bg-border ' +
                (on ? 'border-accent' : 'border-border')
              }
            >
              <span
                className="flex h-4 w-6 shrink-0 overflow-hidden rounded-sm border border-border2"
                title={tp.name}
              >
                <span
                  className="h-full w-1/2"
                  style={{ background: surf?.bg ?? BUILT_IN[theme].bg }}
                />
                <span
                  className="h-full w-1/2"
                  style={{ background: tp.style?.accent ?? BUILT_IN[theme].accent }}
                />
              </span>
              {tp.name}
            </button>
          )
        })}
      </div>
      <div className={section}>Custom accent and background</div>
      <Row name="Accent">
        <Color
          value={accentStyle?.accent ?? currentAccent(theme).accent}
          onChange={(v) => {
            const b = accentStyle ?? currentAccent(theme)
            useStore.getState().setAccentStyle({ ...b, accent: v.slice(0, 7) })
          }}
        />
      </Row>
      {(
        [
          ['bg', 'Background'],
          ['raised', 'Raised surface'],
          ['border', 'Border'],
          ['hover', 'Hover']
        ] as [keyof Surface, string][]
      ).map(([k, name]) => (
        <Row key={k} name={name}>
          <Color
            value={(accentStyle?.[theme] ?? currentSurface())[k]}
            onChange={(v) => {
              const b = accentStyle ?? currentAccent(theme)
              const s = { ...(b[theme] ?? currentSurface()), [k]: v.slice(0, 7) }
              useStore.getState().setAccentStyle({ ...b, [theme]: s })
            }}
          />
        </Row>
      ))}
      <div className={section}>Font</div>
      <div className="grid grid-cols-2 gap-2 max-md:grid-cols-1">
        {FONT_TEMPLATES.map((f) => (
          <button
            key={f.id}
            type="button"
            onClick={() => useStore.getState().setFont(f.id)}
            className={
              'flex flex-col rounded-md border px-3 py-2 text-start text-fg hover:bg-border ' +
              (fontId === f.id ? 'border-accent' : 'border-border')
            }
          >
            <span
              className="text-sm font-semibold"
              style={{
                fontFamily: f.family ? "'" + f.family + "', sans-serif" : 'system-ui'
              }}
            >
              {f.name} 1234.56
            </span>
            <span className="text-[11px] text-fg2">{f.note}</span>
          </button>
        ))}
      </div>
    </>
  )
}

export function EditorPage() {
  const theme = useStore((s) => s.theme)
  const editorStyle = useStore((s) => s.editorStyle)
  const editorFontId = useStore((s) => s.editorFontId)
  return (
    <>
      <div className={section + ' !mt-2'}>Editor font</div>
      <div className="grid grid-cols-2 gap-2 max-md:grid-cols-1">
        {EDITOR_FONTS.map((f) => (
          <button
            key={f.id}
            type="button"
            onClick={() => useStore.getState().setEditorFont(f.id)}
            className={
              'flex flex-col rounded-md border px-3 py-2 text-start text-fg hover:bg-border ' +
              (editorFontId === f.id ? 'border-accent' : 'border-border')
            }
          >
            <span
              className="text-sm font-semibold"
              style={{
                fontFamily: f.family ? "'" + f.family + "', monospace" : 'ui-monospace, monospace'
              }}
            >
              {f.name} =&gt; !=
            </span>
            <span className="text-[11px] text-fg2">{f.note}</span>
          </button>
        ))}
      </div>
      <div className={section}>Editor templates</div>
      <div className="grid grid-cols-3 gap-2 max-md:grid-cols-2">
        {EDITOR_TEMPLATES.map((tp) => {
          const on =
            (tp.style === null && editorStyle === null) ||
            (tp.style !== null && editorStyle?.kw === tp.style.kw)
          return (
            <button
              key={tp.id}
              type="button"
              onClick={(e) => {
                const apply = () => useStore.getState().setEditorStyle(tp.style)
                if (on) apply()
                else revealTheme(e.currentTarget, apply)
              }}
              className={
                'flex items-center gap-2 rounded-md border px-3 py-2 text-start text-sm text-fg hover:bg-border ' +
                (on ? 'border-accent' : 'border-border')
              }
            >
              <span className="flex h-4 w-6 shrink-0 overflow-hidden rounded-sm">
                {(['kw', 'str', 'fn'] as SynKey[]).map((k) => (
                  <span
                    key={k}
                    className="h-full w-1/3"
                    style={{
                      background: tp.style ? tp.style[k] : BUILT_IN[theme].syn[k]
                    }}
                  />
                ))}
              </span>
              {tp.name}
            </button>
          )
        })}
      </div>
      <div className={section}>Custom editor colours</div>
      {SYN_KEYS.map((k: SynKey) => (
        <Row key={k} name={SYN_LABELS[k]}>
          <Color
            value={(editorStyle ?? currentEditor())[k]}
            onChange={(v) => {
              const b = editorStyle ?? currentEditor()
              useStore.getState().setEditorStyle({ ...b, [k]: v.slice(0, 7) })
            }}
          />
        </Row>
      ))}
    </>
  )
}
