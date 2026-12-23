---
name: production-audit
description: Usar quando a pergunta for se a loja pode subir ou abrir, antes da primeira subida, da compra real, da abertura ou de uma mudança grande com a loja já no ar. Não usar para fechar uma etapa comum, conferir um commit nem olhar só a segurança por fora.
---

# A loja pode abrir?

Também dá para chamar com `/production-audit`. A pergunta de verdade é: **o que quebra se abrirmos hoje e não está na lista?**

A lista de abertura já existe e é uma só: `docs/02-planejamento/lancamento.md`. Esta skill não cria outra, não dá nota e não conserta nada. Ela confere a lista com prova e procura o que falta nela.

É uma revisão grande. Se o dono não pediu, propor em uma linha e esperar o OK.

**A regra (D-0071):** item **L** aberto, a loja não abre. Não existe "quase".

## Limites

- Nunca abrir arquivo de ambiente, painel com chave nem dado de cliente. Variável se confere pelo nome, e pela trava da subida (`src/lib/startup/readyToServe.ts`), nunca pelo valor.
- Nada da loja vai para um serviço de auditoria de fora. Nada de baixar programa para isso.
- Na loja no ar: só olhar. Pagamento, conta e painel são do dono. A única exceção é o pedido sem assinatura do `references/provas.md`, que a loja recusa sem tocar em pedido nenhum, e só com o OK do dono.
- Mudança em hospedagem, banco, Mercado Pago ou domínio é do dono. Aqui se diz o que fazer e se confere depois.

## Passos

1. **Ler antes:** `docs/02-planejamento/lancamento.md`, `docs/02-planejamento/pendencias.md` e o "Roteiro da etapa 23" em `docs/02-planejamento/roadmap.md`. E o que mudou desde a última auditoria: `git log --oneline`.
2. **Conferir cada item L** com uma prova de hoje: comando, resposta do servidor, foto ou o dono mostrando. "Está escrito que foi feito" não é prova.
3. **Provar o que roda sozinho.** A lista está em [references/provas.md](references/provas.md). Configurado não é funcionando.
4. **Procurar o que não está na lista.** Dividir a loja em partes de até 15 arquivos ou 2.000 linhas e olhar uma de cada vez, só lendo. Perguntas de cada parte:
   - O que acontece se o serviço de fora cair, demorar ou responder duas vezes?
   - Quem não devia, consegue ler ou mudar isto?
   - Se falhar às 3 da manhã, quem fica sabendo, e como?
   - Dá para voltar atrás? Alguém já testou?
   - A cliente entende o que houve e sabe o que fazer?

   Ajudantes: `model: opus`, só leitura, uma parte cada um, e nenhum que tenha feito aquela parte ou a lista.

5. **O site promete, o código cumpre?** Pix com desconto, parcelas sem juros, prazo, devolução sem custo. Comparar a frase da tela com o código e com a conta real (P-2406, P-2409, P-2426 e P-2428).
6. **Não corrigir durante.** Juntar tudo, entregar uma vez. Depois dos consertos, olhar **as mesmas partes** de novo, e não outras.

CI verde quer dizer que os testes passaram. Não quer dizer que a loja pode abrir.

## Resposta

```
PODE ABRIR? <NÃO: N itens L abertos | NÃO: achado novo que bloqueia | SIM, com o OK do dono nos itens abaixo>

BLOQUEIA
1. <P-NNNN ou NOVO>: <o que quebra, com exemplo>. Falta: <uma ação>. De quem: <dono ou Claude>
NÃO BLOQUEIA, MAS PRECISA DO SEU OK
- …
PROVAS QUE VI: <o quê, quando>
PROVAS QUE FALTAM: <o quê, e quem pode mostrar>
PRÓXIMO PASSO: <um só>
```

Prova que falta num item **L** conta como item aberto.

Achado novo vai para `docs/02-planejamento/pendencias.md`, ou para o `lancamento.md` se bloquear, com o OK do dono. O repositório é público: falha de segurança aberta se escreve dizendo o que corrigir, sem ensinar a provocar (D-0078).

Olhar a segurança da loja por fora é outra ferramenta: `/web-perimeter-owasp-2025-audit`.

**Reconferir na etapa 23:** os itens do `lancamento.md` daquele dia, os nomes e telas da hospedagem escolhida, como ela volta de versão e onde ficam os registros dela.
