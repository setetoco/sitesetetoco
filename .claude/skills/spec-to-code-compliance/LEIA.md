# Origem, licença e mudanças

Adaptado de `plugins/spec-to-code-compliance/` de https://github.com/trailofbits/skills, commit `c8b882174a4a67ef0ff56ea9eb1f02fd62e764e5` (10/12/2026). Cobre esta pasta, `.claude/agents/spec-compliance-checker.md` e `.claude/workflows/spec-compliance.js`.

© Trail of Bits. Licença Creative Commons Atribuição-CompartilhaIgual 4.0 (CC BY-SA 4.0): https://creativecommons.org/licenses/by-sa/4.0/ . As mudanças abaixo ficam sob a mesma licença.

Mudanças (para rodar como parte do projeto, não como plugin):

- `SKILL.md`: as 2 frases de como chamar o workflow (sem o comando `/spec-to-code-compliance:spec-compliance`) e o nome do agente sem o prefixo do plugin.
- Agente: `model: opus` e os caminhos `{baseDir}/skills/...` trocados por `.claude/skills/spec-to-code-compliance/...`.
- Workflow: o nome do agente (`CHECKER`) sem o prefixo do plugin.

Uso no projeto: `docs/09-engenharia/claude-code.md`.
