# Histórico

> Objetivo: guardar o que aconteceu antes da estrutura nova. · Ler antes de: entender por que algo ficou como está. · Fonte de verdade de: nada; em conflito, vale a documentação de regra.
> Movido para cá em: 2026-12-08, na reorganização dos docs (base: commit 73e07d0).

Nada aqui é regra. Os caminhos e números de linha citados dentro destes arquivos são os da época: confira sempre no código. As decisões que vieram destes textos estão no [registro de decisões](../10-decisoes/README.md); o que falta, nas [pendências](../02-planejamento/pendencias.md).

| Arquivo | O que é |
| --- | --- |
| [roadmap-historico.md](roadmap-historico.md) | O que cada etapa fechada (1 a 10) construiu, com decisões e provas |
| [progress.md](progress.md) | Diário da etapa 11 (checkout), em inglês curto, de 16/11 a 07/12/2026 |
| [design-audit.md](design-audit.md) | Auditoria dos seis protótipos (etapa 4) |
| [superpowers/specs/](superpowers/specs/) | Desenho de cada etapa, escrito antes do código (home, catálogo, produto, carrinho, frete, checkout) |
| [superpowers/plans/](superpowers/plans/) | Plano passo a passo de cada etapa e das correções do pagamento |
| [superpowers/progress/](superpowers/progress/) | Diário das etapas 5 a 10, em inglês curto: correções do pagamento (5), home (6), catálogo (7), produto (8), carrinho (9) e frete (10); copiado de uma pasta local em 09/12/2026 |

## Exceção: um plano ainda em uso

[O plano da etapa 11.1](superpowers/plans/2026-12-07-organizacao-checkout.md) (organização do checkout, D-0014) ainda não foi executado. Fica aqui até a etapa 11.1 começar; então vira o plano da etapa em `02-planejamento/`.

## Citados pelo código

Testes e comentários do checkout e do frete citam o desenho da época como origem da regra (ex.: `docs/historico/superpowers/specs/2026-11-16-checkout-design.md`, "Telas" 11). A regra de hoje está em [frontend](../04-frontend/README.md) e em [arquitetura](../03-arquitetura/visao-geral.md).
