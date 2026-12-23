# Histórico

> Objetivo: guardar o que aconteceu antes da estrutura nova. · Ler antes de: entender por que algo ficou como está. · Fonte de verdade de: nada; em conflito, vale a documentação de regra.
> Movido para cá em: 2026-12-08, na reorganização dos docs (base: commit 73e07d0).

Nada aqui é regra. Só entra texto novo quando algo fecha: a etapa no `roadmap-historico.md` e a pendência no `pendencias-fechadas.md`; o resto não muda. Os caminhos e números de linha citados dentro destes arquivos são os da época: confira sempre no código. As decisões que vieram destes textos estão no [registro de decisões](../10-decisoes/README.md); o que falta, nas [pendências](../02-planejamento/pendencias.md).

| Arquivo | O que é |
| --- | --- |
| [roadmap-historico.md](roadmap-historico.md) | O que cada etapa fechada (1 a 11) e a organização do repositório construíram, com decisões e provas |
| [pendencias-fechadas.md](pendencias-fechadas.md) | As pendências feitas, descartadas ou juntadas, com o commit e o texto inteiro |
| [design-audit.md](design-audit.md) | Auditoria dos seis protótipos (etapa 4) |
| [superpowers/specs/](superpowers/specs/) | Desenho de cada etapa, escrito antes do código (home, catálogo, produto, carrinho, frete, checkout) |
| [superpowers/plans/](superpowers/plans/) | Plano passo a passo de cada etapa, das correções do pagamento e da organização do checkout (11.1) |

## Planos e desenhos: já executados

Todos os planos e desenhos já foram executados. Caixa desmarcada (`- [ ]`) não é pendência: o que falta está nas [pendências](../02-planejamento/pendencias.md). A instrução a agentes no topo de alguns, e os comandos deles (a linha `Co-Authored-By` nos commits, por exemplo), não valem mais: valem o `CLAUDE.md` e o [git](../09-engenharia/git.md).

## Diários das etapas 5 a 11, só no git

Os 7 diários de trabalho, em inglês curto, saíram da pasta em 23/12/2026 (D-0074), depois de salvar nos docs o que só estava neles e ainda vale. Para ler um: `git show 03f5385:<caminho>`.

| Caminho no commit `03f5385` | Diário |
| --- | --- |
| `docs/historico/progress.md` | Etapa 11, 1ª versão do checkout, de 16/11 a 07/12/2026 |
| `docs/historico/superpowers/progress/2026-11-04-home-cabecalho-rodape.md` | Etapa 6, home, cabeçalho e rodapé |
| `docs/historico/superpowers/progress/2026-11-05-correcoes-pagamento.md` | Etapa 5, correções do pagamento |
| `docs/historico/superpowers/progress/2026-11-09-catalogo-filtros-busca.md` | Etapa 7, catálogo, filtros e busca |
| `docs/historico/superpowers/progress/2026-11-10-pagina-de-produto.md` | Etapa 8, página de produto |
| `docs/historico/superpowers/progress/2026-11-11-carrinho.md` | Etapa 9, carrinho |
| `docs/historico/superpowers/progress/2026-11-13-frete.md` | Etapa 10, frete |

## Citados pelo código

Testes e comentários do checkout e do frete citam o desenho da época como origem da regra (ex.: `docs/historico/superpowers/specs/2026-11-16-checkout-design.md`, "Telas" 11). O código cita também um plano: o da migração para a API de Orders (`docs/historico/superpowers/plans/2026-12-05-migracao-orders-api.md`, seção 7, os formatos medidos), em `src/payments/mercadopago/orderMapping.ts`. Arquivo citado não se apaga nem muda de nome. A regra de hoje está em [frontend](../04-frontend/README.md) e em [arquitetura](../03-arquitetura/visao-geral.md).
