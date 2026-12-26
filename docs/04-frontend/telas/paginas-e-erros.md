# Tela: páginas do painel, contato e erros

> Objetivo: regras das páginas que o dono cria no painel, do formulário de contato e das telas de "não encontrada" e de erro. · Ler antes de: mexer em `/<slug>`, no bloco de formulário ou em qualquer 404 ou tela de erro. · Fonte de verdade de: essas telas.
> Conferido contra o código em: 2026-12-26, commit 11ec8230.

Não há protótipo destas telas. Código: `src/app/(app)/[slug]/page.tsx`, `src/blocks/Form/` e os arquivos da tabela de erros.

## Páginas do painel (`/<slug>`)

1. São as páginas da coleção `pages` (políticas, contato, institucional). A `home` tem [regras próprias](home.md).
2. O `h1` é o título da página. Com o hero do template, quem traz o título é ele; se o texto do hero não tiver título, a página fica sem `h1` (P-1309).
3. Sempre montada a cada pedido (`force-dynamic`): guardada em cache, uma página que não existe fazia o navegador recarregar em laço (`tests/perf/not-found.prod.spec.ts`).
4. Página que não existe ou não está publicada → 404, com "Página não encontrada" no título da aba. O rascunho só aparece para o admin logado, na pré-visualização (`isAdminPreview`).

## Formulário de contato

É o bloco `formBlock` (`src/blocks/Form/Component.tsx`): o dono monta os campos no painel, e a loja o lê no servidor sem os e-mails de aviso (`publicForm.ts`). Formulário apagado: o bloco some. O que o servidor faz: [rotas e API](../../05-backend/rotas-e-api.md) e [Turnstile](../../06-integracoes/turnstile.md).

| Situação | O que a cliente vê |
| --- | --- |
| Campo obrigatório vazio | "Preencha este campo.", abaixo do campo |
| E-mail errado | "Informe um e-mail válido.", abaixo do campo |
| Enviando | O botão em andamento, um envio por vez |
| Anti-robô sem resposta ou recusado | O texto do anti-robô, e nada é enviado sem ele |
| A Cloudflare pede uma confirmação | "Para continuar, confirme que você não é um robô." |
| Muitos envios (429) | "Muitas tentativas seguidas. Aguarde alguns minutos e tente de novo." |
| Outra falha, ou sem rede | "Não foi possível enviar agora. Tente de novo em alguns minutos." |
| Enviado | A mensagem de sucesso do painel no lugar do formulário, com o foco; ou o endereço que o dono escolheu |

A falha é um aviso só, numa região `role="alert"` que existe desde o início, sem código nem texto do servidor. Os textos são do dono (09/12/2026) e ficam em `src/blocks/Form/messages.ts`; o do limite, em `src/lib/rateLimit/messages.ts`, e os do anti-robô, em `src/lib/turnstileMessages.ts` (a frase do desafio, em `src/components/Turnstile/TurnstileSlot.tsx`).

## Não encontrada e erro

Um texto para "não encontrada" e um para erro, em português, sempre com saída para a página inicial.

| Tela | Quando | Arquivo | Moldura |
| --- | --- | --- | --- |
| "Página não encontrada" | Uma página da loja diz que não existe (produto, categoria, pedido, página do painel ou número de página que não existe) | `src/app/(app)/not-found.tsx` | A da loja, com cabeçalho e rodapé |
| "Página não encontrada" | O endereço não casa com rota nenhuma | `src/app/global-not-found.tsx` | Só o conteúdo, com as fontes e o estilo da loja. Montada a cada pedido, por causa da CSP (P-1192) |
| "Página não encontrada" | Reserva: existe para o Next não pôr a dele, em inglês; na prática não aparece | `src/app/not-found.tsx` | Texto puro, sem estilo |
| "Algo deu errado" | Erro numa página da loja | `src/app/(app)/error.tsx` | A da loja |
| "Algo deu errado" | Erro na própria moldura (cabeçalho ou rodapé sem banco, por exemplo) | `src/app/global-error.tsx` | Texto puro, sem estilo |

- Não encontrada: "Este endereço não existe ou mudou de lugar. Pela página inicial você chega às categorias e aos produtos da loja." e "Voltar para a página inicial".
- Erro: "Não conseguimos carregar esta página agora. Tente de novo em alguns instantes.", "Tentar de novo", que busca os dados outra vez (`retry`), e "Voltar para a página inicial".
- Os arquivos de texto puro ficam sem estilo nem componente da loja de propósito: o que entra neles entra em todas as rotas, até no painel.
- Têm tela de erro própria: o carrinho (Carrinho 3; o mesmo aviso aparece na Entrega e no Pagamento quando o carrinho não chega), o catálogo (Catálogo 6) e a Confirmação (Checkout 11).
