import { spawn } from 'node:child_process'
import type { LoopState } from '../jobs/loop'
import { makeIcoBase64, type IconKind } from './icon'

export type MenuAction = 'status' | 'toggle-pause' | 'open-logs' | 'open-config' | 'relogin' | 'toggle-startup' | 'quit'

export interface MenuEntry {
  id: MenuAction
  title: string
  enabled: boolean
  checked?: boolean
}

export interface MenuModel {
  tooltip: string
  items: MenuEntry[]
}

export function stateLabel(state: LoopState): string {
  switch (state.kind) {
    case 'working':
      return state.job ? `Fatiando ${state.job}` : 'Trabalhando'
    case 'paused':
      return 'Pausado'
    case 'offline':
      return 'Sem conexão'
    default:
      return 'Ocioso'
  }
}

/** Estado do loop → cor do ponto no ícone. */
export function iconKind(state: LoopState): IconKind {
  return state.kind
}

/** Monta o tooltip e os itens do menu (spec 5.4) a partir do estado do loop. */
export function buildMenu(state: LoopState, startupEnabled: boolean): MenuModel {
  const label = stateLabel(state)
  return {
    tooltip: `PrintHub Agente — ${label}`,
    items: [
      { id: 'status', title: `Estado: ${label}`, enabled: false },
      { id: 'toggle-pause', title: state.kind === 'paused' ? 'Retomar' : 'Pausar', enabled: true },
      { id: 'open-logs', title: 'Abrir pasta de logs', enabled: true },
      { id: 'open-config', title: 'Abrir configuração', enabled: true },
      { id: 'relogin', title: 'Entrar novamente', enabled: true },
      { id: 'toggle-startup', title: 'Iniciar com o Windows', enabled: true, checked: startupEnabled },
      { id: 'quit', title: 'Sair', enabled: true },
    ],
  }
}

export interface TrayActions {
  togglePause(): void
  openLogs(): void
  openConfig(): void
  relogin(): void
  /** Alterna o início com o Windows e retorna o novo estado. */
  toggleStartup(): Promise<boolean>
  quit(): void
}

export interface Tray {
  update(state: LoopState): void
  close(): Promise<void>
}

/** Abre um caminho no programa padrão do Windows (`explorer`, `notepad`...). */
export function openWith(program: string, target: string): void {
  const child = spawn(program, [target], { detached: true, stdio: 'ignore' })
  child.on('error', () => {})
  child.unref()
}

interface SysTrayLike {
  onClick(cb: (e: { item: object }) => void): Promise<unknown>
  sendAction(a: unknown): Promise<unknown>
  kill(exitNode?: boolean): Promise<void>
  ready(): Promise<void>
}

export async function createTray(
  initial: LoopState,
  startupEnabled: boolean,
  actions: TrayActions,
): Promise<Tray> {
  const mod = (await import('systray2')) as unknown as { default: unknown }
  // CJS interop: o export padrão pode vir aninhado em `.default.default`.
  const inner = mod.default as { default?: unknown }
  const SysTray = (inner.default ?? inner) as new (conf: unknown) => SysTrayLike

  let startup = startupEnabled
  let state = initial
  const model = buildMenu(state, startup)
  const items = model.items.map((e) => ({ title: e.title, tooltip: e.title, enabled: e.enabled, checked: e.checked }))
  const ids = new Map<object, MenuAction>(items.map((item, i) => [item, model.items[i].id]))
  const menu = { icon: makeIcoBase64(iconKind(state)), title: '', tooltip: model.tooltip, items }
  const tray = new SysTray({ menu, copyDir: true })

  const apply = (): void => {
    const m = buildMenu(state, startup)
    m.items.forEach((e, i) => Object.assign(items[i], { title: e.title, tooltip: e.title, enabled: e.enabled, checked: e.checked }))
    void tray.sendAction({ type: 'update-menu', menu: { ...menu, icon: makeIcoBase64(iconKind(state)), tooltip: m.tooltip, items } })
  }

  await tray.ready()
  await tray.onClick((e) => {
    switch (ids.get(e.item)) {
      case 'toggle-pause':
        actions.togglePause()
        break
      case 'open-logs':
        actions.openLogs()
        break
      case 'open-config':
        actions.openConfig()
        break
      case 'relogin':
        actions.relogin()
        break
      case 'toggle-startup':
        void actions.toggleStartup().then((v) => {
          startup = v
          apply()
        })
        break
      case 'quit':
        actions.quit()
        break
    }
  })

  return {
    update(next) {
      state = next
      apply()
    },
    close: () => tray.kill(false),
  }
}
