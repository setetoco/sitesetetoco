---
name: verificar
description: Nível 1 do Pronto. Usar depois de cada mudança, antes de seguir para a próxima. Roda lint, format, tipos e os testes ligados só ao que mudou.
---

# /verificar (nível 1)

Regras completas: `docs/07-qualidade/pronto.md`. Rápido de propósito: só o que mudou.

1. Ver o que mudou: `git status --short`.
2. Rodar `pnpm check --agora` (só o que ainda não tem commit). Ele escolhe sozinho: ESLint e Prettier nos arquivos mudados, `tsc` se mudou TypeScript, `pnpm contrast` se mudou cor, os testes dos docs se mudou doc, `.env.example`, `.claude/` ou `.github/`, e `knip` com os testes ligados ao que mudou quando os arquivos de ambiente existem.
3. Rodar o teste do arquivo mudado pelo nome, se ele tiver um (ex.: `pnpm exec vitest run --config ./vitest.config.mts tests/int/<arquivo>.int.spec.ts`).
4. Falhou: corrigir e rodar só o que falhou até passar. Depois, `pnpm check --agora` de novo.

O e2e da tela mudada e o ramo inteiro ficam para o nível 2 (`pnpm check`, antes do commit).

Na nuvem, o `pnpm check` pula o que precisa dos arquivos de ambiente e diz o quê. Dizer isso na resposta: o que foi pulado roda no PC do dono e, depois do push, na CI.

Responder com o que rodou, o que passou, o que foi pulado e por quê. Nada de "pronto" sem a saída.
