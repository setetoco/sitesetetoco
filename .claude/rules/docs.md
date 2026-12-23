---
paths:
  - 'docs/**'
---

# Documentação

Regras e modelos: `docs/09-engenharia/documentacao.md`. Mapa: `docs/README.md`.

- Um fato, um lugar: apontar para o doc dono, nunca copiar.
- Todo doc novo entra no índice; todo caminho, link, âncora e ID citado existe; nada de `arquivo:linha`. Mudou pendência, bloqueio ou etapa: o resumo, o lançamento e o roadmap mudam junto. Cobram: `tests/int/docs-index.int.spec.ts` e `tests/int/docs-registros.int.spec.ts`.
- Cabeçalho padrão, com o commit conferido (publicado; o melhor é o topo da `main`).
- Decisão nova: linha no registro (`docs/10-decisoes/README.md`). Pendência nova: `docs/02-planejamento/pendencias.md`, na etapa que resolve; ao fechar, a linha vai para `docs/historico/pendencias-fechadas.md`.
- O resto de `docs/historico/` é só leitura: só recebe o que uma etapa fechada deixou.
