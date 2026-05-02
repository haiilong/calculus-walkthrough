// URL hash + localStorage persistence so the tutor remembers state across
// reloads, supports bookmark/share, and offers a "Recent:" history per tab.
//
// Hash format (URL fragment):
//   #diff=<encoded-input>
//   #int=<encoded-input>[&from=<lower>&to=<upper>]
//   #impl=<encoded-equation>
//   #rules        (the reference tab)
//
// We use encodeURIComponent so the input survives `+`, `^`, parentheses, etc.

export type Tab = 'diff' | 'int' | 'implicit' | 'rules'

export interface AppState {
  tab: Tab
  diffInput: string
  intInput: string
  intDefinite: boolean
  intLower: string
  intUpper: string
  implInput: string
}

export function readHash(): Partial<AppState> | null {
  if (typeof window === 'undefined') return null
  const hash = window.location.hash.replace(/^#/, '')
  if (!hash) return null

  // Format is "<tab>" (rules) or "<tab>=<input>" optionally followed by
  // "&from=<lower>&to=<upper>".
  const eq = hash.indexOf('=')
  const head = eq === -1 ? hash : hash.slice(0, eq)
  const rest = eq === -1 ? '' : hash.slice(eq + 1)
  const ampIdx = rest.indexOf('&')
  const inputPart = ampIdx === -1 ? rest : rest.slice(0, ampIdx)
  const tailParams = new URLSearchParams(ampIdx === -1 ? '' : rest.slice(ampIdx + 1))
  const decoded = inputPart ? decodeURIComponent(inputPart) : ''

  switch (head) {
    case 'diff':
      return { tab: 'diff', diffInput: decoded }
    case 'int': {
      const lower = tailParams.get('from')
      const upper = tailParams.get('to')
      const out: Partial<AppState> = { tab: 'int', intInput: decoded }
      if (lower !== null && upper !== null) {
        out.intDefinite = true
        out.intLower = lower
        out.intUpper = upper
      }
      return out
    }
    case 'implicit':
    case 'impl':
      return { tab: 'implicit', implInput: decoded }
    case 'rules':
      return { tab: 'rules' }
    default:
      return null
  }
}

export function writeHash(s: AppState): void {
  if (typeof window === 'undefined') return
  let hash = ''
  if (s.tab === 'diff') {
    hash = `diff=${encodeURIComponent(s.diffInput)}`
  } else if (s.tab === 'int') {
    hash = `int=${encodeURIComponent(s.intInput)}`
    if (s.intDefinite) {
      hash += `&from=${encodeURIComponent(s.intLower)}&to=${encodeURIComponent(s.intUpper)}`
    }
  } else if (s.tab === 'implicit') {
    hash = `impl=${encodeURIComponent(s.implInput)}`
  } else if (s.tab === 'rules') {
    hash = 'rules'
  }
  // Replace state without polluting the back button on every keystroke.
  history.replaceState(null, '', `#${hash}`)
}

// ─── Recent history (localStorage) ────────────────────────────────────
const HISTORY_KEYS: Record<Exclude<Tab, 'rules'>, string> = {
  diff: 'calc-walkthrough.history.diff',
  int: 'calc-walkthrough.history.int',
  implicit: 'calc-walkthrough.history.impl',
}
const HISTORY_LIMIT = 6

export function loadHistory(tab: Exclude<Tab, 'rules'>): string[] {
  if (typeof window === 'undefined') return []
  try {
    const raw = localStorage.getItem(HISTORY_KEYS[tab])
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed.filter((s): s is string => typeof s === 'string') : []
  } catch {
    return []
  }
}

export function saveHistory(tab: Exclude<Tab, 'rules'>, list: string[]): void {
  if (typeof window === 'undefined') return
  try {
    localStorage.setItem(HISTORY_KEYS[tab], JSON.stringify(list))
  } catch {
    // localStorage may be unavailable (private browsing, quota, etc.) — silently skip.
  }
}

// Insert `entry` at the front of the history, deduping and capping.
export function pushHistory(tab: Exclude<Tab, 'rules'>, entry: string): string[] {
  const trimmed = entry.trim()
  if (!trimmed) return loadHistory(tab)
  const existing = loadHistory(tab).filter(s => s !== trimmed)
  const next = [trimmed, ...existing].slice(0, HISTORY_LIMIT)
  saveHistory(tab, next)
  return next
}
