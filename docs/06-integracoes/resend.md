# Resend (e-mail)

> Objetivo: dizer como a loja envia e-mail. · Ler antes de: mexer em `src/lib/email.ts`, nas variáveis do Resend ou num e-mail novo. · Fonte de verdade de: a integração.
> Conferido contra o código em: 2026-12-26, commit cb51da05.

## Onde entra

Todo e-mail do Payload sai pelo adaptador da loja (`email: emailAdapter()` em `src/payload.config.ts`). O pacote é o oficial do Payload, `@payloadcms/email-resend`, na versão do Payload ([dependências](../09-engenharia/dependencias.md)); ele fala com a API do Resend só por `fetch`.

| E-mail | Para quem | Onde |
| --- | --- | --- |
| Código da conta (cadastro e reenvio); "você já tem conta" | Cliente | `src/lib/auth/account.ts` |
| Código para trocar o e-mail; aviso de que ele foi trocado | Endereço novo; endereço antigo | `src/lib/auth/emailChange.ts` |
| "Esqueci a senha" | Cliente e dono | `src/lib/auth/passwordReset.ts` |
| Confirmação da desistência da compra | Cliente | `src/payments/jobs/customerWithdrawal.ts`, pela fila |
| Alertas de dinheiro e de segurança | Todas as contas de admin | `src/payments/jobs/ownerAlert.ts`, pela fila |
| E-mails cadastrados no formulário de contato | Só endereço fixo, nunca o digitado pelo visitante | `src/lib/forms/contactGuard.ts` |

Os e-mails do pedido (confirmação, Pix pendente) são da etapa 12.

## Qual adaptador cada ambiente usa

| Ambiente | Adaptador | Remetente |
| --- | --- | --- |
| Produção (`NODE_ENV=production`, também no `next build`) | Resend. `RESEND_API_KEY` e `EMAIL_FROM` obrigatórias: ausente, vazia ou com espaço para a subida com o nome, nunca o valor | `EMAIL_FROM`, só o endereço, num domínio verificado. O de teste do Resend (`@resend.dev`) é recusado: só entregaria na conta do Resend |
| Testes (`NODE_ENV=test`, o Vitest) | Nunca envia, mesmo com a chave | — |
| Fora de produção sem `RESEND_API_KEY` (a nuvem; o e2e, que sobe com ela vazia) | Nunca envia | — |
| Fora de produção com `RESEND_API_KEY` (o PC do dono) | Resend | `EMAIL_FROM` ou `onboarding@resend.dev`, que só entrega no e-mail da conta do Resend |

O nome do remetente é o da marca (`brand.name` em `src/lib/brand.ts`). O `test:perf` roda em produção com uma chave falsa e `perf@example.com` (`playwright.perf.config.ts`): nenhuma medida envia e-mail.

## Falha e log

- O adaptador que nunca envia loga só "E-mail não enviado: este ambiente não envia e-mail", sem destinatário, assunto nem corpo.
- Falha do Resend sobe como `cleanError` (`src/lib/safeErrorFields.ts`): sem a mensagem dele (pode citar endereço) e sem `status`. O oficial sobe um `APIError` com o status do Resend, e um 4xx viraria erro público, com a mensagem na resposta de uma rota que esperasse o envio. O status do Resend fica no código (`http_403`); falha de rede, no código da causa (`ECONNRESET`).
- Hoje nenhuma tela espera o envio. Os e-mails da conta saem depois da resposta, sem nova tentativa e com cota por endereço ([cotas dos e-mails da conta](../05-backend/rotas-e-api.md#cotas-dos-e-mails-da-conta)); a falha deles e a do formulário de contato só vão ao log. A desistência e os avisos ao dono vão pela fila, que tenta de novo ([fila e avisos](../03-arquitetura/fluxos/fila-e-avisos.md)).
- Testes: `tests/int/email-adapter.int.spec.ts`.

## Conta e domínio

- Conta criada pelo dono (11/12/2026); a chave fica só no arquivo de ambiente local do PC, nunca lida.
- Sem domínio ainda: só entrega no e-mail da conta. No lançamento: verificar o domínio no Resend (SPF, DKIM e DMARC no DNS) e pôr a chave e o `EMAIL_FROM` na produção (P-1201 em [pendências](../02-planejamento/pendencias.md#23--domínio-hospedagem-nota-fiscal-dono-da-loja)).
