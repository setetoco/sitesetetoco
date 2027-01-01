# Segurança

> Objetivo: listar o que protege a loja hoje e o que ainda falta. · Ler antes de: mexer em pagamento, login, rota, endpoint, cabeçalho, log ou variável de ambiente. · Fonte de verdade de: o mapa das proteções; cada uma tem prova no código ou num teste citado.
> Conferido contra o código em: 2026-12-26, commit 11ec8230.

## Segredos

| Regra | Como é garantida |
| --- | --- |
| Segredos só no arquivo de ambiente local, nunca no repositório | `.gitignore`; `.env.example` traz os nomes e nenhum segredo (os testes conferem as chaves do Turnstile, `tests/int/checkout-secrets.int.spec.ts`, e as do Melhor Envio, `tests/int/shipping-secrets.int.spec.ts`) |
| Nenhum segredo no navegador | Testes que seguem os imports, um por serviço: `tests/int/mercadopago-secrets.int.spec.ts` (o token do Mercado Pago), `tests/int/shipping-secrets.int.spec.ts` (o Melhor Envio), `tests/int/checkout-secrets.int.spec.ts` (o Turnstile). Os outros segredos (`PAYLOAD_SECRET`, `PREVIEW_SECRET`, `CRON_SECRET`, `DATABASE_URL`, Cloudinary, Resend) não têm teste desses (P-1739) |
| Só valores públicos levam `NEXT_PUBLIC_` | A chave pública do Mercado Pago, a chave do site do Turnstile, o nome da nuvem do Cloudinary e o endereço da loja (`NEXT_PUBLIC_SERVER_URL`); token e segredo nunca (`tests/int/mercadopago-secrets.int.spec.ts`) |
| Nenhum segredo em log; erro só pelos campos seguros. Quem chamar a API de administração do Cloudinary registra só a mensagem: o objeto do erro leva a chave e o segredo ([Cloudinary](../06-integracoes/cloudinary.md#erros-e-tempo)); a loja não a chama em `src/`, e nenhum teste da bateria rápida cobra isso | `safeErrorFields` (o nome e o código) e `failedFields` (os nomes do que o erro recusou, nunca valor) em `src/lib/safeErrorFields.ts`; os 3 testes acima, cada um no serviço dele |
| O erro que sobe de uma rota da `/api`: ao log só o nome, o código, a rota (o padrão dela) e o lugar no código, nunca a mensagem, que no erro do banco repete os parâmetros da consulta (P-1120). As recusas com texto (validação, 403, 404, 409) seguem iguais | `cleanRestErrors` em `src/lib/http/cleanRestErrors.ts`, em todas as rotas; nas de item do carrinho, `cleanError`; na junção do login (`/conta/carrinho`, fora da `/api`), `safeErrorFields` e 503. O que o Payload e os plugins registram por dentro não passa por aqui (P-1732); testes `clean-rest-errors` e `payment-clean-logs` |
| Variável faltando para a subida, com o nome e nunca o valor | Ver "Conferências na subida" em [visão geral](visao-geral.md) |
| `PAYLOAD_SECRET` vazio | O Payload não sobe ("missing secret key") |
| Loja no ar só com configuração de produção: tudo definido, nada de teste, os 3 segredos gerados pela loja com 32 caracteres ou mais; eles e a chave do webhook do Mercado Pago, todos diferentes | `stopUnlessReady` em `src/lib/startup/readyToServe.ts`: encerra o processo com a lista de nomes, nunca valores |

## Dado pessoal

| Regra | Como é garantida |
| --- | --- |
| CPF, e-mail, telefone, endereço e a referência da tentativa nunca vão para log | `tests/int/checkout-secrets.int.spec.ts`: a trava que procura o dado pelo nome olha `src/payments/mercadopago/`, `src/lib/checkout/` e `src/app/(app)/checkout/`, e as telas do pedido têm uma lista própria, mais fechada; no resto do servidor vale só a do erro cru, por `safeErrorFields` ou `failedFields` (a fila do pagamento e o teto de recusas: P-2097). `tests/int/order-read.int.spec.ts` (o erro da leitura dos pedidos sai limpo) |
| CPF só o admin lê | `contactFields` em `src/fields/checkoutData.ts` |
| CEP do cliente fora dos logs do frete | `src/lib/shipping/melhorEnvio.ts`, `src/lib/shipping/viaCep.ts` |
| Estado da compra e Confirmação: só a conta dona da compra (D-0093); da entrega, só o primeiro nome de quem recebe e a cidade/UF | `src/lib/checkout/status.ts`, `src/lib/auth/signedInUser.ts`, `src/app/(app)/checkout/confirmacao/[ref]/page.tsx` |

## Pagamento

| Proteção | Onde |
| --- | --- |
| Valor sempre do banco; o navegador não confirma | [Pedido e pagamento](fluxos/pedido-e-pagamento.md) |
| Webhook: assinatura HMAC conferida pelo SDK, `ts` dentro de 5 min e um só, pagamento lido de novo na API | `webhookEndpoint` em `src/payments/mercadopago/webhook.ts` |
| Anti-robô depois de conferir a dona do carrinho, e antes de calcular o valor e de falar com o Mercado Pago | `verifyTurnstile` em `src/lib/turnstile.ts`, chamado no `initiate` |
| Corpo do `initiate` com teto de 16 KB e login antes de ler o corpo; antes dele, um limite (sem login, só o contador de fora do `paymentPix`; com login, o geral `api`) | `guardInitiate` em `src/payments/mercadopago/initiateGuard.ts` |
| Corpo validado com Zod e tetos de tamanho por campo | `inputSchema` em `src/payments/mercadopago/initiate/input.ts` |
| `deviceId`, a identificação do aparelho (vira cabeçalho HTTP): só 1 a 200 caracteres visíveis de ASCII; fora disso, o pagamento segue sem ele | `DEVICE_ID` em `src/payments/mercadopago/initiate/input.ts` |
| Teto de recusas do cartão, contra robô testando cartão roubado: muitas recusas na conta ou no IP pausam só o cartão, e muitas na loja inteira avisam o dono (D-0057, decisão 4). Os números e os casos: [teto de recusas](fluxos/pedido-e-pagamento.md#teto-de-recusas-do-cartão) | `src/lib/rateLimit/cardRefusals.ts`, em `initiatePayment.ts` e `settle.ts`; testes `rate-limit`, `mercadopago-initiate-card`, `checkout-card-errors` |
| Limite do pagamento por conta (`paymentAccount`) e por IP de cada meio (`paymentPix`, `paymentCard`), os 2 depois do login | `consumeAccountLimit` e `consumeLimit` em `src/lib/rateLimit/index.ts`, chamados no `initiatePayment` |
| Conta do Mercado Pago na loja no ar: conferida em `GET /users/me` antes do 1º pagamento de cada servidor; conta de teste (`test_user`), resposta estranha ou o MP sem responder deixam só o pagamento indisponível, com aviso ao dono (D-0057, decisão 2) | `src/payments/mercadopago/account.ts`; testes `mercadopago-initiate-inputs`, `mercadopago-client` |

## Conta e senha

| Proteção | Onde |
| --- | --- |
| Conta não trava por senha errada (qualquer um travaria a conta de outra); o limite por IP + e-mail faz esse papel. Contra quem troca de IP: as senhas erradas contam também só pelo e-mail (o resumo dele), de todos os IPs; passou de 30 numa hora, o dono é avisado (1 vez por hora), sem travar (D-0057, decisão 8). O limite só por IP conta as senhas erradas: a certa devolve o que gastou, e só isso; a recusada por um limite, que nem testou a senha, também (D-0097) | `maxLoginAttempts: 0` em `src/collections/Users/index.ts`; `limitAuth` e `forgetLogin` em `src/collections/Users/hooks/limitAuth.ts`; `src/lib/rateLimit/wrongPasswords.ts` (`wrongPasswords`); teste `auth-limits` |
| Login só da própria loja (P-1720): `POST /api/users/login` vindo de outro site (`Sec-Fetch-Site` diferente de `same-origin` e `none`; sem ele, `Origin` fora da lista `csrf`) dá 403 antes do trabalho e dos limites do login (o limite geral da `/api` já contou). Vale também para a nova senha do "esqueci a senha" (`reset-password`), que entra na conta. Um formulário comum de fora (`multipart` com `_payload`) faria o navegador da cliente entrar na conta de outra pessoa (a do atacante) | `refuseForeignLogin` em `src/collections/Users/hooks/`; `fromForeignSite` (D-0052); teste `auth-limits` |
| Nem o login nem o cadastro dizem se um e-mail tem conta (P-1144, P-1208). Login de e-mail sem conta ou por confirmar: o mesmo 401 da senha errada, com as mesmas buscas e o mesmo PBKDF2. Cadastro: a mesma resposta com ou sem conta (200 quando o pedido é aceito; 400, 403, 429 e 503 não dependem de a conta existir), e o trabalho roda depois da resposta (`after`). O `/conta/codigo` também não diz, nem pelo tempo: toda recusa de um pedido no formato faz o mesmo trabalho e sai no mesmo tempo mínimo ([código do e-mail](#código-do-e-mail)). O "esqueci a senha" também: a mesma resposta com ou sem conta, e o trabalho roda depois dela (P-1320) | `guardLogin` e `refuseUnconfirmedEmail` em `src/collections/Users/hooks/`; `signUp` em `src/lib/auth/account.ts`; `forgotPasswordHandler` em `src/lib/auth/passwordReset.ts`; testes `account-signup` e `account-reset` |
| Anti-robô nos formulários que mandam e-mail (D-0057, decisão 7): cadastro, reenviar o código, "esqueci a senha" e contato só seguem com o token do Turnstile aceito, do site e do formulário certos (P-1721; no contato, depois do limite por IP; nos outros 3, depois do limite geral `api` e antes do limite da cliente; sem token, 403 com o texto do anti-robô, nada gravado nem mandado). O "esqueci a senha" do painel leva à tela da loja. O contato nunca manda e-mail a endereço digitado: o e-mail do formulário com `{{...}}` no destino, na cópia, na cópia oculta ou no remetente não sai (o "responder a" pode) | `isHuman` em `src/lib/humanCheck.ts`; `src/lib/forms/contactGuard.ts`; `src/components/Turnstile/useHumanToken.ts`; `src/components/admin/ForgotPasswordView.tsx`; testes `account-signup`, `account-reset`, `contact-guard`, `account-screens`, `contact-form` |
| Uma regra de e-mail só, com até 254 caracteres: cadastro, troca de e-mail, código, Entrega e o campo da conta (painel e API, no e-mail que entra ou muda) aceitam e recusam os mesmos endereços, nas telas e no servidor. No contato e na novidade por e-mail da home, a regra está no campo da tela | `emailSchema` em `src/lib/emailRule.ts`; `validateEmail` em `src/collections/Users/hooks/`; teste `email-rule` |
| [Código do e-mail](#código-do-e-mail) (D-0047): 6 dígitos, 15 min, 5 tentativas, só o resumo no banco (HMAC com o segredo e o id da conta) | `src/lib/auth/emailCode.ts`, `src/lib/auth/account.ts`, `src/lib/auth/password.ts` |
| [Senha mínima](#senha-mínima) no servidor (D-0034): 15 caracteres no painel, 8 na conta da cliente, até 64, sem senha comum | `passwordProblem` e os textos aprovados (`PASSWORD_MESSAGES`) em `src/lib/auth/passwordPolicy.ts`, lista em `src/lib/auth/commonPasswords.ts`; `enforcePasswordPolicy` em `src/collections/Users/hooks/enforcePasswordPolicy.ts`; testes `password-policy`, `password-policy-api` e `auth-limits` |
| [Sessão roubada](#sessão-roubada) da cliente não toma a conta: trocar a senha ou o e-mail pede a senha atual. O admin troca sem ela (P-1735) | `requireCurrentPassword` e `keepEmail` em `src/collections/Users/hooks/`; `src/lib/auth/emailChange.ts`; teste `account-change` |
| A sessão dura 14 dias (`tokenExpiration`), a mesma da cliente e do admin; no painel, o uso a renova (`refresh-token` do Payload, que a loja não chama); um prazo menor para o admin está em decisão (P-1705) | `auth` em `src/collections/Users/index.ts` |
| Cookie de login com `Secure` em produção (o dev e o e2e rodam em `http://localhost`) e `SameSite=Lax` | `auth.cookies` em `src/collections/Users/index.ts` |
| A chave da sessão viaja só no cookie de login (`HttpOnly`): nenhuma resposta da `/api/users` a repete no corpo (login, "quem sou eu", sessão renovada, senha nova), nem a Local API. Teste que precisa dela: `tests/helpers/session.ts` | `auth.removeTokenFromResponses` em `src/collections/Users/index.ts`; teste `account-session-token` |
| Pedido com `Origin` de fora da lista `csrf` (o `serverURL`) não usa o cookie de login. Sem `Origin`, o Payload ainda o aceita de um subdomínio (`Sec-Fetch-Site: same-site`) e de uma navegação de leitura vinda de outro site: por isso a rota que muda dado só com o cookie, e a que entra na conta, usam `fromForeignSite`, mais fechado. Link do "esqueci a senha" absoluto, sempre no `serverURL` (nunca o `Host` do pedido: quem pede o e-mail não escolhe para onde o link leva), com o token depois do `#` (não chega a log de servidor) | `serverURL` em `src/payload.config.ts`; `resetLink` em `src/lib/auth/passwordReset.ts` |

### Código do e-mail

- Confirma só com a senha atual da conta, conferida antes de gastar tentativa: quem troca a senha de uma conta por confirmar não recebe o código, quem recebe o código não sabe a senha, e quem não sabe a senha não gasta as tentativas da dona. As duas gravações da confirmação pedem que a senha guardada ainda seja a conferida.
- Toda recusa de `/conta/codigo` a um pedido no formato (e-mail, código de 6 números e senha) responde o mesmo 400 no mesmo tempo mínimo, 1 s contado do começo do pedido (`CODE_REFUSAL_MS` em `src/lib/auth/steadyTime.ts`), e as recusas sem gravação fazem as mesmas idas ao banco (uma busca, um PBKDF2 e uma troca que não acha a linha): conta confirmada, por confirmar e e-mail sem conta não se distinguem pelo tempo. O pedido fora do formato recebe o mesmo 400 na hora, e o barrado pelo limite, 429, os dois sem procurar a conta: nenhum depende de ela existir. Testes `account-signup` e `steady-time`.
- Quantos e-mails saem por endereço: [cotas dos e-mails da conta](../05-backend/rotas-e-api.md#cotas-dos-e-mails-da-conta).
- A conta por confirmar troca nome e senha só depois de o código novo sair, numa troca atômica que nunca escreve em conta que confirmou no meio.
- O e-mail não leva nada do que a pessoa digitou.
- A senha nova pelo link do "esqueci a senha" confirma a conta por confirmar e tira dela o nome do cadastro (`refuseUnconfirmedEmail`): o nome da conta preenche a Identificação da compra, e quem o digitou não provou ser a dona do e-mail.

### Senha mínima

- A lista de senhas comuns tem 2 mil. Também não vale o próprio e-mail nem o nome antes do @. Sem regra de composição.
- Vale no cadastro (também o 1º admin, pela tela de primeiro acesso do painel: 15), na troca e na nova senha do "esqueci a senha". Troca em lote (sem id): a regra do painel, para quem for.
- Só pedidos de fora (REST e painel): a Local API não passa pela regra. Senha antiga não é conferida (só a que é definida).
- Token do "esqueci a senha" que não existe ou venceu: só a recusa do Payload, sem a regra, que contaria se o token vale e se é de admin.
- Senha recusada não gasta o limite de cadastros do IP (a regra vem antes dele), nem o pedido sem o anti-robô (gasta só o contador de fora, P-2078).

### Sessão roubada

- **Só da cliente.** O admin troca a própria senha e o próprio e-mail sem a senha atual, e a troca de e-mail dele não manda aviso: quem tem a sessão do admin tem a conta. As 2 etapas e o prazo da sessão dele são a P-1705; o resto, a P-1735.
- A troca de senha da cliente pede a senha atual; a de e-mail, a senha atual e um código mandado ao endereço novo. Nas duas, a senha errada gasta o limite do login da conta; a certa devolve (D-0052).
- Com a troca de e-mail confirmada, o e-mail antigo recebe o aviso, e o link do "esqueci a senha" pendente perde o valor. As duas trocas encerram a sessão nos outros aparelhos ([controle de acesso](controle-de-acesso.md)).
- A conta por confirmar que ocupava o endereço (qualquer pessoa cadastra qualquer endereço) sai com a troca confirmada.
- O pedido de troca para um endereço com dona deixa o mesmo rastro que para um livre, só sem o envio.

## Limites e tetos

| Proteção | Onde |
| --- | --- |
| Limite de pedidos por IP (Postgres, vale para vários servidores; conexões próprias, separadas das da loja; banco fora do ar: o contador em memória do servidor assume, com o aviso `limites-na-memoria` ao dono, no máximo 1 por hora (P-2079); se o Payload nem subiu, o pedido segue sem contar e a rota responde o erro dela) em login (também por IP + e-mail), cadastro, "esqueci a senha", contato, carrinho, busca (sugestões e a página `/shop?q=`), estoque, frete, checkout, pagamento, as rotas de `/conta` (menos a de sair) e todo pedido à `/api` (leitura com `apiRead`; os gerais e o do carrinho barram na memória depois de gastos). Nas rotas com login ou anti-robô, o limite da cliente conta só depois deles; antes, o contador de fora, com os mesmos números (P-2078, D-0098) | Os números em `LIMITS` (`src/lib/rateLimit/index.ts`), tabela `rate_limits` (só o nome do limite e um HMAC da chave, com segredo derivado do `PAYLOAD_SECRET`; as linhas vencidas saem pela fila a cada hora, [dados pessoais](dados-pessoais.md)); `src/lib/http/apiGuard.ts`; testes `rate-limit`, `auth-limits`, `route-limits`, `api-guard`, `cart-limits`, `catalog-page` |
| IP do cliente do cabeçalho da hospedagem (`TRUSTED_IP_HEADER`, obrigatório em produção: sem ele o app nem sobe, porque o `x-forwarded-for` sem proxy vem do cliente); IPv4 escrito como IPv6 volta a IPv4; IPv6 contado por bloco /64. Na loja no ar, pedido sem o IP: 503 sem cache, sem contar (nunca a chave única de todos), com erro no log e aviso ao dono no máximo 1 vez por hora (P-1136); a leitura de `/api/media/file/` sem cabeçalhos segue sem contar, exceção que ficou do otimizador de imagem: em produção ele já não lê foto do próprio servidor (P-2306) | `clientIp` e `checkTrustedIpHeaderAtStartup` em `src/lib/rateLimit/clientIp.ts`; `consumeLimit` em `src/lib/rateLimit/index.ts`; testes `no-client-ip` e `client-ip` |
| Teto de corpo em toda escrita na `/api` (1 MB; 10 MB só no upload das fotos pelo admin, conferido pelo Payload (`payload.auth`); 16 KB no carrinho), antes de o Payload ler; só o `POST` de verdade do `initiate` segue para o guarda dele (outro método e o cabeçalho de troca de método, que o Payload transforma em `GET` e lê antes, passam pelo geral); quem fica fora do limite geral: [rotas e API](../05-backend/rotas-e-api.md) | `withApiGuard` em `src/lib/http/apiGuard.ts` |
| Tetos da leitura na `/api` para quem não é admin (`depth`, `limit`, paginação, junção, tamanho da busca; 400 sem cache): os números em [rotas e API](../05-backend/rotas-e-api.md) | `src/lib/http/readCaps.ts`; teste `api-reads` |
| Otimizador de imagem com lista fechada de origens e tetos de tamanho | `imagesConfig.ts`; teste `images-config` |
| Endereços salvos com teto, por conta e por campo: os números em [modelo de dados](modelo-de-dados.md) | `withAddressLimits` em `src/collections/Addresses.ts` |

## Carrinho e API

| Proteção | Onde |
| --- | --- |
| Muitas edições no mesmo carrinho não param a loja: fila sem conexão do banco e espera com prazo; passou, 409 ([espera pela trava](fluxos/carrinho.md#espera-pela-trava)) | `src/collections/Carts/cartQueue.ts`; `CART_LOCK_WAIT_MS` em `src/collections/Carts/lockCart.ts` |
| Segredo do carrinho no cabeçalho, não na URL | `cartSecretFromHeader`; patch do plugin |
| Dono do carrinho (`customer`) só pelo servidor ou pela própria conta logada pondo a si mesma ao criar o carrinho (a cliente logada que cria sem dono fica com o da conta: `accountCartOnCreate`, P-2050) (ninguém troca o dono depois; o de convidado passa para a conta só pela junção do login, com as recusas dela); outra conta ou convidado: o valor enviado é ignorado. Data da compra (`purchasedAt`) só pelo servidor | `ownCustomer` e `withCartServerFields` em `src/fields/cartServerFields.ts`; `accountCartOnCreate` em `src/collections/Carts/accountCartOnCreate.ts` |
| GraphQL desligada | `graphQL.disable` em `src/payload.config.ts` |
| Versões (rascunho e histórico), travas de edição e preferências do painel só do admin | `readVersions` em páginas, produtos e variações; `src/access/adminOnlyDocumentLocks.ts`; `src/access/adminOnlyPreferences.ts` |

## Acesso

Ver [controle de acesso](controle-de-acesso.md). Um só admin, a conta do dono; ninguém é promovido de cliente a admin (D-0035). Rotas internas:

| Rota | Guarda |
| --- | --- |
| `POST /next/seed` | 403 em produção; fora dela, só admin logado |
| `GET /next/preview` | `PREVIEW_SECRET` e admin logado |
| `GET /next/exit-preview` | Aberta: só desliga o modo rascunho |
| `?redirect=` do login e do cadastro da loja | Só caminho da própria loja, sem o `#`, e nunca o painel nem a saída; o caminho é resolvido como o navegador o resolve (`redirectOf` em `src/components/Account/pageSetup.ts`, D-0052) |
| `POST /conta/sair`, `POST /conta/desistencia`, `POST /checkout/anterior`, `POST /checkout/pix-aberto`, `GET /checkout/estado` (o cookie Lax vai na navegação vinda de fora), `POST /carrinho/frete`, `POST /api/{products,variants}/:id/estoque` (o "Ajustar estoque" do painel) e `POST /api/avisos-por-email/:id/resolvido` (o "Já resolvi" do painel) | Só da própria loja: `Sec-Fetch-Site` diferente de `same-origin` e `none` dá 403; sem ele, uma `Origin` fora da lista `csrf` dá 403; sem nenhum dos dois o pedido passa, porque não veio de um navegador (na saída, o 403 sai sem `Set-Cookie`; D-0052) |
| As telas de saída do painel (`/admin/logout` e `/admin/logout-inactivity`, do Payload) | Abertas a partir de outro site (`Sec-Fetch-Site` diferente de `same-origin` e `none`): redirecionam à `/logout` da loja, que pergunta antes de sair (`src/proxy.ts`, D-0052). A conferência é no caminho decodificado, em minúsculas e sem segmentos vazios, como o Next e o Payload o resolvem (P-1725), com folga de propósito: vale para qualquer segmento depois de `admin`, e a codificação inválida de um caminho do painel conta como saída |

## Cabeçalhos

| Proteção | Onde |
| --- | --- |
| Em toda resposta (loja, painel, API, 404), D-0033: `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `X-Frame-Options: SAMEORIGIN` (a prévia ao vivo do painel abre a loja num iframe), `Permissions-Policy` sem câmera, microfone, localização e tópicos de anúncio | `securityHeaders` em `securityHeaders.ts` (raiz), ligado no `headers` do `next.config.ts` (regra `/:path*`); testes `tests/int/security-headers.int.spec.ts` e `tests/perf/security-headers.prod.spec.ts` |
| Exceção: os redirecionamentos do `redirects.ts` (`/home`, `/products/:slug`, o do Internet Explorer) saem sem esses cabeçalhos, porque o Next não aplica o `headers()` a eles. A resposta não tem corpo, e o HSTS chega pelas outras respostas | `redirects.ts`. O teste `tests/perf/security-headers.prod.spec.ts` só confere o destino e a falta do `X-Powered-By`; a falta dos outros cabeçalhos foi vista no PC (P-1739) |
| HSTS (2 anos) só no build de produção (`NODE_ENV=production`), sem `includeSubDomains` nem `preload` até o domínio estar decidido | `securityHeaders.ts` |
| Sem `X-Powered-By` (o Payload mandaria `Next.js, Payload`) | `poweredByHeader` no `next.config.ts` |
| CSP bloqueando, rígida no checkout e na conta e básica na vitrine: [CSP](#csp) | `src/lib/csp.ts`, `src/proxy.ts`, `src/instrumentation-client.ts`; testes `tests/int/csp.int.spec.ts`, `tests/int/proxy.int.spec.ts`, `tests/perf/security-headers.prod.spec.ts` |

### CSP

`Content-Security-Policy`, bloqueando (D-0053). São duas políticas, e o painel fica sem ela:

| | Rígida | Básica |
| --- | --- | --- |
| Onde | Checkout, conta, pedidos e as telas de entrar, cadastrar, recuperar a senha e sair | A vitrine |
| Páginas | Renderizam a cada pedido (`dynamic = 'force-dynamic'` onde seriam estáticas) | Podem ser estáticas |
| Scripts | Nonce novo a cada pedido e `strict-dynamic`: os do Mercado Pago e da Cloudflare entram pelos da loja. Sem `unsafe-inline` nem `eval` | Os da loja, com o inline (página estática não tem nonce), e o do anti-robô da Cloudflare, porque o formulário de contato fica numa página da vitrine |
| Molduras (`frame-src`) | Qualquer `https:`: no desafio do 3DS, a página do banco abre dentro da moldura, em domínios que mudam sem aviso | Da própria loja e do anti-robô |
| `base-uri` | `'none'` | `'self'` |
| Conexões, imagens e fontes | Também do Mercado Pago (e as conexões, da Cloudflare) | Só as da loja |

Iguais nas duas: `object-src 'none'`, `form-action 'self'`, `frame-ancestors 'self'`, as fotos do Cloudinary e o estilo inline (o formulário do cartão e o `inlineCss` o usam). O `eval` só vale no dev.

**Por que alguns links abrem a página de novo.** O documento guarda a política da página que o abriu:

- "Finalizar compra" e "Entrar"/"Olá" do cabeçalho e da gaveta, "Minha conta" e "Meus pedidos" do rodapé e "Ver meu pedido" da Confirmação são links comuns (carga nova).
- O "Sair" da gaveta e o do menu da conta também abrem a `/logout` numa carga nova (`requestSignOut`): o roteador guardaria na memória as telas da conta (D-0091).

**O "Voltar" depois de sair (D-0091).** O navegador guarda a página inteira na memória e a devolve sem carregar nada. Toda página se esconde ao ser deixada. Na volta, a que tem dados de uma conta só reaparece se `/api/users/me` confirma a mesma conta; a de uma visitante, se nenhuma conta entrou nem saiu depois dela, porque o carrinho e o CEP passam a quem entra. Senão recarrega, ainda escondida (`useStoredPageGuard`, `src/providers/Auth/useStoredPageGuard.ts`). A página aberta com dados de uma conta, ou sem saber de quem são, também some quando uma conta entra ou sai em outra aba, e só reaparece se o servidor confirma a mesma; se a conta saiu e ninguém entrou, e a tela acompanhava um pagamento, abre a Confirmação dele, que pede o login (se entrou outra conta, ou o servidor não respondeu, a página só recarrega: é o que o código faz hoje, em revisão na P-2092); um pagamento em envio ou a página do banco aberta terminam antes (`src/providers/Auth/pageBusy.ts`).

**De quem são os dados da página.** Quem está logado e de quem são os dados à vista são duas coisas. Toda página que só abre com login diz a conta dos dados que o servidor pôs nela (`PageOwner`, `src/providers/Auth/PageOwner.tsx`; cobra: `tests/int/account-login-gate.int.spec.ts`); se o servidor diz ao navegador que é outra, ou ninguém, ela some e recarrega; sem resposta (internet ruim), segue à vista e pergunta de novo até saber, para quem não saiu não perder a página. A aba de uma visitante segue aberta quando uma conta entra em outra aba, com o que foi digitado, e passa a ser dessa conta: some quando ela sai. O que a aba guardou da Entrega é conferido a cada carga e a cada aviso de outra aba (`forgetDataOfOthers`, `src/providers/Auth/storedData.ts`): sai com um "Sair" que a aba ainda não tinha visto, ou quando entra outra conta; a sessão que só venceu não apaga nada. O CEP do frete e a junção do carrinho que chegam depois de um "Sair" não são mais gravados no aparelho.

**A saída que ainda não terminou.** Entre o clique em "Sair" e a resposta, um cookie de 2 minutos guarda o pedido (`src/components/Account/signOutRequest.ts`): com ele, as páginas da conta nem são montadas (`signedInOrLogin`), e qualquer outra leva à `/logout`. Em https, o nome tem o prefixo `__Host-`, que um subdomínio não consegue gravar.

O navegador também não guarda nenhuma resposta com dado da cliente (D-0096): a `/api` inteira, também nos erros (`neverStored`; teste `api-guard`), as rotas de `/conta` e de `/checkout` e as páginas da conta e do checkout saem com `no-store` (nas da conta, o do próprio Next, que as monta a cada pedido). Conferido no Chromium e no Firefox, com a página lenta, no que a cliente leu em 8 páginas (`tests/perf/sign-out-cache.prod.spec.ts`).

**O que o proxy cobre.**

- Não põe a política em `/api`, `/admin`, `/_next/static`, `/_next/image`, `favicon.ico` nem pelo prefetch do `Link` (`next-router-prefetch`); `/apito` passaria. No `/admin`, ele só cuida da saída aberta por outro site (tabela de "Acesso").
- O pré-carregamento do navegador (`Purpose: prefetch`) passa, porque o documento dele é o que a navegação usa e precisa da CSP.
- O caminho codificado (`/%63heckout`) também ganha a rígida; decodificação inválida, rígida.
- Na zona rígida, a `Content-Security-Policy` enviada pelo navegador no pedido é apagada antes do Next, que leria o nonce dela. Na vitrine o pedido segue como veio: a política básica não usa nonce.

**Outros dois cuidados.**

- O Zod valida sem `eval` (`jitless`, ligado em `src/instrumentation-client.ts`, antes dos componentes): a política proíbe o `eval` fora do dev.
- O 404 de endereço sem rota (`global-not-found.tsx`) também renderiza a cada pedido (`connection`): na zona rígida (`/checkout/xyz`) ele leva o nonce, e os scripts dele não são bloqueados.

## Dependências

| Regra | Onde |
| --- | --- |
| O pnpm prefere versão publicada há 1 dia ou mais (a proteção de fábrica dele). A regra de 7 dias da loja saiu em 23/12/2026 (D-0079) | [dependências](../09-engenharia/dependencias.md) |
| Patch no plugin de e-commerce registrado | `patches/@payloadcms__plugin-ecommerce@3.97.0.patch` |

## O que falta

O texto de cada uma, a etapa e o que bloqueia o lançamento estão em [pendências](../02-planejamento/pendencias.md).

| Lacuna | Pendência |
| --- | --- |
| Conta: garantir que nada desfaz uma troca de senha ou de e-mail (que só a loja escreve avisos nela fechou com a P-1302) | P-1183 |
| Painel: 2 etapas e o prazo da sessão; o destino do login; o 1º acesso na produção | P-1705, P-1726, P-2407 |
| Origem atrás do proxy, o cabeçalho do IP e os números dos limites com tráfego real | P-2306, P-1701 |
| Conta: o link de senha nova pendente depois de uma troca de senha; a conta do admin; o aviso de senhas erradas; a conta do dono com os dois papéis; reforços pequenos; testes e comentários que prometem mais do que cobram | P-1734, P-1735, P-1736, P-1737, P-1738, P-1739 |
| Limite próprio da troca de senha; o log que o Payload e os plugins escrevem por conta própria | P-2077, P-1732 |
| Hospedagem: loja fechada até abrir, um endereço só, limites na borda, logs de acesso | P-2320, P-2321, P-2307, P-2301 |
| Alarme de erro e de subida recusada, com volta à versão anterior | P-2310 |
| Backup do banco e recuperação testada | P-1706 |
| Chave com espaço no meio recusada na subida | P-1727 |
| Catálogo grande: a busca e a home leem tudo | P-1702 |
| E-mails da conta na fila, no lugar do `after` do Next | P-1162 |
| CSP: fechar o `frame-src` depois do desafio do 3DS real (P-2425) | P-1192 |
| HSTS com `includeSubDomains` e `preload`, depois de decidir o domínio | P-1704 |
