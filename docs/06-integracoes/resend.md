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
| Produção (`NODE_ENV=production`, também no `next build`) | Resend. `RESEND_API_KEY` e `EMAIL_FROM` obrigatórias: ausente, vazia ou com espaço para a subida com o nome, nunca o valor. A chave que não começa com `re_` (colada errada) também para a subida | `EMAIL_FROM`, só o endereço, num domínio verificado. O de teste do Resend (`@resend.dev`) é recusado: só entregaria na conta do Resend |
| Testes (`NODE_ENV=test`, o Vitest) | Nunca envia, mesmo com a chave | — |
| Fora de produção sem `RESEND_API_KEY` (a nuvem; o e2e, que sobe com ela vazia) | Nunca envia | — |
| Fora de produção com `RESEND_API_KEY` (o PC do dono) | Resend | `EMAIL_FROM` ou `onboarding@resend.dev`, que só entrega no e-mail da conta do Resend |

O nome do remetente é o da marca (`brand.name` em `src/lib/brand.ts`). O `test:perf` roda em produção com uma chave falsa e `perf@example.com` (`playwright.perf.config.ts`): nenhuma medida envia e-mail.

## Falha e log

- O adaptador que nunca envia loga só "E-mail não enviado: este ambiente não envia e-mail", sem destinatário, assunto nem corpo.
- Falha do Resend sobe como `cleanError` (`src/lib/safeErrorFields.ts`): sem a mensagem dele (pode citar endereço) e sem `status`. O oficial sobe um `APIError` com o status do Resend, e um 4xx viraria erro público, com a mensagem na resposta de uma rota que esperasse o envio. O status do Resend fica no código (`http_403`); falha de rede, no código da causa (`ECONNRESET`).
- O envio tem prazo de 10 s (`EMAIL_SEND_TIMEOUT_MS`): sem resposta, a falha sobe com o código `sem_resposta`. O adaptador oficial não tem prazo nem aceita cancelar: o pedido ao Resend segue sozinho e ainda pode entregar.
- Hoje nenhuma tela espera o envio. Os e-mails da conta saem depois da resposta, sem nova tentativa e com cota por endereço ([cotas dos e-mails da conta](../05-backend/rotas-e-api.md#cotas-dos-e-mails-da-conta)); a falha deles e a do formulário de contato vão ao log e podem deixar a marca que o painel mostra (quando: [abaixo](#o-dono-fica-sabendo-cota-do-dia-e-envio-que-falhou)). A desistência e os avisos ao dono vão pela fila, que tenta de novo ([fila e avisos](../03-arquitetura/fluxos/fila-e-avisos.md)).
- Testes: `tests/int/email-adapter.int.spec.ts`.

## O dono fica sabendo: cota do dia e envio que falhou

Sem e-mail, a conta nova não recebe o código e não compra, e os avisos ao dono saem pelo mesmo Resend. Por isso (`src/lib/emailHealth.ts`, chamado pelo adaptador a cada envio):

| O quê | Como |
| --- | --- |
| Contagem do dia | Cada envio que deu certo soma os destinatários dele (para, cópia e cópia oculta: o Resend conta cada um) no contador `emailsDay`, por dia do Resend. O dia é o do calendário em UTC: vira às 21h de Brasília (documentação do Resend, "Email Quotas") |
| Aviso antes do teto | Aos 80 e-mails no dia (`EMAIL_ALERT_AT`, escolha do dono em 29/12/2026, ainda sem número no registro: P-2444; o plano grátis manda 100), o aviso `emails-perto-do-limite` vai ao dono, 1 vez por dia do Resend ([fila e avisos](../03-arquitetura/fluxos/fila-e-avisos.md)). Mudou de plano: rever o número e o texto com ele |
| Marca de envio que falhou | Endereço ou mensagem recusados (400, 422) não marcam. A chave que não é uma chave válida (colada errada ou cortada) também responde 400 no Resend: a loja a separa pela frase exata dele, "API key is invalid", lida só para decidir e nunca guardada, e ela marca com o código `chave_invalida` (`failure` em `src/lib/email.ts`). Se o Resend mudar a frase, o caso volta a não marcar: o teste do adaptador fixa a de hoje. Todo o resto grava a marca `emailFailure`: falha de chave (401, 403), cota ou ritmo (429), Resend fora (5xx), sem resposta, sem rede e resposta que a loja não espera (o 451, que saiu da lista de erros do Resend, cai aqui). Lista de erros do Resend conferida em 29/12/2026. A marca e a contagem do dia só valem no banco: com ele fora, nada é guardado e o log diz. O envio seguinte que dá certo apaga a marca; sem nenhum envio, ela dura 30 dias |
| Aviso no painel | Com a marca, o topo do painel inicial mostra o aviso (`BeforeDashboard`), que não depende de e-mail |

Os 3 contadores ficam na tabela dos limites (`rate_limits`), sem nada pessoal. A contagem e a marca nunca lançam nem mudam o resultado do envio: a falha delas só vai ao log. O que a loja conta é o que ela mandou: e-mail recebido e envio feito por fora da loja também gastam a cota do Resend e não entram aqui. Testes: `tests/int/email-health.int.spec.ts` e `tests/int/admin-email-notice.int.spec.tsx`.

## Conta e domínio

- Conta criada pelo dono (11/12/2026); a chave fica só no arquivo de ambiente local do PC, nunca lida.
- Sem domínio ainda: só entrega no e-mail da conta. No lançamento: verificar o domínio no Resend (SPF, DKIM e DMARC no DNS) e pôr a chave e o `EMAIL_FROM` na produção (P-1201 em [pendências](../02-planejamento/pendencias.md#23--domínio-hospedagem-nota-fiscal-dono-da-loja)).
