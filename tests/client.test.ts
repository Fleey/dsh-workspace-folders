import { runInNewContext } from 'node:vm'
import { build } from 'esbuild'
import { expect, it, vi } from 'vitest'
import type * as Client from '../src/client/index.tsx'
import { en, NS, zh } from '../src/client/locales.ts'

it('registers a localized composer control without requiring private DSH client modules or a DOM', async () => {
  const bundle = await build({
    entryPoints: ['src/client/index.tsx'], bundle: true, write: false,
    platform: 'browser', format: 'cjs', packages: 'external',
  })
  const module = { exports: {} as typeof Client }
  // Record the loader requests only. Registration must not render anything.
  const require = vi.fn()
  runInNewContext(bundle.outputFiles[0]!.text, { module, require })
  expect(require.mock.calls).toEqual([['react']])
  expect(module.exports.inject).toEqual(['slots', 'locale'])

  const unregister = vi.fn()
  const register = vi.fn(() => unregister)
  const removeLocale = vi.fn()
  const locale = vi.fn(() => removeLocale)
  const cleanups: (() => void)[] = []
  module.exports.apply({
    effect: setup => cleanups.push(setup()),
    locale: { register: locale },
    slots: {
      inject(name, install) {
        expect(name).toBe('conversation.input.left')
        cleanups.push(install())
      },
      register,
    },
  })
  expect(locale).toHaveBeenCalledWith(NS, { en, zh })
  expect(register).toHaveBeenCalledWith({
    name: 'conversation.input.left', id: 'dsh-workspace-folders.control', order: 900, locale: NS,
  }, expect.any(Function))
  for (const cleanup of cleanups.reverse()) cleanup()
  expect(unregister).toHaveBeenCalledOnce()
  expect(removeLocale).toHaveBeenCalledOnce()
})
