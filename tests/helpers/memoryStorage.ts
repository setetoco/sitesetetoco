/**
 * Um `localStorage` de memória para os testes de componente. O Node 26 tem um
 * `localStorage` global próprio (indefinido sem `--localstorage-file`) que
 * esconde o do jsdom. Uso: `vi.stubGlobal('localStorage', memoryStorage())`.
 */
export function memoryStorage(): Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> {
  const values = new Map<string, string>()
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => void values.set(key, value),
    removeItem: (key) => void values.delete(key),
  }
}
