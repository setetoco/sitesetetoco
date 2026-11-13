# Etapa 10 — Frete: desenho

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

1. Módulo "Calcular entrega" do `/carrinho` fiel ao protótipo, nos 3 estados: digitar o CEP → calculando → opções (rádios PAC/SEDEX com preço, "N a M dias úteis" e "chega até <data>"); depois de calcular, o CEP vira o chip "Entrega para 09010-000 · Santo André/SP · Alterar".
2. Resumo do pedido: linha "Entrega" ("Calcule pelo CEP" → nome e preço da opção escolhida) e Total = subtotal + frete escolhido. A barra do celular mostra o mesmo total.
3. Cotação só no servidor: o navegador manda CEP, itens e quantidades; o servidor lê peso, medidas e preço do banco (só publicado), chama o Melhor Envio e devolve as opções. Nenhum valor de frete vem do navegador.
4. Ajustes no painel (global novo "Frete", grupo "Loja" ou "Catálogo", à escolha do construtor): CEP de origem, dias para postar, serviços ligados (PAC e SEDEX marcados; lista pronta para mais).
5. Cadastro: SKU, peso e medidas obrigatórios para publicar (produto sem variações e cada variação); a variação ganha peso e medidas próprios; a ficha da página de produto mostra os da variação escolhida (hoje mostra os do produto).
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

1. **Rota de cotação** (servidor, fora de `/api`, como `/carrinho/estoque`): recebe CEP de destino (8 dígitos, `cepSchema` de `src/lib/brFields.ts`) e itens `{ produto, variação?, quantidade }` (limite de itens como `MAX_STOCK_IDS`). Valida com Zod; item fora de venda é ignorado na cotação (a linha já mostra "Produto indisponível").
2. **Melhor Envio** (`POST /api/v2/me/shipment/calculate`, base sandbox ou produção por `.env`): `from` = CEP de origem do painel; `to` = CEP do cliente; `products` = um por item, com peso em kg, medidas em cm, `insurance_value` = preço unitário em reais (regra única de preço vendável de `src/lib/cart/rules.ts`) e quantidade; o Melhor Envio monta os volumes. Só os serviços ligados no painel. Serviço que volta com erro (ex.: CEP fora da área do SEDEX) não aparece; se nenhum sobrar, mensagem de "sem entrega para este CEP".
3. **Prazo:** `delivery_range` do Melhor Envio + dias para postar = "N a M dias úteis". "Chega até <data>": hoje + M dias úteis, pulando sábado, domingo e feriados nacionais (fixos e os móveis da Páscoa), no fuso de São Paulo (`src/lib/locale.ts`). Uma função pura, testada.
4. **ViaCEP:** confirma a cidade/UF para o chip. Se cair, a cotação segue (o chip mostra só o CEP). CEP que o ViaCEP diz inexistente → erro de campo "CEP não encontrado. Confira os números.".
5. **Navegador:** guarda o CEP e o serviço escolhido (não o preço) para a volta ao carrinho; ao voltar ou ao mudar itens/quantidades, recota. Preço exibido sempre é o da última cotação do servidor.
6. **Segredos:** `MELHOR_ENVIO_TOKEN`, `MELHOR_ENVIO_ENV` (`sandbox` | `production`) e `MELHOR_ENVIO_CONTACT_EMAIL` validados na subida, como `src/lib/cloudinaryEnv.ts`; cliente só no servidor (trava como `tests/int/mercadopago-secrets.int.spec.ts`).

## Textos (decididos aqui; o dono pode rever)

- Rótulo: "Calcular entrega"; botão "Calcular"; dica "Prazo conta a partir da postagem." (protótipo) → trocar por "Prazo já inclui 1 dia útil para postarmos." para não esconder o dia de postagem.
- Erros: "Informe um CEP válido (8 números)."; "CEP não encontrado. Confira os números."; "Não foi possível calcular o frete agora. Tente de novo em instantes."; "Não entregamos neste CEP pelos Correios.".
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

- `test:int`: rota (validação, só dado do banco, serviço com erro some, nenhum serviço, Melhor Envio fora do ar, ViaCEP fora do ar), prazo/datas com feriados, regra de publicar sem peso/medidas, resumo com e sem frete escolhido.
- `test:net`: uma cotação real no sandbox de Santo André para um CEP de outra UF, PAC e SEDEX com preço > 0.
- `test:e2e`: digitar CEP → opções → escolher → total muda; alterar CEP; erro de CEP; axe em 1440/320, toque ≥ 44 px, 320 px sem rolagem lateral; teclado nos rádios.
- Screenshots 1440 e 320 do carrinho com frete em `~/Downloads`.
