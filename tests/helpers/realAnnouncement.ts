/**
 * Aviso real (sem "Conteúdo de exemplo") que o `test:perf` grava no cabeçalho
 * do banco de teste antes do build (`seedHomeCli.ts --real-announcement`). Ele
 * aparecer na home de produção prova que o build leu o cabeçalho recém-gravado
 * (com todos os exemplos do seed), e não um cache velho: só então "nenhum
 * exemplo no HTML" quer dizer alguma coisa.
 */
export const REAL_ANNOUNCEMENT = 'Aviso real do teste de produção'
