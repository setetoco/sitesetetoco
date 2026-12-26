---
paths:
  - 'CLAUDE.md'
  - 'AGENTS.md'
  - '.claude/**'
---

# Arquivos do Claude Code

Antes de mudar, ler `docs/09-engenharia/claude-code.md`.

- Mudou, no `CLAUDE.md`, no `AGENTS.md` ou em `.claude/`, algo que esse documento descreve: ele muda no mesmo commit. Acerto que não muda nada do que está escrito lá dispensa; peça nova (arquivo, pasta, gancho, plugin) entra nele.
- O `CLAUDE.md` e o `AGENTS.md` juntos têm até 200 linhas. Cobra: `tests/int/claude-files.int.spec.ts`. Sem o arquivo de ambiente de teste, como na nuvem, o `pnpm check` pula esse teste: rodar à mão (`docs/08-operacao/desenvolvimento-local.md`, "Nuvem").
