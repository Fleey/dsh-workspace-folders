/**
 * dsh-workspace-folders — browser half.
 *
 * Adds a folder button to the composer tool row (`conversation.input.left`,
 * an official list slot). It shows how many additional directories the
 * current Session's workspace has; clicking it opens a dialog to add, remove,
 * or change the access of those directories. Changes are saved through the
 * Host half's `/api/workspace-folders/*` routes.
 *
 * Directories can be typed or chosen. The chooser is, in order: the Desktop
 * window's preload bridge (`__DSH_DIRECTORY_PICKER__`, the system folder
 * dialog that DSH Desktop and DSH NEXT also use to add workspaces), the
 * Host's native chooser, or an in-app browser over the Host's browse-kind
 * directory picker (ordinary or LAN browsers).
 */

import * as React from 'react'
import { en, NS, zh, type FoldersKey } from './locales.ts'

type FolderAccess = 'read-write' | 'read-only'

interface FolderView {
  readonly path: string
  readonly access: FolderAccess
  readonly source: 'workspace' | 'global'
  readonly exists: boolean
}

interface FolderState {
  readonly workspace: string
  readonly directories: readonly FolderView[]
  readonly sandboxMode: 'read-only' | 'workspace-write' | 'danger-full-access' | null
  readonly autoApproveWrites: boolean
  readonly picker: 'native' | 'browse' | null
}

interface DirectoryEntry {
  readonly name: string
  readonly path: string
  readonly hidden: boolean
}

interface DirectoryListing {
  readonly path: string
  readonly crumbs: readonly DirectoryEntry[]
  readonly entries: readonly DirectoryEntry[]
  readonly truncated: boolean
}

/** Desktop preload bridge name; DSH Desktop's own workspace flow reads the same global. */
const DESKTOP_DIRECTORY_PICKER_GLOBAL = '__DSH_DIRECTORY_PICKER__'

/**
 * The Desktop window's system folder dialog, absent in ordinary browsers.
 * @returns a call opening one dialog, resolving to the chosen path or null.
 */
function desktopDirectoryPicker(): (() => Promise<string | null>) | undefined {
  const bridge = (globalThis as Record<string, unknown>)[DESKTOP_DIRECTORY_PICKER_GLOBAL]
  if (typeof bridge !== 'object' || bridge === null) return undefined
  const pick = (bridge as { pick?: unknown }).pick
  if (typeof pick !== 'function') return undefined
  return () => (pick as () => Promise<string | null>).call(bridge)
}

type Translate = (key: FoldersKey, params?: Record<string, string | number>) => string

interface ControlProps {
  readonly sessionId: string
  readonly t: Translate
  readonly useDocumentPortal: () => React.FC<{ children: React.ReactNode }>
}

/** Minimal Cordis client context surface used here. */
interface ClientContext {
  effect(execute: () => () => void, label?: string): void
  readonly locale: { register(ns: string, dicts: Record<string, Record<string, string>>): () => void }
  readonly slots: {
    inject(name: string, register: () => () => void): void
    register(
      options: {
        name: string
        id: string
        order: number
        locale: string
      },
      component: (props: ControlProps) => React.ReactElement | null,
    ): () => void
  }
}

/** One refused directory, as reported by the save route. */
interface FolderProblem {
  readonly code: 'missing' | 'inside-workspace' | 'duplicate'
  readonly path: string
}

class ApiError extends Error {
  constructor(message: string, readonly details: readonly FolderProblem[], readonly status: number) {
    super(message)
  }
}

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(new URL(`api/workspace-folders/${path}`, document.baseURI), {
    cache: 'no-store',
    credentials: 'same-origin',
    ...init,
  })
  let payload: { ok?: boolean; data?: T; error?: string; details?: FolderProblem[] } | undefined
  try {
    payload = await response.json() as typeof payload
  } catch {
    // response.json() failed: the Host did not answer with this plugin's JSON.
    throw new ApiError(`HTTP ${response.status}`, [], response.status)
  }
  if (!response.ok || payload?.ok !== true) {
    throw new ApiError(payload?.error ?? `HTTP ${response.status}`, payload?.details ?? [], response.status)
  }
  return payload.data as T
}

const postJson = (body: object): RequestInit => ({
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
})

const STYLE = `
.wsf-button{box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;gap:4px;cursor:pointer;border:0;border-radius:8px;background:transparent;color:var(--dsw-alias-label-primary);font:inherit;font-size:14px;line-height:22px;padding:0 14px;height:36px}
.wsf-button:disabled{cursor:not-allowed;opacity:.4}
.wsf-small{padding:0 10px;height:28px;font-size:12px;line-height:18px;border-radius:6px}
.wsf-outline{border:1px solid var(--dsw-alias-border-l3,var(--dsw-alias-border-l2))}
.wsf-button:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover)}
.wsf-primary{background:var(--dsw-alias-button-primary-fill,var(--dsw-alias-label-primary));color:var(--dsw-alias-label-primary-foreground,var(--dsw-alias-bg-base))}
.wsf-primary:hover:not(:disabled){background:var(--dsw-alias-button-primary-hover,var(--dsw-alias-label-secondary))}
.wsf-dialog{box-sizing:border-box;margin:auto;padding:0;width:min(600px,calc(100vw - 48px));max-height:calc(100dvh - 48px);border:1px solid var(--dsw-alias-border-l1);border-radius:16px;background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary);font:inherit;pointer-events:auto}
.wsf-dialog::backdrop{background:var(--dsw-alias-bg-mask-1);backdrop-filter:blur(4px)}
.wsf-panel{padding:22px 24px 24px;display:flex;flex-direction:column;gap:20px}
.wsf-heading{display:flex;align-items:center;justify-content:space-between;gap:8px}
.wsf-heading h2{margin:0;font-size:16px;line-height:24px;font-weight:500}
.wsf-heading .wsf-button{width:28px;padding:0;font-size:18px;color:var(--dsw-alias-label-secondary)}
.wsf-description{margin:12px 0 0;font-size:14px;line-height:22px}
.wsf-button:focus-visible,.wsf-dialog :focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:-2px}
.wsf-body{display:flex;flex-direction:column;gap:12px;max-height:min(60vh,560px);overflow:auto}
.wsf-note{font-size:12px;line-height:18px;color:var(--dsw-alias-label-tertiary)}
.wsf-error{font-size:13px;line-height:20px;overflow-wrap:anywhere;color:var(--dsw-alias-state-error-primary)}
.wsf-error ul{margin:4px 0 0;padding-left:18px}
.wsf-list{display:flex;flex-direction:column;gap:2px;min-width:0;padding:0;margin:0;border:0}
.wsf-row{display:flex;align-items:center;gap:8px;min-height:32px;padding:4px 8px;border-radius:8px}
.wsf-row:hover{background:var(--dsw-alias-interactive-bg-hover)}
.wsf-row{transition:background-color .3s}
.wsf-row.wsf-flash,.wsf-row.wsf-flash:hover{background:color-mix(in srgb,var(--dsw-alias-state-warn-primary) 16%,transparent)}
.wsf-path{flex:1;min-width:0;font-family:ui-monospace,monospace;font-size:12px;color:var(--dsw-alias-label-primary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;direction:rtl;text-align:left}
.wsf-tag{flex:none;font-size:11px;line-height:18px;padding:0 6px;border-radius:999px;color:var(--dsw-alias-label-secondary);border:0.5px solid var(--dsw-alias-border-l2)}
.wsf-tag.wsf-warn{color:var(--dsw-alias-state-warn-primary)}
.wsf-access{flex:none;display:inline-flex;border:0.5px solid var(--dsw-alias-border-l2);border-radius:8px;overflow:hidden}
.wsf-access button{border:none;background:transparent;padding:2px 8px;font-size:12px;line-height:18px;cursor:pointer;color:var(--dsw-alias-label-secondary)}
.wsf-access button[aria-pressed="true"]{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary);font-weight:600}
.wsf-remove{flex:none;border:none;background:transparent;cursor:pointer;width:24px;height:24px;border-radius:8px;color:var(--dsw-alias-label-tertiary);font-size:16px;line-height:24px}
.wsf-remove:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}
.wsf-add{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
.wsf-add input{flex:1 1 160px;min-width:0;height:34px;padding:0 8px;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;background:var(--dsw-alias-bg-layer-1);font:inherit;font-size:14px;color:var(--dsw-alias-label-primary)}
.wsf-add input::placeholder{color:var(--dsw-alias-label-tertiary)}
.wsf-add > button{flex:none;white-space:nowrap}
.wsf-empty{font-size:13px;color:var(--dsw-alias-label-tertiary);padding:4px 8px}
.wsf-footer{display:flex;justify-content:flex-end;gap:8px}
.wsf-browser{display:flex;flex:none;flex-direction:column;border:0.5px solid var(--dsw-alias-border-l2);border-radius:8px;overflow:hidden}
.wsf-crumbs{display:flex;flex-wrap:wrap;align-items:center;gap:2px;padding:6px 8px;border-bottom:0.5px solid var(--dsw-alias-border-l2);font-family:ui-monospace,monospace;font-size:12px;color:var(--dsw-alias-label-tertiary)}
.wsf-crumbs button{border:none;background:transparent;padding:1px 4px;border-radius:4px;cursor:pointer;font:inherit;overflow-wrap:anywhere;color:var(--dsw-alias-label-secondary)}
.wsf-crumbs button:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}
.wsf-crumbs button[aria-current="location"]{color:var(--dsw-alias-label-primary);font-weight:600}
.wsf-entries{display:flex;flex-direction:column;max-height:220px;min-height:64px;overflow:auto;padding:4px}
.wsf-entry{display:flex;align-items:center;gap:8px;width:100%;border:none;background:transparent;text-align:left;padding:4px 8px;border-radius:8px;cursor:pointer;font-size:13px;line-height:20px;color:var(--dsw-alias-label-primary);overflow-wrap:anywhere}
.wsf-entry:hover{background:var(--dsw-alias-interactive-bg-hover)}
.wsf-entry.wsf-dim{color:var(--dsw-alias-label-tertiary)}
.wsf-entry svg{flex:none;color:var(--dsw-alias-label-tertiary)}
.wsf-browser-footer{display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding:6px 8px;border-top:0.5px solid var(--dsw-alias-border-l2)}
.wsf-browser-footer > button{flex:none;white-space:nowrap}
.wsf-hidden-toggle{display:flex;align-items:center;gap:6px;margin-right:auto;font-size:12px;color:var(--dsw-alias-label-secondary);cursor:pointer}
@media (pointer:coarse){.wsf-add input{font-size:16px}}
@media (max-width:480px){.wsf-dialog{width:calc(100vw - 24px)}.wsf-panel{padding:16px;gap:12px}.wsf-row{flex-wrap:wrap}.wsf-path{flex-basis:100%}.wsf-add input{flex-basis:100%}}
`

function Button({ variant, size, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant: 'outline' | 'primary' | 'ghost'
  size?: 'sm'
}): React.ReactElement {
  return <button type="button" className={`wsf-button wsf-${variant}${size === 'sm' ? ' wsf-small' : ''}`} {...props} />
}

/** A path label truncated at its start; `bdi` keeps separators in reading order inside the RTL ellipsis box. */
function PathText({ path }: { path: string }): React.ReactElement {
  return <span className="wsf-path" title={path}><bdi dir="ltr">{path}</bdi></span>
}

function FolderIcon(): React.ReactElement {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" aria-hidden="true">
      <path d="M2 4.5A1.5 1.5 0 0 1 3.5 3h2.6l1.4 1.5h5A1.5 1.5 0 0 1 14 6v5.5a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 2 11.5z" />
      <path d="M8 7v4M6 9h4" />
    </svg>
  )
}

function PlainFolderIcon(): React.ReactElement {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" aria-hidden="true">
      <path d="M2 4.5A1.5 1.5 0 0 1 3.5 3h2.6l1.4 1.5h5A1.5 1.5 0 0 1 14 6v5.5a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 2 11.5z" />
    </svg>
  )
}

/**
 * In-app folder browser over the Host's browse-kind directory picker: one level
 * at a time, starting beside the workspace.
 */
function FolderBrowser({ sessionId, busy, onPick, onCancel, t }: {
  sessionId: string
  busy: boolean
  onPick: (path: string) => void
  onCancel: () => void
  t: Translate
}): React.ReactElement {
  const [listing, setListing] = React.useState<DirectoryListing>()
  const [target, setTarget] = React.useState<string>()
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string>()
  const [showHidden, setShowHidden] = React.useState(false)

  React.useEffect(() => {
    const controller = new AbortController()
    setLoading(true)
    setError(undefined)
    const query = target === undefined ? `sessionId=${encodeURIComponent(sessionId)}` : `path=${encodeURIComponent(target)}`
    api<DirectoryListing>(`browse?${query}`, { signal: controller.signal }).then(
      (next) => { setListing(next); setLoading(false) },
      (cause: unknown) => {
        if (controller.signal.aborted) return
        setError(cause instanceof Error ? cause.message : String(cause))
        setLoading(false)
      },
    )
    return () => controller.abort()
  }, [sessionId, target])

  const entries = listing?.entries.filter(entry => showHidden || !entry.hidden) ?? []
  return (
    <div className="wsf-browser" inert={busy}>
      <div className="wsf-crumbs">
        {listing?.crumbs.map((crumb, index) => (
          <React.Fragment key={crumb.path}>
            {index > 1 && <span aria-hidden="true">/</span>}
            <button
              type="button"
              aria-current={crumb.path === listing.path ? 'location' : undefined}
              onClick={() => setTarget(crumb.path)}
            >
              {crumb.name}
            </button>
          </React.Fragment>
        ))}
      </div>
      <div className="wsf-entries" aria-busy={loading}>
        {loading && <div className="wsf-empty">{t('loading')}</div>}
        {!loading && error !== undefined && <div className="wsf-error" role="alert">{t('browseFailed', { message: error })}</div>}
        {!loading && error === undefined && entries.length === 0 && <div className="wsf-empty">{t('noSubfolders')}</div>}
        {!loading && error === undefined && entries.map(entry => (
          <button
            type="button"
            key={entry.path}
            className={entry.hidden ? 'wsf-entry wsf-dim' : 'wsf-entry'}
            title={entry.path}
            onClick={() => setTarget(entry.path)}
          >
            <PlainFolderIcon />
            {entry.name}
          </button>
        ))}
        {!loading && listing?.truncated === true && <div className="wsf-note">{t('truncated')}</div>}
      </div>
      <div className="wsf-browser-footer">
        <label className="wsf-hidden-toggle">
          <input type="checkbox" checked={showHidden} onChange={event => setShowHidden(event.currentTarget.checked)} />
          {t('showHidden')}
        </label>
        <Button variant="outline" size="sm" onClick={onCancel}>{t('cancel')}</Button>
        <Button
          variant="primary"
          size="sm"
          disabled={listing === undefined || loading || error !== undefined}
          onClick={() => { if (listing !== undefined) onPick(listing.path) }}
        >
          {t('useFolder')}
        </Button>
      </div>
    </div>
  )
}

const PROBLEM_KEYS = {
  'missing': 'problemMissing',
  'inside-workspace': 'problemInside',
  'duplicate': 'problemDuplicate',
} as const satisfies Record<FolderProblem['code'], FoldersKey>

/** How long a duplicate's existing row stays highlighted. */
const FLASH_MS = 1600

function loadState(sessionId: string, signal?: AbortSignal): Promise<FolderState> {
  return api<FolderState>(`state?sessionId=${encodeURIComponent(sessionId)}`, signal === undefined ? undefined : { signal })
}

function AccessToggle({ value, onChange, t }: {
  value: FolderAccess
  onChange: (next: FolderAccess) => void
  t: Translate
}): React.ReactElement {
  return (
    <span className="wsf-access" role="group">
      <button type="button" aria-pressed={value === 'read-write'} onClick={() => onChange('read-write')}>{t('readWrite')}</button>
      <button type="button" aria-pressed={value === 'read-only'} onClick={() => onChange('read-only')}>{t('readOnly')}</button>
    </span>
  )
}

/** A native modal owns the focus trap and Escape handling in the application's document. */
function FoldersModal({ t, busy, onClose, onSave, children }: {
  t: Translate
  busy: boolean
  onClose: () => void
  onSave?: () => void
  children: React.ReactNode
}): React.ReactElement {
  const dialog = React.useRef<HTMLDialogElement>(null)
  const titleId = React.useId()
  const descriptionId = React.useId()
  React.useLayoutEffect(() => {
    const element = dialog.current!
    const previous = element.ownerDocument.activeElement
    element.showModal()
    element.querySelector<HTMLInputElement>('.wsf-add input')?.focus()
    return () => {
      // The Portal may have already detached the dialog from its document.
      element.close()
      if (previous?.isConnected && 'focus' in previous && typeof previous.focus === 'function') previous.focus()
    }
  }, [])

  return (
    <dialog
      ref={dialog}
      className="wsf-dialog"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
      onCancel={event => { event.preventDefault(); if (!busy) onClose() }}
      onClick={event => { if (event.target === event.currentTarget && !busy) onClose() }}
      onKeyDown={event => event.stopPropagation()}
    >
      <div className="wsf-panel">
        <header>
          <div className="wsf-heading">
            <h2 id={titleId}>{t('title')}</h2>
            <Button variant="ghost" size="sm" aria-label={t('close')} onClick={onClose} disabled={busy}>×</Button>
          </div>
          <p className="wsf-description" id={descriptionId}>{t('description')}</p>
        </header>
        {children}
        <div className="wsf-footer">
          <Button variant="outline" onClick={onClose} disabled={busy}>{t(onSave ? 'cancel' : 'close')}</Button>
          {onSave && <Button variant="primary" onClick={onSave} disabled={busy}>{busy ? t('saving') : t('save')}</Button>}
        </div>
      </div>
    </dialog>
  )
}

function FoldersDialog({ sessionId, state, onClose, onSaved, t }: {
  sessionId: string
  state: FolderState
  onClose: () => void
  onSaved: (state: FolderState) => void
  t: Translate
}): React.ReactElement {
  const own = state.directories.filter(folder => folder.source === 'workspace')
  const inherited = state.directories.filter(folder => folder.source === 'global')
  const [draft, setDraft] = React.useState<FolderView[]>(own)
  const [input, setInput] = React.useState('')
  const [busy, setBusy] = React.useState(false)
  const [failure, setFailure] = React.useState<{ message: string; details: readonly FolderProblem[] }>()
  const [browsing, setBrowsing] = React.useState(false)
  const desktopPick = React.useMemo(desktopDirectoryPicker, [])
  const chooser = desktopPick !== undefined ? 'desktop' : state.picker

  /** Why the last add was refused; cleared when the input or the list changes. */
  const [refusal, setRefusal] = React.useState<FolderProblem>()
  /** Listed row that a refused duplicate points at, highlighted briefly. */
  const [flash, setFlash] = React.useState<string>()
  React.useEffect(() => {
    if (flash === undefined) return
    const timer = setTimeout(() => setFlash(undefined), FLASH_MS)
    return () => clearTimeout(timer)
  }, [flash])

  /**
   * Resolve one typed or picked path on the Host and refuse it when it is
   * missing, inside the workspace, or the same directory as a listed row.
   * @returns the canonical path to add, or undefined after recording the refusal.
   */
  const check = async (raw: string): Promise<string | undefined> => {
    const typed = raw.trim()
    const query = `sessionId=${encodeURIComponent(sessionId)}&path=${encodeURIComponent(typed)}`
    const result = await api<{ path?: string; problem?: FolderProblem }>(`resolve?${query}`)
    if (result.problem !== undefined) {
      setRefusal(result.problem)
      return undefined
    }
    const path = result.path as string
    if (draft.some(row => row.path === path) || inherited.some(row => row.path === path)) {
      setRefusal({ code: 'duplicate', path })
      setFlash(path)
      return undefined
    }
    return path
  }

  const add = (raw: string): Promise<void> => {
    if (raw.trim() === '') return Promise.resolve()
    return run(async () => {
      const path = await check(raw)
      if (path === undefined) return
      setDraft(rows => [...rows, { path, access: 'read-write', source: 'workspace', exists: true }])
      setInput('')
    })
  }

  const run = async (operation: () => Promise<void>): Promise<void> => {
    setBusy(true)
    setFailure(undefined)
    setRefusal(undefined)
    try {
      await operation()
    } catch (cause) {
      setFailure({
        message: cause instanceof Error ? cause.message : String(cause),
        details: cause instanceof ApiError ? cause.details : [],
      })
    } finally {
      setBusy(false)
    }
  }

  const choose = (): Promise<void> => {
    if (chooser === 'browse') {
      setBrowsing(open => !open)
      return Promise.resolve()
    }
    return run(async () => {
      const path = desktopPick !== undefined
        ? await desktopPick()
        : (await api<{ path: string | null }>('pick', postJson({}))).path
      if (path !== null) await add(path)
    })
  }

  const save = (): Promise<void> => run(async () => {
    let pending: readonly { path: string; access: FolderAccess }[] = draft
    if (input.trim() !== '') {
      const path = await check(input)
      if (path === undefined) return
      pending = [...draft, { path, access: 'read-write' }]
    }
    const next = await api<FolderState>('save', postJson({
      sessionId,
      workspace: state.workspace,
      directories: pending.map(({ path, access }) => ({ path, access })),
    }))
    onSaved(next)
  })

  const note = state.sandboxMode === 'read-only'
    ? t('readOnlyMode')
    : state.sandboxMode === 'workspace-write'
      ? state.autoApproveWrites ? t('autoApprove') : t('noAutoApprove')
      : undefined

  return (
    <FoldersModal t={t} busy={busy} onClose={onClose} onSave={() => void save()}>
      <div className="wsf-body" aria-busy={busy}>
        <fieldset className="wsf-list" disabled={busy}>
          <div className="wsf-row">
            <PathText path={state.workspace} />
            <span className="wsf-tag">{t('primary')}</span>
          </div>
          {inherited.map(folder => (
            <div className={folder.path === flash ? 'wsf-row wsf-flash' : 'wsf-row'} key={`global:${folder.path}`}>
              <PathText path={folder.path} />
              {!folder.exists && <span className="wsf-tag wsf-warn">{t('missing')}</span>}
              <span className="wsf-tag">{folder.access === 'read-write' ? t('readWrite') : t('readOnly')}</span>
              <span className="wsf-tag">{t('global')}</span>
            </div>
          ))}
          {draft.map(folder => (
            <div className={folder.path === flash ? 'wsf-row wsf-flash' : 'wsf-row'} key={folder.path}>
              <PathText path={folder.path} />
              {!folder.exists && <span className="wsf-tag wsf-warn">{t('missing')}</span>}
              <AccessToggle
                value={folder.access}
                t={t}
                onChange={access => setDraft(rows => rows.map(row => row.path === folder.path ? { ...row, access } : row))}
              />
              <button
                type="button"
                className="wsf-remove"
                aria-label={t('remove', { path: folder.path })}
                title={t('remove', { path: folder.path })}
                onClick={() => { setRefusal(undefined); setDraft(rows => rows.filter(row => row.path !== folder.path)) }}
              >
                ×
              </button>
            </div>
          ))}
          {draft.length === 0 && inherited.length === 0 && <div className="wsf-empty">{t('empty')}</div>}
        </fieldset>
        <div className="wsf-add">
          <input
            value={input}
            readOnly={busy}
            placeholder={t('placeholder')}
            aria-label={t('placeholder')}
            spellCheck={false}
            onChange={(event) => { setRefusal(undefined); setInput(event.currentTarget.value) }}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.nativeEvent.isComposing && !busy) {
                event.preventDefault()
                void add(input)
              }
            }}
          />
          <Button variant="outline" onClick={() => void add(input)} disabled={busy || input.trim() === ''}>{t('add')}</Button>
          {chooser !== null && (
            <Button variant="outline" onClick={() => void choose()} disabled={busy} aria-expanded={chooser === 'browse' ? browsing : undefined}>
              {t('choose')}
            </Button>
          )}
        </div>
        {browsing && (
          <FolderBrowser
            sessionId={sessionId}
            busy={busy}
            t={t}
            onCancel={() => setBrowsing(false)}
            onPick={(path) => { setBrowsing(false); void add(path) }}
          />
        )}
        {refusal !== undefined && (
          <div className="wsf-error" role="alert">{t(PROBLEM_KEYS[refusal.code], { path: refusal.path })}</div>
        )}
        {note !== undefined && <div className="wsf-note">{note}</div>}
        {failure !== undefined && (
          <div className="wsf-error" role="alert">
            {failure.details.length > 0 ? t('invalid') : t('error', { message: failure.message })}
            {failure.details.length > 0 && (
              <ul>
                {failure.details.map(detail => (
                  <li key={`${detail.code}:${detail.path}`}>
                    {t(PROBLEM_KEYS[detail.code], { path: detail.path })}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    </FoldersModal>
  )
}

function FoldersControl({ sessionId, t, useDocumentPortal }: ControlProps): React.ReactElement | null {
  const Portal = useDocumentPortal()
  const [state, setState] = React.useState<FolderState | 'unavailable' | 'retry'>()
  const [dialog, setDialog] = React.useState<'closed' | 'loading' | 'open' | { error: string }>('closed')
  React.useEffect(() => {
    const controller = new AbortController()
    loadState(sessionId, controller.signal).then(setState, (cause: unknown) => {
      if (controller.signal.aborted) return
      setState(cause instanceof ApiError && cause.status === 404 ? 'unavailable' : 'retry')
    })
    return () => controller.abort()
  }, [sessionId])
  // Sessions without a workspace directory have nothing to extend.
  if (state === 'unavailable') return null
  const count = typeof state === 'object' ? state.directories.length : 0
  // The workspace's primary directory can change during the session. Never
  // offer to overwrite a cached list when the latest state failed to load.
  const openDialog = (): void => {
    if (dialog !== 'closed') return
    setDialog('loading')
    loadState(sessionId).then(
      next => { setState(next); setDialog('open') },
      (cause: unknown) => setDialog({ error: cause instanceof Error ? cause.message : String(cause) }),
    )
  }
  const close = (): void => setDialog('closed')
  const open = dialog === 'open' || typeof dialog === 'object'
  return (
    <>
      <style>{STYLE}</style>
      <Button
        variant="ghost"
        size="sm"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-busy={dialog === 'loading'}
        aria-label={t('button')}
        title={t('button')}
        disabled={state === undefined}
        onClick={openDialog}
      >
        <FolderIcon />
        {count > 0 ? t('count', { count }) : null}
      </Button>
      {open && (
        <Portal>
          {typeof dialog === 'object' ? (
            <FoldersModal t={t} busy={false} onClose={close}>
              <div className="wsf-error" role="alert">{t('error', { message: dialog.error })}</div>
            </FoldersModal>
          ) : typeof state === 'object' && (
            <FoldersDialog
              sessionId={sessionId}
              state={state}
              t={t}
              onClose={close}
              onSaved={(next) => { setState(next); close() }}
            />
          )}
        </Portal>
      )}
    </>
  )
}

/** Client services this bundle needs. */
export const inject = ['slots', 'locale']

/**
 * Register copy and the composer control. Key the control by session so that
 * late requests from another session cannot reopen or populate this dialog.
 * @param ctx - browser plugin context.
 */
export function apply(ctx: ClientContext): void {
  ctx.effect(() => ctx.locale.register(NS, { en, zh }), 'workspace-folders: copy')
  ctx.slots.inject('conversation.input.left', () => ctx.slots.register({
    name: 'conversation.input.left',
    id: 'dsh-workspace-folders.control',
    order: 900,
    locale: NS,
  }, props => <FoldersControl key={props.sessionId} {...props} />))
}
