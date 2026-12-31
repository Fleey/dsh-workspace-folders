import type { SessionLike, WorkspaceRegistryLike, WorkingDirectoryLike } from './types.ts'

export interface WorkspaceDeps {
  readonly workspaceRegistry: () => WorkspaceRegistryLike | undefined
  readonly workingDirectory: () => WorkingDirectoryLike | undefined
}

/**
 * Use the same local directory key for the UI, commands, prompts and grants.
 * DSH 0.4 can attach a Session to a workspace with a different main directory.
 * The registry also knows unloaded Sessions. Standalone Sessions (e.g. headless)
 * keep using their original project even when they enter a worktree.
 */
export function workspaceDirectory(deps: WorkspaceDeps, session: SessionLike | string): string | undefined {
  if (typeof session !== 'string' && deps.workingDirectory()?.host(session) !== undefined) return undefined
  const registry = deps.workspaceRegistry()
  if (registry) {
    const owner = registry.resolveBySession(typeof session === 'string' ? session : session.id)
    if (owner) return registry.environments.mainDirectory(owner.defaultEnvironmentId)
  }
  return typeof session === 'string' ? undefined : session.header.cwd
}
