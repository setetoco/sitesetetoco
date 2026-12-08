# Etapa 10 — Frete: desenho

> Histórico, só leitura: registro do que aconteceu, não regra. Em conflito, vale a documentação de regra ([índice](../../../README.md)). Movido para `docs/historico/` em 08/12/2026; os caminhos citados aqui são os da época.

Data: 13/11/2026. Escopo 14 (logística e frete). Protótipo: `docs/prototypes/carrinho.html` (módulo "Calcular entrega"). Regras visuais e de texto: `docs/design.md`. Stack: Melhor Envio (sandbox no dev) + ViaCEP (`docs/stack.md`).

## Intenção

No carrinho, o cliente digita o CEP e vê, antes de qualquer dado pessoal, quanto custa e quando chega cada forma de envio, e o total já com o frete. É a base que o checkout (etapa 11) usa para cobrar o frete.

## Decisões do dono (13/11/2026)

1. Só **Correios** agora: **PAC** e **SEDEX**, cotados pelo Melhor Envio. Transportadoras (ex.: Jadlog) depois: ligar um serviço deve ser marcar uma opção no painel. **Motoboy** depois, à parte (não passa pelo Melhor Envio).
2. Os pacotes saem de **Santo André (SP)**; o CEP de origem é um campo do painel.
3. **Sem frete grátis.** Os textos e a barra de "frete grátis" de exemplo saem.
4. O frete aparece **só no carrinho** (`/carrinho`), como no protótipo; não na página de produto.
5. **1 dia útil** para postar, somado ao prazo do Correios; campo do painel.
6. **Com seguro**: o valor dos produtos é declarado na cotação (`insurance_value`).
7. Conta do Melhor Envio: no desenvolvimento, uma conta do **sandbox** com um e-mail só para testes (o dono já criou a conta e gravou `MELHOR_ENVIO_TOKEN`, `MELHOR_ENVIO_ENV=sandbox` e `MELHOR_ENVIO_CONTACT_EMAIL` no `.env` e no `.env.test`, 13/11/2026). No lançamento, a conta oficial com o **e-mail da loja**: trocar token, ambiente e e-mail de contato (cabeçalho `User-Agent` exigido pelo Melhor Envio) na configuração do servidor, sem código (roadmap, etapa 24).

## Metas

1. Módulo "Calcular entrega" do `/carrinho` fiel ao protótipo, nos 3 estados: digitar o CEP → calculando → opções (rádios PAC/SEDEX com preço, "N a M dias úteis" e "chega até <data>"); depois de calcular, o campo dá lugar ao rótulo "Entrega para" e a uma caixa de 44 px com o CEP ("09010-000"), a cidade/UF ("Santo André/SP") e "Alterar" (decisão do dono, 16/11/2026, no lugar do chip/faixa única do protótipo: mesmas caixas do campo, o resumo não pula).
2. Resumo do pedido: linha "Entrega" ("Calcule pelo CEP" → nome e preço da opção escolhida) e Total = subtotal + frete escolhido. A barra do celular mostra o mesmo total.
3. Cotação só no servidor: o navegador manda CEP, itens e quantidades; o servidor lê peso, medidas e preço do banco (só publicado), chama o Melhor Envio e devolve as opções. Nenhum valor de frete vem do navegador.
4. Ajustes no painel (global novo "Frete", `shipping`, no grupo Catálogo): CEP de origem, dias para postar, serviços ligados (seleção de várias opções, PAC e SEDEX, os dois marcados por padrão). A lista de serviços possíveis fica no código, com o id do Melhor Envio (PAC = 1, SEDEX = 2); ligar uma transportadora depois = acrescentar uma linha nela e marcar no painel. Leitura e edição só do admin (o CEP de origem não vai ao navegador); a loja lê no servidor. Salvar não precisa revalidar página (a cotação lê o global a cada pedido).
5. Cadastro: SKU, peso e medidas obrigatórios para publicar (produto sem variações e cada variação publicada; produto com variações não precisa dos seus), no padrão de `withPriceValidation` (`src/fields/price.ts`: só valida ao publicar, rascunho pode ficar sem). A variação ganha peso e medidas próprios (coleção do plugin, por `variantsCollectionOverride` em `src/plugins/index.ts`). A ficha e a linha "unidade · N g" da página de produto (`src/lib/product/specs.ts`, `ProductView.client.tsx`) mostram os da variação escolhida, ou os da variação padrão antes da escolha (hoje mostram os do produto). Texto de ajuda no painel: "Peso e medidas do pacote já embalado".
   - Efeito em quem publica sem esses campos: o seed (`src/endpoints/seed/`), as fixtures dos testes (`tests/helpers/catalogFixtures.ts`, os `payload.create` de `tests/int/`) e os e2e que publicam pelo painel (`tests/e2e/frontend.e2e.spec.ts`, `admin*.e2e.spec.ts`) passam a gravar SKU, peso e medidas.
   - Linha antiga já publicada sem peso ou medidas (só existe no banco de dev): a cotação não a adivinha; responde "agora não" e registra no servidor qual produto falta (sem dado do cliente).
6. Saem: a barra de frete grátis do mini-carrinho (`EXAMPLE_FREE_SHIPPING_CENTS`, `src/components/Cart/MiniCart.tsx`), o "Entrega: calculada na próxima etapa" (`src/components/Cart/CartSummary.tsx`) e os textos "Frete grátis acima de R$ 199" do exemplo (`src/endpoints/seed/homeExamples.ts`: trocar por "Envio pelos Correios para todo o Brasil").

## Fora (não construir)

- **Etapa 11 (checkout):** tela de entrega com endereço completo, cobrar o frete no pagamento (`cartCharge` soma o frete recotado no servidor), guardar endereço e serviço na transação e no pedido.
- **Etapa 14 (admin):** comprar e imprimir etiqueta pelo site. Na 1ª venda, a etiqueta é comprada à mão no painel do Melhor Envio.
- **Etapa 17 (segurança):** limite de pedidos por IP na rota de cotação (anotar lá, junto com busca e estoque).
- **Depois da 1ª venda / à parte:** frete grátis, cupom de frete, motoboy, retirada na loja, rastreio na conta do cliente, cotação na página de produto.
- Sugestões "Complete o axé e ganhe o frete" do protótipo (cross-sell, escopo 10).

## Antimetas (falha mesmo funcionando)

- Prometer prazo ou data que a loja não cumpre (texto inventado, `docs/design.md` Texto).
- Frete que muda entre o carrinho e o pagamento sem aviso.
- Opção de frete pré-marcada contra o cliente (`docs/design.md` Texto 6): nenhuma opção vem marcada; o total só soma frete depois da escolha.
- Carrinho quebrado quando o Melhor Envio ou o ViaCEP cai: o resto do carrinho segue funcionando e a mensagem diz o que fazer.
- Chave do Melhor Envio no navegador ou em log.

## Como funciona

1. **Rota de cotação** (servidor, fora de `/api`, como `/carrinho/estoque`): recebe CEP de destino (8 dígitos, `cepSchema` de `src/lib/brFields.ts`) e itens `{ produto, variação?, quantidade }` (limite de itens como `MAX_STOCK_IDS`). Valida com Zod; cota só as linhas vendáveis (estado "ok" da regra única de `src/lib/cart/rules.ts`); linha indisponível ou acima do estoque já trava o "Finalizar compra" e fica fora da cotação (e do Subtotal: decisão do dono, 03/12/2026); sem linha vendável, não cota.
2. **Melhor Envio** (`POST /api/v2/me/shipment/calculate`, base sandbox ou produção por `.env`): `from` = CEP de origem do painel; `to` = CEP do cliente; `products` = um por item, com peso em kg, medidas em cm arredondadas para cima (cm inteiros: a API encolhe a medida decimal, e pacote declarado menor cota abaixo do custo real), `insurance_value` = preço unitário em reais (regra única de preço vendável de `src/lib/cart/rules.ts`) e quantidade; o Melhor Envio monta os volumes; `services` = os ids ligados no painel. Serviço que volta com `error` (ex.: o PAC não atende Santo André → São Paulo, visto no sandbox em 13/11/2026) não aparece; se nenhum sobrar, mensagem de "sem entrega para este CEP".
   - Valor: o `price` do Melhor Envio (texto, ex.: `"9.94"`) vira centavos inteiros sem passar por `float`. Não usar `custom_price` nem `custom_delivery_range` (ajustes do painel do Melhor Envio): a regra fica no código e no painel da loja. Orientar o dono a não configurar acréscimo de dias ou de preço no painel do Melhor Envio (contaria em dobro).
   - Chave recusada (401/403) ou vencida: mensagem "agora não" ao cliente e erro claro no log do servidor ("token do Melhor Envio recusado", nunca o token). O token do sandbox vence em 13/11/2027 (lido do próprio token em 13/11/2026); o de produção também vence: anotar a data no lançamento (etapa 24) e o alerta no Sentry (etapa 19).
3. **Prazo:** `delivery_range` do Melhor Envio (dias úteis) + dias para postar = "N a M dias úteis". "Chega até <data>": hoje + M dias úteis, pulando sábado, domingo, feriados nacionais (fixos e os móveis da Páscoa) e os da origem (decisão do dono, 13/11/2026): 9/7, Revolução Constitucionalista, feriado do estado de SP (Lei Estadual 9.497/1997), e 8/4, aniversário de Santo André (Lei Municipal 2.634/1967); no fuso de São Paulo (`src/lib/locale.ts`). Funções puras, testadas (`src/lib/shipping/deliveryDate.ts`: `brazilNationalHolidays`, `originHolidays`, `addBusinessDays`).
4. **ViaCEP:** confirma a cidade/UF para a caixa "Entrega para". Se cair, a cotação segue (a caixa mostra só o CEP). CEP que o ViaCEP diz inexistente só vira o erro de campo "CEP não encontrado. Confira os números." quando o Melhor Envio respondeu e também não tem opção (com o Melhor Envio fora é sempre "Não foi possível calcular o frete agora. Tente de novo em instantes.", no carrinho, na Entrega e no pagamento: sem a resposta dele não dá para dizer que o CEP não existe; decisão do dono, 03/12/2026); com opção, é um CEP novo fora da base do ViaCEP e a venda segue sem a cidade (correção da rodada 10B, `src/lib/shipping/quote.ts`). Efeito: um CEP digitado errado, mas dentro de uma faixa que o Melhor Envio cota, mostra preço sem cidade; o checkout (etapa 11) valida o endereço.
5. **Navegador:** guarda o CEP e o serviço escolhido (não o preço) no `localStorage` para a volta ao carrinho (dado funcional, só no aparelho do cliente; leitura e escrita em `try/catch`). Ao voltar ou ao mudar itens/quantidades vendáveis, recota (com espera curta entre mudanças e cancelando a cotação anterior). Se o serviço escolhido sumir na nova cotação, a escolha cai: enquanto sobram opções, a linha "Entrega" volta a "Escolha uma opção" e isso é anunciado ("Escolha uma opção de entrega. Total: R$ …"); com 0 opções ou erro, a linha volta a "Calcule pelo CEP" e o anúncio é só "Total: R$ …". Preço exibido sempre é o da última cotação do servidor.
   - **Tela:** o CEP pelo `BrField` (`docs/design.md`, Formulários 8–9: máscara `#####-###`, teclado numérico, `autocomplete="postal-code"`, erro ligado ao campo); botão "Calcular" marrom (`primary`: ação que não é compra, Componentes); opções como grupo de rádio (`radiogroup`, como a variação da página de produto), cada rádio com nome completo ("Correios SEDEX, 2 a 3 dias úteis, R$ 9,94"); "calculando" com esqueleto que reserva a altura (sem pulo); o resultado ("2 opções de entrega para Santo André/SP") e a troca do total anunciados numa região viva educada; toque ≥ 44 px; ícones só pelo `Icon` da loja (`src/components/ui/icon`). Visual do protótipo; WCAG vale mais que o protótipo.
   - **Mini-carrinho:** só o subtotal, sem frete (o cálculo é no `/carrinho`).
   - **"Finalizar compra"** não espera o frete: a etapa de entrega do checkout (etapa 11) pede o CEP de novo (já preenchido com o do carrinho).
6. **Segredos:** `MELHOR_ENVIO_TOKEN`, `MELHOR_ENVIO_ENV` (`sandbox` | `production`) e `MELHOR_ENVIO_CONTACT_EMAIL` validados na subida, como `src/lib/cloudinaryEnv.ts`; cliente só no servidor (trava como `tests/int/mercadopago-secrets.int.spec.ts`); nomes (sem valores) no `.env.example`. Os e2e apontam o Melhor Envio e o ViaCEP para um servidor falso local por variável só de teste (ex.: `MELHOR_ENVIO_BASE_URL`), recusada em produção.
7. **Docs no mesmo trabalho:** `docs/stack.md` (Melhor Envio e ViaCEP "instalado", variáveis), `docs/design.md` (seção Carrinho: módulo de entrega, textos; sai a nota da barra de frete grátis), `CLAUDE.md` (`test:net` também usa o sandbox do Melhor Envio), `docs/roadmap.md` (etapa 10 ✅; etapa 16: colunas novas de peso/medidas em `variants` e o global "Frete"; etapa 17: limite por IP na cotação; etapa 19: alerta de token recusado; etapa 24: data de validade do token de produção).

## Textos (decididos aqui; o dono pode rever)

- Rótulo: "Calcular entrega"; botão "Calcular"; dica "Prazo conta a partir da postagem." (protótipo) → trocar por "Prazo já inclui 1 dia útil para postarmos." para não esconder o dia de postagem. O número vem dos dias para postar do painel ("N dias úteis"; com 0, a dica some) e a dica só aparece depois da cotação.
- Erros: "Informe o CEP." (vazio, só no "Calcular" ou Enter); "Informe um CEP válido (8 números)."; "CEP não encontrado. Confira os números."; "Não foi possível calcular o frete agora. Tente de novo em instantes."; "Não entregamos neste CEP pelos Correios.".
- Linha "Entrega" do resumo: "Calcule pelo CEP" (sem cotação, com erro ou com 0 opções) → "Escolha uma opção" (com opções, nenhuma escolhida) → "Correios SEDEX" + preço (escolhida). O Total só soma o frete no 3º estado.
- Anúncios da troca do total (região viva educada do resumo): escolher ou trocar a opção → "Total: R$ …"; a escolha que some numa recotação que ainda traz opções → "Escolha uma opção de entrega. Total: R$ …"; com 0 opções ou erro, só "Total: R$ …" (a linha "Entrega" volta a "Calcule pelo CEP").
- Linha do Pix no resumo: sem frete, "R$ X no Pix (5% de desconto)" (como hoje); com frete escolhido, "R$ X no Pix (5% de desconto nos produtos)", com X = produtos com desconto + frete cheio.
- Etiquetas das opções do protótipo: "Econômico" (PAC) e "Mais rápido" (SEDEX) só quando forem verdade na cotação (a mais barata e a mais rápida).

## Total, Pix e parcelas

- **Decisão do dono (13/11/2026): o desconto do Pix vale só nos produtos.** Total no Pix = subtotal com o desconto (`pixPrice` de `src/lib/payment.ts`) + frete cheio. Ex.: produtos R$ 100 + frete R$ 20 → Total R$ 120; no Pix R$ 115.
- Parcelas do cartão sobre o total com frete (escolha minha, padrão das lojas).
- Uma regra só (função pura em `src/lib/payment.ts` ou `src/lib/cart/`) para Total, "no Pix" e parcelas com frete, usada pelo resumo, pela barra do celular e, na etapa 11, pelo `cartCharge`: o valor nunca muda entre o carrinho e o pagamento.

## Escolhas minhas (o construtor pode seguir; o dono pode rever)

1. Rota própria no padrão de `/carrinho/estoque`, sem cache compartilhado (cada cotação depende de CEP e itens).
2. Sem "peso da embalagem" à parte: o painel orienta a cadastrar peso e medidas **já embalado**.
3. Tempo limite de ~8 s na chamada ao Melhor Envio; erro vira a mensagem de "agora não".
4. Testes: `test:int` com o Melhor Envio e o ViaCEP simulados (sem rede); `test:net` com o sandbox de verdade; `test:e2e` com um servidor falso local apontado por variável de ambiente (sem rede, sem instável).

## Provas (além do "Pronto")

- `test:int`: rota (validação, só dado do banco, só linhas vendáveis, serviço com erro some, nenhum serviço, Melhor Envio fora do ar ou lento, chave recusada, ViaCEP fora do ar, CEP inexistente, linha antiga sem peso), preço em centavos sem `float`, prazo/datas com feriados e virada de ano no fuso de São Paulo, regra de publicar sem SKU/peso/medidas (produto e variação), ficha com os dados da variação, regra única de Total/Pix/parcelas com e sem frete, escolha que some na recotação, trava de segredo no navegador.
- `test:net`: uma cotação real no sandbox de Santo André para um CEP de outra UF, PAC e SEDEX com preço > 0.
- `test:e2e`: digitar CEP → opções → escolher → total muda; alterar CEP; erro de CEP; axe em 1440/320, toque ≥ 44 px, 320 px sem rolagem lateral; teclado nos rádios.
- Screenshots 1440 e 320 do carrinho com frete em `~/Downloads`.
