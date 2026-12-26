---
paths:
  - 'CLAUDE.md'
  - 'AGENTS.md'
  - '.claude/**'
---

# Arquivos do Claude Code

Antes de mudar, ler `docs/09-engenharia/claude-code.md`.

- Mudou o `CLAUDE.md`, o `AGENTS.md` ou algo em `.claude/`: esse documento muda no mesmo commit.
- O `CLAUDE.md` e o `AGENTS.md` juntos têm até 200 linhas. Cobra: `tests/int/claude-files.int.spec.ts`. Sem o arquivo de ambiente de teste, como na nuvem, o `pnpm check` pula esse teste: rodar à mão (`docs/08-operacao/desenvolvimento-local.md`, "Nuvem").
