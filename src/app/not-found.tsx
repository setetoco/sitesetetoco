/**
 * 404 acima das duas root layouts: sem ele, o Next põe o 404 padrão dele (em
 * inglês) como fronteira da raiz, embutido em toda página. Mesmo documento do
 * 404 global (pula as layouts, então traz o próprio <html>).
 */
export { default, metadata, viewport } from './global-not-found'
