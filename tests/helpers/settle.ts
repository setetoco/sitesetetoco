import { act } from '@testing-library/react'

/**
 * Deixa rodar, dentro do `act`, as promessas pendentes e os timers de até `ms` (relógio real):
 * o efeito ou a resposta simulada chega antes da próxima conferência.
 */
export const settle = (ms = 0) => act(() => new Promise<void>((resolve) => setTimeout(resolve, ms)))
