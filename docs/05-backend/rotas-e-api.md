# Rotas e API

> Objetivo: listar tudo que o servidor responde fora das páginas: as rotas próprias e os endpoints do Payload que a loja usa. · Ler antes de: criar, mudar ou chamar uma rota ou endpoint. · Fonte de verdade de: a lista de rotas e o limite por IP de cada uma; o contrato de cada rota é o código e o comentário do `route.ts`; os números dos limites estão em `LIMITS` (`src/lib/rateLimit/index.ts`).
> Conferido contra o código em: 2027-01-01, commit e36dae17.

## Regras de toda rota própria

1. Fica em `src/app/(app)/<caminho>/route.ts`, fora de `/api` (lá quem responde é o Payload).
2. Só lê o pedido, chama a regra em `src/lib/` ou `src/payments/` e responde. Nada de regra de negócio no `route.ts`. Hoje 4 rotas não seguem (`/checkout/pix-aberto`, `/checkout/tentativa`, `/checkout/anterior` e `/carrinho/estoque`): P-1424.
3. Valida a entrada: o corpo, com Zod e um teto de tamanho (`readBody`); os parâmetros do endereço, com Zod e máximo por campo. Entrada inválida → 400. Ficam fora as rotas de `/next` e a `/busca/sugestoes`, que troca a busca inválida por vazia.
4. Erro do banco ou de serviço de fora → 503 (ou 500), com o log só por `safeErrorFields`, nunca dado do cliente.
5. Diz o `Cache-Control` em toda resposta (ver [cache](../03-arquitetura/cache.md)); as de `/next` não dizem.
6. Começa pelo limite de pedidos por IP (`limitRoute`, `src/lib/rateLimit/route.ts`): passou dele, 429 `{ error }` com `Retry-After` e a frase do limite. Fora: as de `/next` e `/conta/sair`; `/carrinho/frete` recusa antes o pedido de outro site. Nas rotas com login ou anti-robô, o limite da cliente conta só depois deles (P-2078, D-0098, D-0108): o pedido sem conta, de outro site ou sem o anti-robô aceito gasta só o contador de fora do mesmo limite (`OUTSIDE`, com os mesmos números do limite; no pagamento, que ainda não sabe o meio, os do `paymentPix`, o maior), e um robô no IP não tira a vez de quem compra. As do checkout, da troca de e-mail, da desistência e da junção do carrinho fazem isso por `signedInGate`; o cadastro e o reenvio contam antes de tudo o limite geral `api` (o mesmo da `/api`: nenhum pedido chama a Cloudflare sem contar) e conferem o corpo e a regra da senha antes do anti-robô. Na loja no ar, pedido sem o IP do cliente é recusado com 503 (`NO_CLIENT_IP`, P-1136).
7. Rota nova de `/checkout` ou `/conta` declara `maxDuration` de 120 s ou mais; a `/api` tem 300 s (P-1140, `tests/int/max-duration.int.spec.ts`).

## Rotas próprias da loja

| Método e caminho | Entrada | Resposta | Acesso | Limite por IP | Onde |
| --- | --- | --- | --- | --- | --- |
| `GET /busca/sugestoes?q=` | `q` até 64 caracteres | 200 `{ total, items }` (até 5 produtos); `q` fora do formato vira busca vazia; 500 | Público | `search` | `src/app/(app)/busca/sugestoes/route.ts` |
| `GET /carrinho/estoque?produtos=&variacoes=` | Ids inteiros, até 50 no total | 200 `{ produtos, variacoes }` (id → estoque; fora de venda = 0); 400; 500 | Público | `stock` | `src/app/(app)/carrinho/estoque/route.ts` |
| `POST /carrinho/frete` | `{ cep, itens: [{ produto, variacao?, quantidade }] }` | 200 opções; 400 `cep` ou `itens`; 403 `indisponivel` (de outro site, `fromForeignSite`); 404 `naoEncontrado`; 503 `indisponivel` | Público | `shipping` | `src/app/(app)/carrinho/frete/route.ts` |
| `GET /checkout/estado?ref=` | Referência da tentativa (UUID) | 200 `CheckoutStatus` (no `recusado` do cartão, `cartaoPausado: true` quando o cartão da conta está pausado agora pelo teto de recusas, sem o prazo); 400; 401 sem login; 403 (de outro site, `fromForeignSite`: o cookie Lax vai na navegação de fora); 404 (não existe ou é de outra conta); 503 (banco fora, ou o Pix pendente com a leitura do Mercado Pago falhando ou ainda no ar: a tela segue conferindo) | Só a conta dona da compra, logada (D-0093) | `checkoutStatus` e, por conta, `checkoutStatusAccount` | `src/app/(app)/checkout/estado/route.ts` |
| `POST /checkout/pix-aberto` | `{ cartID, contact, delivery, shipping: { service, seenCents, seenMaxDays? } }`, sem CPF nem e-mail (vale o da conta) | 200 `{ reference, pix, days }` (também o Pix vencido há menos que a folga de 2 min, com `pix.vencido: true` pelo relógio do servidor: a tela não mostra o código e segue conferindo, P-1213); `{ reference, acompanhar: true }` (o Pix desta tentativa pago, em análise, ainda sendo gerado com o mesmo checkout, aprovado sem pedido ou em situação que a loja não conhece, no MP, lido agora ou no cancelamento: a tela vai à Confirmação dele, P-1128). Carrinho comprado por esta conta → `acompanhar` da compra, sem ler o MP. Sem Pix que reabra, o cartão desta conta: em curso → `acompanhar`; desafio do 3DS a menos de 41 min → `{ reference, cartao: 'desafio', ate }`; só o liberado (D-0107) → `{ reference: null, cartaoLiberado: true }`. Senão `{ reference: null }`; 400; 401 sem login; 403 (de outro site, `fromForeignSite`); 404; 503 `{ reference: null }` ("não sei": banco ou MP que falhou, ou o teto de 15 s da rota, `OPEN_PIX_CEILING_MS` em `src/lib/checkout/deadline.ts`, passado; o Pix de um checkout mudado que ficou sem cancelar vai à fila) | Só a conta dona do carrinho, logada (P-1152) | `pixOpen` e, por conta, `pixOpenAccount` | `src/app/(app)/checkout/pix-aberto/route.ts` |
| `POST /checkout/tentativa` | `{ cartID, click }` | 200 `{ estado: 'encontrada' \| 'comprado', reference }` ou `{ estado: 'nenhuma' }`; 400; 401 sem login; 404; 503 | Só a conta dona do carrinho, logada (P-1152) | `checkoutAttempt` | `src/app/(app)/checkout/tentativa/route.ts` |
| `POST /checkout/anterior` | `{ cartID }` | 200 `{ estado: 'comprado', reference }`, `{ estado: 'conferindo' }` ou `{ estado: 'livre' }` (não cobra nem cancela; no MP, no máximo 1 leitura a cada 10 s por carrinho: [o pagamento anterior](../03-arquitetura/fluxos/pedido-e-pagamento.md#o-pagamento-anterior-checkoutanterior), P-1112); 400; 401 sem login; 403 (de outro site, `fromForeignSite`); 404; 503 | Só a conta dona do carrinho, logada (P-1152) | `checkoutPrevious` e, por conta, `checkoutPreviousAccount` | `src/app/(app)/checkout/anterior/route.ts` |
| `GET /next/preview` | `path` (só deste site) e `previewSecret` | Liga o modo rascunho e redireciona; 403; 400 sem caminho ou com caminho de fora | Admin logado + `PREVIEW_SECRET` | — | `src/app/(app)/next/preview/route.ts` |
| `GET /next/exit-preview` | — | Desliga o modo rascunho | — | — | `src/app/(app)/next/exit-preview/route.ts` |
| `POST /next/seed` | — | 200 e recria os dados de exemplo; 500 se falhar no meio (o cache é limpo do mesmo jeito, P-2034) | Admin logado; 403 em produção | — | `src/app/(app)/next/seed/route.ts` |

Os tipos de resposta do checkout ficam em `src/lib/checkout/contract.ts` (`CheckoutStatus`, `CheckoutAttempt`, `CheckoutPrevious`); os do frete em `src/lib/shipping/contract.ts`.

### Rotas da conta

Em `src/app/(app)/conta/`, chamadas pelas telas da conta (`src/components/Account/`) e do carrinho. Nas que pedem login ("Logada"), sem conta: 401 "Entre na sua conta para continuar.". Falha do banco: 503, também ao ler o login (`signedInUser`: o `auth` do Payload, sozinho, engole a falha e diria "sem conta").

| Endpoint | Quem chama | Limite por IP | Observação |
| --- | --- | --- | --- |
| `POST /conta/cadastro` | Tela de criar conta (`SignUpForm`) | `api` antes de tudo; `signup` e `signupDay`, depois do anti-robô | `{ name, email, password, turnstileToken }`. Nesta ordem: o limite geral; corpo torto, 400; senha fora da regra, 400 com a frase dela; sem o token do anti-robô aceito, 403 `{ error }` com o texto dele (gasta só o contador de fora do `signup`); os 2 limites. Senão, sempre 200 `{ ok: true }`, antes do trabalho (`signUp` no `after`): e-mail novo cria a conta por confirmar e manda o código; conta por confirmar troca nome e senha junto com um código novo; conta confirmada recebe "você já tem conta" (`src/lib/auth/account.ts`, D-0047) |
| `POST /conta/codigo` | Tela do código | `accountCode` (o código certo devolve o que gastou) | `{ email, code, password }`: o código confirma só com a senha atual da conta. Certo: 200 `{ ok: true }` e a tela entra com a senha. Qualquer outro caso: o mesmo 400, com a frase que aponta o "Reenviar código" e o "Esqueci minha senha"; com o corpo no formato, nunca antes de 1 s do começo do pedido (`CODE_REFUSAL_MS`); com o corpo torto, na hora |
| `POST /conta/reenviar` | Tela do código | `api` antes de tudo; `accountResend`, depois do anti-robô | `{ name, email, password, turnstileToken }`, o mesmo corpo do cadastro (`signUpSchema`). Nesta ordem: o limite geral; corpo torto, 400; senha fora da regra, 400 com a frase dela; sem o token do anti-robô aceito, 403 `{ error }` com o texto dele ([Turnstile](../06-integracoes/turnstile.md)), gastando só o contador de fora; o limite. Senão, sempre 200 `{ ok: true }`, antes do trabalho (`resendCode` no `after`): a conta por confirmar recebe um código novo e, junto com ele, o nome e a senha da tela, pela mesma função do cadastro (`renewPending`), para o código e a senha andarem sempre juntos; sem conta, ou com a conta confirmada, nada acontece |
| `POST /conta/email` | Minha conta (`AccountSettings`) | `emailChange`, depois do login; `loginEmail` com o e-mail da conta (a senha certa devolve o que gastou, D-0052); com a senha certa, `emailChangeAccount` (por conta); depois da resposta, o código que sai gasta `emailChangeTarget` (5 por dia por endereço que recebe, de todas as contas: passou, nada é gravado, o código que a cliente já tem segue valendo, a cota da conta volta e o log diz só o id da conta) | Logada, `{ email, password }`: a senha atual errada dá 400 com a frase. Certa: 200 `{ ok: true }`, e o código vai ao endereço novo depois da resposta; endereço com dona segue o mesmo caminho sem o envio (`requestEmailChange` em `src/lib/auth/emailChange.ts`); conta por confirmar não é dona: o código sai, e a troca confirmada a apaga |
| `POST /conta/email/codigo` | Minha conta | `emailChangeCode` (os números do `accountCode`, num contador próprio), depois do login | Logada, `{ code }`: certo troca o e-mail, encerra a sessão dos outros aparelhos (D-0052), apaga o link do "esqueci a senha" pendente e avisa o e-mail antigo; qualquer outro caso, o mesmo 400 |
| `POST /conta/carrinho` | Entrar, criar conta e nova senha (`useJoinGuestCart`); a loja aberta já logada, com junção pendente ou anotada antes do login (`CartJoinWatch`; no checkout, `useGuestCartResume`) | `cartJoin` | Logada, `{ cartID, secret }` do carrinho de convidado do aparelho: junta-o ao da conta numa transação, com os dois travados (`mergeGuestCart` em `src/lib/cart/mergeGuestCart.ts`). 200 `{ ok, cartID, adjusted }`; 404 para id ou segredo que não casam, ou conta sem o papel de cliente (a só de admin; a do dono tem os dois papéis, P-1737), o mesmo para todos; 409 com pagamento registrado. O `/api/carts/:id/merge` do plugin não existe mais |
| `POST /conta/desistencia` | Tela do pedido (`WithdrawSection`) | `withdrawal` | Logada, `{ pedido, motivo? }` (o código do pedido; o motivo, da lista curta, é opcional). Pedido de outro site (`fromForeignSite` em `src/lib/http/foreignSite.ts`, a mesma regra do `/conta/sair`): 403. Grava a desistência do pedido inteiro só se a situação deixa, numa instrução só, com o aviso ao dono e a confirmação à cliente pela fila, na mesma transação (`requestWithdrawal` em `src/lib/order/withdrawal.ts`, P-1185). 200 `{ ok, pedido, em, nova }` (`em`: a data e a hora do servidor; repetir devolve a mesma, `nova: false`, sem e-mail novo); 404 para pedido de outra conta, que não existe, ou conta sem o papel de cliente (a só de admin; a do dono tem os dois papéis, P-1737); 409 quando a situação não deixa; 503 com falha do banco ou da fila, ou com o pedido preso por outra gravação por mais de 3 s (nada gravado) |
| `POST /conta/sair` | Tela de saída (`/logout`, `useSignOut`) | Nenhum, de propósito: um limite impediria de sair | Pedido que não vem da própria loja (`Sec-Fetch-Site` diferente de `same-origin` e `none`, também `same-site` de um subdomínio; sem o cabeçalho, uma `Origin` fora da lista `csrf`): 403 sem `Set-Cookie` (D-0052). Senão, o cookie da sessão vencido e `no-store`. O pedido que o "Sair" do menu adianta (cabeçalho `SIGN_OUT_EARLY`) só tira a sessão, sem `Set-Cookie`, a menos que o banco falhe: a resposta dele pode chegar com a cliente já de volta à conta. Com cookie: tira só a sessão deste aparelho (`logoutOperation`) e responde 200 `{ status: 'signedOut' }`, também com o banco fora, se o Payload já subiu (loga só nome e código do erro; antes disso a rota falha sem vencer o cookie: P-1323); sem cookie, 200 `{ status: 'alreadyOut' }`. O `/api/users/logout` do Payload segue para o painel |

### Fora dos `route.ts`

O servidor ainda responde (além dos redirecionamentos de `redirects.ts` e do desvio da saída do painel, em `src/proxy.ts`):

| O quê | Limite por IP | Onde |
| --- | --- | --- |
| `robots.txt` (fecha `/admin`, `/api/` e `/next/` aos robôs; sem sitemap ainda, P-1801) | — | `src/app/robots.ts` |
| Busca na página `/shop?q=`: passou do limite, a página mostra a frase do limite no lugar dos resultados ([busca](../03-arquitetura/fluxos/busca.md)) | `catalogSearch` | `src/app/(app)/shop/page.tsx` |

### Estado da compra

`CheckoutStatus.estado`:

| Estado | Quer dizer |
| --- | --- |
| `aguardando` | Pagamento ainda sem resposta final (ou aprovado com o pedido ainda nascendo); no Pix, traz o QR |
| `pago` | Pedido criado; traz `pedido` e, quando há, o `resumo`. O pedido com um problema que Meus pedidos mostra (sem estoque ou pago em dobro, parte devolvida, contestado, desistência pedida) traz `situacao` (`em_analise`, `devolvido_em_parte`, `contestado`, `desistencia`), pela mesma regra (`orderSituation`). A tela lê a `situacao` que não conhece como `em_analise` |
| `em_analise` | Cartão em análise no Mercado Pago, ou o Pix que a última leitura do Mercado Pago achou em análise (sem o código) |
| `recusado` | Recusado; `forma` e `recusa` (a categoria do motivo, `REFUSAL_KINDS` em `src/lib/checkout/cardMessages.ts`) escolhem a mensagem. O `status_detail` cru nunca sai do servidor (P-1132) |
| `expirado` | Pix vencido. Se o carrinho já foi comprado por outra tentativa da mesma conta, traz `compra`, a referência dela (`purchaseReference`), e a tela abre a Confirmação dela |
| `cancelado` | Cancelado, ou pagamento contestado sem pedido, ou reembolsado sem pedido. No Pix cancelado, `compra` como no `expirado`. O pedido pago e depois cancelado traz `pedido`, como o `devolvido` |
| `devolvido` | O valor inteiro do pagamento voltou à cliente. Sem pedido, ela pode pagar de novo. O pedido pago e depois devolvido inteiro traz `pedido`: o carrinho foi comprado, e a tela leva ao pedido, nunca ao Pagamento |
| `sem_cobranca` | Fechada sem resposta do Mercado Pago depois da espera; não é recusa |
| `gerando` | Pix criado sem código, que o Mercado Pago ainda gera (P-1106); nada a pagar ainda, a tela segue consultando |
| `conferindo` | O dinheiro pode ter entrado e a loja confere à mão (aprovado sem pedido, valor diferente: D-0045), ou o Pix pendente desta tentativa num carrinho já comprado por outra ou com dinheiro de outra ainda sem pedido, ou o Pix que o Mercado Pago leu numa situação que a loja não conhece; nunca a promessa do número do pedido nem "pague de novo" |

## Endpoints do Payload que a loja usa

Base `/api`, servidos por `src/app/(payload)/api/[...slug]/route.ts`.

| Endpoint | Quem chama | Limite por IP | Observação |
| --- | --- | --- | --- |
| `POST /api/carts`, `GET /api/carts/:id` | Provider do plugin | `cart` (criar), `apiRead` (ler) | Segredo do convidado no cabeçalho `X-Cart-Secret`. A leitura usa `depth=2` (o teto) |
| `POST /api/carts/:id/add-item`, `update-item`, `remove-item`, `clear` | Provider do plugin | `cart` | Envelopados por `lockCartEdits` |
| `GET` e `POST /api/{products,variants}/:id/estoque` | "Ajustar estoque" do painel (`src/components/admin/StockField.tsx`) | `api` (no `POST`) | Só o admin (403). `GET`: o estoque real, da tabela principal, depois da venda ou do ajuste que ainda está gravando (`readLockedStock`: espera no máximo 5 s, menos que a tela; passou, 500). `POST { delta, reason }`: soma ou tira por diferença (inteiro, até ±100000; motivo da lista `STOCK_REASONS`), sem deixar negativo (409), e grava o histórico (`stockMovements`) na mesma transação; item com estoque vazio conta como 0; pedido de outro site, 403 (`fromForeignSite`); 400 corpo torto, 404 item que não existe ou id fora da regra da loja (`parseDbId`), sem chegar ao banco (`src/collections/Products/stockEndpoints.ts`) |
| `POST /api/avisos-por-email/:id/resolvido` | "Já resolvi", no topo do painel (`src/components/BeforeDashboard/FailedAlerts/index.tsx`) | `api` | Da loja (`failedAlertEndpoints` em `src/payments/jobs/failedAlerts.ts`). Só o admin, e só de dentro da loja (403). `:id` é a tarefa de e-mail que falhou de vez: 200 `{ ok }`, também ao repetir; 404 para qualquer outra |
| `POST /api/payments/mercadopago/initiate` | Tela de pagamento (`src/components/Checkout/api.ts`) | Antes de ler o corpo (`guardInitiate`): sem login, só o contador de fora do `paymentPix`; com login, o limite geral `api`. Depois, por conta (`paymentAccount`), por IP de cada meio (`paymentPix` ou `paymentCard`, o cartão aprovado também gasta) e a pausa por recusas do cartão (`src/lib/rateLimit/cardRefusals.ts`) | Cliente logada, com o carrinho da conta (D-0036); sem conta ou com o e-mail por confirmar, 401 `login`. Ver [pedido e pagamento](../03-arquitetura/fluxos/pedido-e-pagamento.md) |
| `POST /api/payments/mercadopago/confirm-order` | Ninguém | `api` | Nunca cria pedido: o adaptador lança `PaymentError` 409, mas o endpoint do plugin troca por 500 "Error confirming order." (antes disso, 400, 403 ou 404 nas conferências do plugin) |
| `POST /api/payments/mercadopago/webhooks` | Mercado Pago | Nenhum (assinatura e janela de tempo próprias) | Ver [Mercado Pago](../06-integracoes/mercado-pago.md) |
| `GET /api/payload-jobs/run?queue=pagamentos` | O `autoRun` do servidor não passa por aqui; o agendador da hospedagem (etapa 23), com `Authorization: Bearer <CRON_SECRET>` | Nenhum com o segredo (também em `handle-schedules`); sem ele, `apiRead` | Agenda a conferência periódica (a cada 10 min) e a limpeza dos limites (a cada hora), e roda a fila do pagamento (sem `?queue=`, a rota roda só a fila `default`, vazia). Sem o segredo e sem ser o admin: 401 ([controle de acesso](../03-arquitetura/controle-de-acesso.md)) |
| `POST /api/users/login` | Telas de conta (`src/components/Account/`) e o painel | `login` (IP; a senha certa devolve o que gastou, e a tentativa recusada também, D-0097) e `loginEmail` (IP + e-mail; não devolve), e `wrongPasswords` (só o e-mail: só avisa o dono; D-0057, decisão 8) | De outro site: 403 antes do trabalho e dos limites do login (o geral da `/api` já contou) (P-1720, `refuseForeignLogin`). E-mail sem conta ou por confirmar: o mesmo 401 da senha errada, no mesmo tempo (`guardLogin`) |
| `POST /api/users/forgot-password` | A tela "esqueci a senha" da loja; o do painel (`/admin/forgot`) leva a ela, que manda o token | `forgotPassword`, depois do anti-robô | É da loja (`forgotPasswordHandler` em `src/lib/auth/passwordReset.ts`, no lugar do do Payload): sem e-mail, 400 "Informe o seu e-mail."; sem o token do anti-robô aceito (`turnstileToken`), 403 `{ error }` com o texto dele, gastando só o contador de fora; depois, o limite; senão sempre 200, e o trabalho roda depois da resposta: o Payload grava o token e fecha a transação, e só então a loja manda o e-mail (um envio lento não segura conexão do banco) |
| `POST /api/users/reset-password` | A tela da senha nova | `api` | Padrão do Payload, com a regra da senha ([segurança](../03-arquitetura/seguranca.md)). De outro site: 403 antes do trabalho e dos limites do login (o geral da `/api` já contou) (P-1720, `refuseForeignLogin`) |
| `PATCH /api/users/:id` | Minha conta | `api`; a senha atual errada também gasta o `loginEmail` | A cliente troca a senha só com `currentPassword` (400 "Senha atual incorreta."; a certa devolve o que gastou, D-0052; `requireCurrentPassword`), com a regra da senha, e não troca o e-mail por aqui (403, `keepEmail`) |
| `GET /api/users/me` | O provider da conta, o do plugin, a tela da conta e a guarda da página | `apiRead` | Padrão do Payload, sem a chave da sessão no corpo. Com a chave no pedido e sem conta achada, a loja lê de novo (`failUnsureMe`, `signedInUser`): banco fora ou falha que passou, erro (500 ou 503), e a tela pergunta de novo; só a sessão que acabou responde `user: null` |
| `POST /api/users/logout` | Só o painel: a loja sai por `/conta/sair` | `api` | Padrão do Payload |
| `POST /api/users` | Só o admin; a cliente cria conta por `/conta/cadastro` | `api` | Regra de acesso em [controle de acesso](../03-arquitetura/controle-de-acesso.md) |
| `POST /api/users/verify/:id` | Ninguém: a loja confirma o e-mail por código (`/conta/codigo`) | `api` | 404, da loja (`src/collections/Users/index.ts`): o Payload registra a confirmação por link mesmo desligada (`auth.verify`). Teste `api-surface` |
| `POST /api/users/first-register` | Só o painel, na tela de 1º acesso | `api` | Padrão do Payload: cria a primeira conta, enquanto não há nenhuma; com qualquer conta criada, 403 (P-2407). Não entra nela: a chave da sessão não volta nas respostas (`removeTokenFromResponses`), e o cookie desse caminho nasce vazio. O dono entra em seguida pela tela de login, com a senha que criou |
| `/api/addresses` | Provider do plugin; nenhuma tela hoje (P-1301) | `api` nas escritas | Do plugin; regra de acesso em [controle de acesso](../03-arquitetura/controle-de-acesso.md) |
| `POST /api/form-submissions` | Formulário de contato (`src/blocks/Form/Component.tsx`) | `contact` | Só o admin lê os envios. Com `turnstileToken` (não gravado); sem ele aceito, 403. Nenhum e-mail a endereço digitado pelo visitante (`src/lib/forms/contactGuard.ts`) |

Os pedidos da conta não passam pela `/api`: as telas de `src/app/(app)/(account)/` os leem no servidor, por `listMyOrders` e `getMyOrder` (`src/lib/order/read.ts`), sempre filtrando pela conta ([pedido e pagamento](../03-arquitetura/fluxos/pedido-e-pagamento.md)). A desistência grava pela rota `/conta/desistencia`, acima.

Os limites dentro do Payload (`login`, `contact`, `paymentPix`…) são hooks e envelopes que chamam `limitPayloadRequest` ou `consumeLimit` (`src/lib/rateLimit/`); a API local (servidor, seed, testes) não conta, e o admin não conta no `contact`. O `cart` e os gerais (`api`, `apiRead`) são contados na porta da `/api` (abaixo), para todos, também o admin. Os e-mails da conta têm também uma [cota por endereço](#cotas-dos-e-mails-da-conta).

A API GraphQL está desligada (`graphQL.disable` em `src/payload.config.ts`) e as rotas dela saíram: a loja usa só a REST (P-1712).

### O guarda da `/api`

Todo pedido à `/api` passa antes pelo `withApiGuard` (`src/lib/http/apiGuard.ts`).

1. **Leitura** (GET, HEAD, OPTIONS e o `POST` com `X-Payload-HTTP-Method-Override: GET` ou `X-HTTP-Method-Override: GET`): limite `apiRead` por IP.
2. **Escrita** (POST, PATCH, PUT, DELETE): limite geral por IP (`api`, ou `cart` em `/api/carts`).
3. **Teto de corpo**, depois do limite, em tudo que não é GET, HEAD ou OPTIONS (também no `POST` com troca de método): 1 MB em JSON; 16 KB no carrinho; 10 MB no upload das fotos, só para o admin, conferido pelo Payload com `payload.auth` (token falso, cliente ou sem login: o teto geral). Acima dele, 413.
4. **Resposta:** nenhuma fica guardada no navegador, nem a de erro, menos a foto de `/api/media/file/` que veio ([cache](../03-arquitetura/cache.md)).

Ficam fora do guarda (menos do item 4):

- do limite e do teto geral, só o `POST` de verdade do `initiate` (o guarda dele faz as duas coisas: o mesmo `api` com login, o contador de fora do `paymentPix` sem ele, e o teto de 16 KB; outro método ou cabeçalho de troca de método passa pelo geral);
- só do limite, o `POST` de verdade do webhook, o agendador da fila com o segredo e a leitura de `/api/media/file/` sem IP (o otimizador de imagem do próprio servidor).

Passou de qualquer limite: 429 com a frase aprovada, `Retry-After` e sem cache. O limite do pagamento por conta (`paymentAccount`) volta com HTTP 200 e o 429 no corpo, como todo erro do `initiate`. Na loja no ar, sem o IP do cliente: 503 (`NO_CLIENT_IP`, P-1136).

### Tetos da leitura

Para quem não é admin (P-1137, `src/lib/http/readCaps.ts`, em todas as coleções e globais, dentro do Payload):

| Parâmetro | Teto |
| --- | --- |
| `depth` | Até 2 |
| `limit` | De 1 a 100, e `pagination=false` só com esse `limit`. Livres só em `addresses`, em que a regra de leitura já mostra só as linhas da própria conta e o provider do plugin lê todas com `limit=0&pagination=false`; ali a leitura para em 200 linhas (`OWNER_READ_MAX`) |
| `page` | Só algarismos (inteiro de 0 para cima); malformado, recusa |
| Junção | Com limite de 1 a 100 |
| Busca da URL | Até 4.096 caracteres |

- Fora disso: 400 sem cache.
- O teto confere os argumentos da 1ª operação do pedido na coleção ou global da rota, venham da URL (o formulário do `POST` com troca de método vai para ela) ou do corpo JSON que as rotas do id e do global leem (esse corpo ainda é lido, até 1 MB, antes da recusa). Vale também nas escritas (a resposta volta na profundidade pedida).
- O admin e a Local API não têm teto, também quando a Local API roda dentro do pedido da rota (o agendador da fila soltando tarefas presas).

### Cotas dos e-mails da conta

Além do limite por IP, cada endereço tem um teto de e-mails (`reserveEmail` e `QUOTA_RULES` em `src/lib/auth/account.ts`). Na troca de e-mail, a cota é da conta que pede, não do endereço novo, e o aviso ao e-mail antigo não conta. Cada fluxo tem a cota dele, e um não gasta a do outro:

| Fluxo | Espera entre dois e-mails | Teto em 24 horas |
| --- | --- | --- |
| Cadastro, "reenviar" e "você já tem conta" | 1 minuto | 5 |
| Troca de e-mail | 1 minuto | 5 |
| "Esqueci a senha" | Dobra a cada e-mail (1, 2, 4... minutos), até 1 hora | Nenhum: um teto deixaria qualquer pessoa tirar o link da dona por 24 horas |

A reserva é uma troca atômica: dois pedidos ao mesmo tempo mandam um e-mail só. O envio que falhou devolve só a espera, não a vaga do dia.
