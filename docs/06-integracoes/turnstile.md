# Turnstile (Cloudflare)

> Objetivo: dizer como a loja barra robô no pagamento e nos formulários que mandam e-mail. · Ler antes de: mexer em `src/lib/turnstile.ts`, `src/lib/humanCheck.ts`, `src/components/Checkout/useTurnstile.ts`, `src/components/Turnstile/useHumanToken.ts` ou nas chaves do Turnstile. · Fonte de verdade de: a integração.
> Conferido contra o código em: 2026-12-26, commit 11ec8230.

## Onde entra

No pagamento e nos 4 formulários abertos a quem não entrou na conta, que fazem a loja mandar e-mail (D-0057, decisão 7); a troca de e-mail e a desistência também mandam e-mail, mas pedem login e ficam sem o anti-robô (na troca de e-mail, risco aceito: P-1722). A tela pede um token novo a cada envio (o da Cloudflare vale uma vez só, por 5 min) e o manda junto; o servidor confere antes de qualquer trabalho caro. No pagamento, depois de conferir o login e a dona do carrinho, e antes de calcular o valor, cotar o frete e falar com o Mercado Pago (a ordem inteira: [iniciar o pagamento](../03-arquitetura/fluxos/pedido-e-pagamento.md#iniciar-o-pagamento)). Nos formulários, depois do limite geral por IP (`api`, que conta antes de chamar a Cloudflare), antes do limite da cliente e antes de gravar ou mandar qualquer e-mail: sem o token aceito, 403 com o texto do anti-robô (`ROBOT`, `src/lib/turnstileMessages.ts`), e o pedido gasta só o contador de fora do limite (P-2078, [rotas e API](../05-backend/rotas-e-api.md#regras-de-toda-rota-própria)). O contato segue com o limite antes, como antes.

| Formulário | Tela | Servidor |
| --- | --- | --- |
| Criar conta | `SignUpForm` (página e checkout) | `POST /conta/cadastro` (depois da regra da senha, antes do limite) |
| Reenviar código | `SignUpForm` (o passo do código) | `POST /conta/reenviar` |
| Esqueci a senha | `ForgotPasswordForm` (página e checkout) | `POST /api/users/forgot-password` (`src/lib/auth/passwordReset.ts`). O do painel (`/admin/forgot`) leva à tela da loja (`src/components/admin/ForgotPasswordView.tsx`): o formulário do Payload não manda o token |
| Contato | `FormBlock` (`src/blocks/Form/Component.tsx`) | `POST /api/form-submissions` (`requireHumanSubmission`, `src/lib/forms/contactGuard.ts`); a Local API e o admin não passam por ele |

Quando a Cloudflare pede interação, a tela mostra acima do desafio "Para continuar, confirme que você não é um robô." numa região viva que o leitor de tela anuncia (`TurnstileSlot` em `src/components/Turnstile/TurnstileSlot.tsx`, com o `interactive` do `useTurnstile`; D-0058, P-1723). Sem interação, nada ocupa espaço. O desafio nasce no tamanho normal da Cloudflare (300 px de largura) e, onde o lugar é mais estreito que isso (o bloco da conta em 320 px), no compacto (`widgetSize`). Quando o desafio sai da tela com o foco dentro dele, o foco volta a quem o tinha quando o token foi pedido (o botão do envio). Se quem o tinha não serve (ninguém, como no clique do Safari, o `body`, um iframe como o campo seguro do cartão, ou o controle que saiu ou travou), ele vai ao primeiro elemento em volta com `tabindex="-1"` (`getToken` em `useTurnstile`): no checkout, o painel do Cartão ou do Pix; nos formulários que mandam e-mail, que não têm esse painel, o `<main>` da loja, o começo do conteúdo (P-2467).

Sem token na tela: a verificação não carregou (`BLOCKED`: bloqueador, firewall, sem conexão) ou não passou (`ROBOT`); nada é enviado.

| Peça | Onde |
| --- | --- |
| Widget no navegador (`https://challenges.cloudflare.com/turnstile/v0/api.js`, modo explícito) | `src/components/Checkout/useTurnstile.ts`; nos formulários, por `useHumanToken` (`src/components/Turnstile/useHumanToken.ts`, com a chave pública do build) |
| Conferência no servidor (`siteverify`) | `verifyTurnstile` em `src/lib/turnstile.ts`; nos formulários, por `isHuman` (`src/lib/humanCheck.ts`: token de texto até 2.048 caracteres, senão nem vai à Cloudflare) |
| Chamada | No `initiate`, logo depois da conta (só confere a dona do carrinho, compra só com conta) e da validação do corpo, antes de calcular o valor, cotar o frete e falar com o Mercado Pago (`src/payments/mercadopago/initiatePayment.ts`) |
| IP enviado à Cloudflare (opcional) | `clientAddress` em `src/lib/rateLimit/clientIp.ts`: o cabeçalho de `TRUSTED_IP_HEADER` (obrigatório em produção); sem a variável, fora de produção, o último item do `x-forwarded-for` |

## Regra da conferência

Só `success: true` passa, e com o lugar certo (P-1721): o `hostname` da resposta é o da loja (`storeHostname`, do endereço do site) e a `action` é a do formulário que pediu o token (`TURNSTILE_ACTIONS` em `src/lib/turnstilePublic.ts`: `pagamento`, `cadastro`, `reenviar`, `esqueci`, `contato`; a tela a passa ao widget). Um token de outro site ou de outro formulário dá "não", com erro no log (sem o token nem o lugar). Por isso a loja no ar responde num endereço só, e os outros (com ou sem `www`, o da hospedagem) redirecionam para ele (P-2321); o passe resolvido em outro endereço dá "não". Com o segredo de teste, a Cloudflare responde `example.com` sem `action`, e as 2 conferências não valem; a loja no ar não sobe com ele. Recusa, resposta estranha, rede fora ou 5 s sem resposta dão "não" (segurança antes de disponibilidade); o cliente recebe 403: no pagamento, dentro do corpo (HTTP 200 com `status: 403` e `code: 'turnstile'`; o token ausente ou grande demais dá `status: 400`, sem código); no cadastro, no reenviar e no "esqueci a senha", `{ error }` com o texto `ROBOT`; no contato, `{ errors: [{ message }] }` com o mesmo texto (`src/lib/turnstileMessages.ts`). Na tela, o widget desiste em 30 s, ou em 5 min se a Cloudflare pedir interação (`src/components/Checkout/useTurnstile.ts`).

| Recusa | Log |
| --- | --- |
| Só `timeout-or-duplicate` (token vencido ou repetido: vem do visitante) | Aviso |
| Qualquer outro código, ou nenhum | Erro (segredo errado, widget trocado, problema da Cloudflare) |

Token e segredo nunca vão para log; dos códigos, só os que têm o formato da Cloudflare.

## Chaves

| Variável | Onde vive | Fora de produção | Em produção |
| --- | --- | --- | --- |
| `NEXT_PUBLIC_TURNSTILE_SITE_KEY` | Navegador | Ausente = chave de teste da Cloudflare | Obrigatória, e igual no build e na subida (os formulários a recebem no build) |
| `TURNSTILE_SECRET_KEY` | Só servidor | Ausente = segredo de teste | Obrigatório |

As chaves de teste da Cloudflare (`TURNSTILE_TEST_SITE_KEY`, `TURNSTILE_TEST_SECRET_KEY`) sempre passam. A loja no ar não sobe com elas (`startupProblems` em `src/lib/startup/readyToServe.ts`); no teste de produção do PC e da CI (o build e o `test:perf`), só um aviso no log (`checkTurnstileAtStartup`). As chaves reais entram no lançamento ([lançamento](../02-planejamento/lancamento.md)).

## Testes

| Teste | O que cobre |
| --- | --- |
| `tests/int/turnstile.int.spec.ts` | Conferência, lugar (`hostname` e `action`), tempos, logs, chaves |
| `tests/int/account-signup.int.spec.ts`, `account-reset`, `contact-guard` | Os formulários: sem token, recusado ou fora do formato, 403 e nada gravado nem mandado; com ele, segue, com o IP |
| `tests/int/account-screens.int.spec.tsx`, `contact-form` | As telas: o token em cada envio; sem ele, o texto e nada enviado |
| `tests/int/checkout-secrets.int.spec.ts` | Segredo fora do navegador e dos logs |
| `tests/int/mercadopago-initiate-inputs.int.spec.ts`, `tests/int/startup-guard.int.spec.ts` | A recusa no pagamento; as chaves na subida |

O `test:int` confere num `siteverify` falso (`tests/helpers/fakeSiteverify.ts`, ligado em `vitest.setup.ts`): só o token de teste da Cloudflare (`HUMAN_TOKEN`) passa, e nada sai para a internet. O e2e e o `test:sandbox` trocam o script da Cloudflare pelo falso (`tests/helpers/fakeTurnstile.ts`).

## Pontos abertos

| Ponto | Pendência |
| --- | --- |
| CSP da vitrine (onde fica o contato) com o script real da Cloudflare: só `script-src` e `frame-src` liberados, como a documentação dela pede; conferir no navegador, e se o widget pula o botão no modo `interaction-only` | P-2427 |
| O alerta contar também os avisos de token vencido ou repetido; as chaves reais, só para o domínio da loja | P-1906, P-2417 |
