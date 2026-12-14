import '@testing-library/jest-dom/vitest'
import { cleanup } from '@testing-library/react'
import { IDBFactory } from 'fake-indexeddb'
import 'fake-indexeddb/auto'
import { afterEach, beforeEach, vi } from 'vitest'
import { resetDbForTests } from '../src/lib/storage/db'

beforeEach(async () => {
  await resetDbForTests()
  // Fresh, empty IndexedDB for every test.
  globalThis.indexedDB = new IDBFactory()
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.useRealTimers()
  localStorage.clear()
})

if (!window.matchMedia) {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: (query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    }),
  })
}

// jsdom has no object URLs; images in tests only need a stable string.
let urlCounter = 0
URL.createObjectURL = () => `blob:test/${++urlCounter}`
URL.revokeObjectURL = () => {}
