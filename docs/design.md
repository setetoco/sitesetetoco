# Regras de design

Regras de visual, marca, texto e acessibilidade da loja. Vêm do projeto antigo (ADRs 0006, 0016, 0017, 0019, doc 19, `interface.md`, checklist de ética).

## Arquivos de referência

- Protótipos: `docs/prototypes/` (home, categoria, produto, carrinho, checkout-entrega, checkout-pagamento)
- Tokens do app: `src/app/(app)/tokens.css` (fonte única; ponte shadcn em `globals.css`)
- Auditoria dos protótipos: `docs/design-audit.md`
- Logo e favicon: gerados por `pnpm brand` (`scripts/brand/generate.ts`) a partir de `src/lib/brand.ts` e dos tokens → `public/brand/` (logo claro, escuro e só o símbolo), `public/icon.svg`, `public/favicon.ico`, `public/apple-icon.png` e a geometria do componente `src/components/brand/Logo.tsx`. Não editar os gerados à mão
- Marca (nome, tagline, WhatsApp): `src/lib/brand.ts` · categorias: `src/lib/categories.ts` · pagamento (Pix, parcelas): `src/lib/payment.ts`
- Componentes base: `src/components/ui/` (shadcn: botão, campo, rótulo, toast…) e `src/components/store/` (loja) · vitrine: `/design-system` (só em desenvolvimento)
- Fontes: `src/fonts/` (Inter + Lora via `next/font/local`, ver `FONTES.md`)
- Gate de contraste: `pnpm contrast` (pares de uso + anel de foco; sai com erro se algo falhar; também roda no `test:int`)

## Identidade (decisão do dono)

1. Identidade visual é do dono. Skills de design ajudam em acessibilidade, layout, espaçamento e acabamento; **nunca trocam cores, marca ou estilo**.
2. Protótipo é referência, não fonte de verdade. Em conflito, **WCAG vale mais que o protótipo**. Dados fictícios do protótipo (preços, avaliações, números, WhatsApp) não entram.
3. Paleta: marrom (`#2A1D14`…`#5F4633`), dourado (`#C08A2D`…`#E9C87C`), creme (`#FAF7F1`/`#F0EADF`). Mudou um token → rodar o gate de contraste.
4. Logo: heptagrama {7/3} em traço + nome em maiúsculas com tracking largo (Lora 600) + começo do nome (`wordmarkAccent`, hoje "7") em dourado, itálico e maior + slogan em maiúsculas pequenas (Inter 500). Texto em contorno (fontes OFL), então o logo não depende de fonte; nome acessível = `brand.name` ("Loja 7 Toco"). As fontes do script ficam em `scripts/brand/fonts/` e nunca vão para o site.
5. Favicon: quadrado arredondado `superficie-inversa-elevada` com o heptagrama `destaque-marca` e traço mais grosso. O quadrado separa o símbolo da aba clara e da escura; nada de media query de tema.
6. Fontes: Inter (texto) e Lora (títulos), hospedadas no próprio site (sem CDN de fontes). Preço e tabela sempre com números tabulares (`tnum`).
7. Mood: sóbrio, acolhedor, digno, confiável. Não é premium nem luxuoso.
8. Proibido no visual: caveiras, vermelho-e-preto agressivo, letra gótica, visual esotérico genérico, contador de urgência, escassez fabricada, pop-up agressivo, selo ou credencial inventados, símbolos só da linha de esquerda.
9. Blocos sem dado real (mais vendidos, ofertas, depoimentos, blog, newsletter) ficam ocultos até existir o dado. Nunca avaliação ou número fictício.

## Tokens

1. Cor, raio, sombra e tipografia só por token. Nada de valor solto em componente.
2. Token tem nome pelo papel (`acao-primaria`), nunca pela cor (`marrom-500`).
3. Exceção: onde o CSS não chega (`themeColor`, imagem OG), a cor vai literal com o nome do token em comentário.
4. Tema único (sem dark mode no MVP). O modo escuro do sistema nunca muda a loja; `dark:` só vale dentro de um bloco escuro (`.superficie-escura`).
5. Quatro raios, só os dos protótipos: `miudo` (6 px, selo e amostra), `controle` (10 px, todo controle), `cartao` (16 px, cartão e painel) e `pill` (chip, busca).
6. Texto corrido 16 px. Uma escala de tamanho para a loja toda, checkout incluído: xs…3xl + `mini`.
7. Largura máxima da loja `container-loja` (1240 px); tarefa focada (checkout, conta) `container-estreito` (1080 px). Breakpoints padrão do Tailwind (sem 900 px).
8. Cor de erro nunca como fundo de promoção ou desconto.
9. Decisões completas e auditoria dos protótipos: `docs/design-audit.md`.
10. Um token só existe se algum protótipo de `docs/prototypes/` usa o papel. O valor segue o protótipo, salvo ajuste com motivo escrito no `tokens.css`: WCAG (ex.: `borda-enfase`, `texto-desabilitado`) ou valores unidos (ex.: hero com `radius-cartao`). Novo namespace de token → cadastrar em `src/utilities/tokenScales.ts`.
11. Tokens enxutos (`tests/int/design-tokens.int.spec.ts` confere):
    - Cores quase iguais (ΔE < 3) viram uma só. Mesmo valor com papéis diferentes pode (ex.: `acao-primaria` e `superficie-inversa-elevada`).
    - Nome é papel genérico, nunca de uma página (funil, cabeçalho, miniatura…). Específico só com motivo escrito no `tokens.css` (hoje: alturas do cabeçalho, que reservam o espaço e alimentam o `scroll-padding`).
    - Superfície escura em 3 camadas, como a clara: `superficie-inversa` (rodapé, avisos), `-elevada` (cabeçalho, gaveta), `-realce` (hover, miniatura sem foto).
12. `borda-enfase` (campo, chip, quadro): tom suave, mas ≥ 3:1 sobre base, cartão e elevada (gate). `borda-padrao` é só divisória e contorno de cartão.
13. `texto-desabilitado` também valida 4,5:1. Por isso difere do secundário pela cor (cinza neutro × marrom) e, sempre, por pista fora da cor: fundo elevado, borda tracejada e o motivo em texto ("Esgotado").

## Nomes

1. Tokens (variáveis e utilitários do CSS, como `--color-acao-primaria` e `transicao-suave`) em português.
2. Código em inglês: arquivos, componentes, props, funções, variáveis e tipos.
3. Texto para o cliente e mensagens (inclusive títulos de teste e saída de scripts) em português.

## Componentes

1. Um botão só: `src/components/ui/button.tsx`. Código novo passa `variant` e `size` (`md`, `lg`); as variantes `default`, `outline`, `ghost` e `nav` são do template e saem quando as páginas dele forem refeitas.
2. Hierarquia de botões (o olho acha a compra primeiro; cada nível pesa menos que o anterior):
   - Dourado (`highlight`) = ação de compra: adicionar ao carrinho, finalizar, pagar. **No máximo 1 por tela**: dois dourados competem e nenhum vira o caminho.
   - Marrom (`primary`) = ação importante que não é compra (calcular frete, salvar endereço, entrar).
   - Contorno (`secondary`) = secundária, alternativa ao lado da principal.
   - Link (`link`) = terciária, caminho de saída sem peso de ação.
3. Botão bloqueado usa `aria-disabled` (o botão segue focável); `disabled` vira `aria-disabled`. Bloqueado ou `pending`, o botão não dispara clique nem envia formulário.
4. Carregando (`pending`): mantém a cor da variante, gira o ícone e troca o texto por "Enviando…" sem mudar a largura (com `asChild`, só bloqueia: quem passa o filho cuida do texto). Não pode parecer desabilitado (carregando ≠ indisponível).
5. Indisponível: fundo `superficie-elevada`, texto `texto-desabilitado`, borda tracejada e o motivo no texto do botão.
6. Chip selecionado: preenchido de `acao-primaria`, texto `texto-sobre-acao` e ícone de check (estado nunca só por cor), como `.var-chip` de `produto.html`.
7. Um preço só: `src/components/store/Price.tsx`, em centavos (`cents` ou `minCents`/`maxCents`).
8. Um toast só: `toast` de `src/components/ui/sonner.tsx` (importar `sonner` direto é erro de lint).
9. Campo da loja (`Field`) sobre `ui/label` + `ui/input`. CPF, CEP e celular: `BrField` (ver Formulários).
10. Card de produto (`ProductCard`), como o `.p-card` de `categoria.html`:
    - Foto 1:1; selo no canto superior esquerdo da foto; categoria acima do nome; nome em até 2 linhas com a altura de 2 linhas reservada; preço preso na base, então os cards de uma linha se alinham.
    - O nome é um link esticado sobre o card inteiro. O botão fica por cima (z-index), nunca dentro do link.
    - Botão **marrom**: numa grade haveria vários, e dourado é 1 por tela. Rótulo pela disponibilidade: "Adicionar ao carrinho" (no celular estreito aparece "Adicionar", e o nome acessível segue completo), "Encomendar" (sob encomenda) ou "Esgotado" (bloqueado). Com mouse, aparece no hover ou no foco; no toque, sempre.
    - Sem estrelas nem nota até existirem avaliações reais. Sem favorito e sem "de/por" (fora do escopo da 1ª venda).
11. Preço (`Price`), um componente com variações: normal, `pix` ("R$ … no Pix (5% de desconto)") e `installments` ("ou 3x de R$ … sem juros"; some quando não há 2 parcelas). Desconto do Pix, número de parcelas e parcela mínima vêm **só** de `src/lib/payment.ts`, que o checkout também usa. Centavos inteiros: no Pix, meio centavo arredonda para cima; a parcela mostrada arredonda para baixo, para "sem juros" nunca somar mais que o preço.
12. Selo de estado (`Badge` sucesso/aviso/erro) com o ponto de status de `produto.html`. "Sob encomenda" = par de aviso (âmbar).
13. Carregando: `ProductCardSkeleton`/`ProductGridSkeleton` com as mesmas caixas do card (nada pula) e brilho pelo utilitário `esqueleto` (para com movimento reduzido); a grade anuncia "Carregando…" uma vez (`role="status"`). Vazio: `EmptyState`, sempre com o próximo passo (`action` obrigatório).

## Layout

1. Mobile-first. Breakpoints padrão do Tailwind.
2. Funciona em 320 px sem rolagem lateral.
3. Grade de cartões: 2 colunas no celular, 3–4 a partir de `md`/`lg`. Filtros: gaveta no celular, coluna lateral a partir de `lg`.
4. Página de produto: galeria em cima no celular, imagem × info lado a lado a partir de `lg`.
5. Carrinho e checkout: 1 coluna no celular; a partir de `lg`, tarefa + resumo lado a lado. Resumo sempre alcançável.

## Acessibilidade (WCAG 2.2 AA)

1. Contraste: texto ≥ 4,5:1, borda/ícone/foco ≥ 3:1 (gate de contraste).
2. Foco sempre visível (anel do token `foco`, 2 px, opaco) e nunca escondido por header fixo ou modal. Componente não usa `outline-none` nem anel translúcido (o gate reprova).
3. Teclado faz tudo que o mouse faz. Alvo de toque ≥ 44 px em todo elemento clicável (chip, quantidade, botão de ícone, checkbox), medido por e2e em 320 px como um círculo de 44 px em volta do centro. Visual menor (checkbox de 16 px) ganha área invisível (`::after`).
4. HTML semântico primeiro; ARIA só quando não basta. `lang="pt-BR"`.
5. Link "Ir para o conteúdo" em toda página, apontando para `<main id tabIndex={-1}>`.
6. Botão só com ícone tem rótulo em PT-BR. Ícone decorativo fica oculto do leitor de tela.
7. Estado nunca só por cor: sempre com texto.
8. Modal/gaveta: foco entra, fundo inerte, Esc fecha, foco volta ao gatilho.
9. Animação some ou para com `prefers-reduced-motion` (regra global em `tokens.css`; carrossel não anda sozinho). Conteúdo que se move tem pausa.
10. Toast: `aria-live` educado (info/sucesso) ou assertivo (erro). Erro crítico não some sozinho.
11. Tela nova passa por revisão de acessibilidade. Biblioteca acessível não tira a nossa responsabilidade (contraste, foco visível, rótulos, ordem do DOM).

## Formulários

1. Rótulo sempre visível acima do campo. Placeholder nunca substitui rótulo.
2. Erro abaixo do campo, com ícone + texto, ligado ao campo por `aria-describedby`.
3. Validar no blur ou no envio, não a cada tecla.
4. Envio com erros: resumo no topo, foco no resumo, links para os campos.
5. Botão de envio não fica desabilitado antes da 1ª tentativa. Usar `aria-disabled` durante o envio, nunca `disabled` (o foco cai no `body`).
6. Região `aria-live` existe desde o 1º render.
7. Fluxo de compra funciona sem JavaScript.
8. CEP `#####-###` com teclado numérico. `autocomplete` em e-mail, nome e endereço. Não pedir dado que não é necessário.
9. CPF, CEP e celular: `BrField` (react-hook-form + zod). Máscara pela `react-number-format`, validação pela `@brazilian-utils/brazilian-utils` (dígitos do CPF, DDD existente); esquemas em `src/lib/brFields.ts`. O formulário guarda só os números. `useForm` com `mode: 'onBlur'` e `reValidateMode: 'onBlur'`.

## Estados e imagens

1. Vazio: acolhe e mostra o próximo passo. Nunca beco sem saída.
2. Carregando conteúdo → skeleton com tamanho reservado. Ação do usuário → indicador inline. Nunca os dois no mesmo bloco.
3. Erro de pagamento: o que houve + o que fazer, dados preservados.
4. Imagem de produto 1:1, fundo claro neutro, foto real, sem moldura pesada.
5. Alt vem do cadastro do produto; nunca vazio nem nome de arquivo. Alt diferente por ângulo da galeria.
6. Imagem que falhou: fundo `superficie-elevada` + ícone neutro + nome do produto. Nunca ícone de imagem quebrada.
7. Sempre com dimensões declaradas. Imagem principal da página de produto com prioridade; o resto, lazy abaixo da dobra.

## Texto para o cliente

1. Posicionamento: "Confiança e clareza para a sua prática de Umbanda." A loja orienta a compra, nunca a fé.
2. Tom: claro, acolhedor, respeitoso, confiável. Frases curtas. Termo do nicho explicado na 1ª aparição. Sem infantilizar o praticante.
3. CTA: verbo + objeto, sem pressão ("Adicionar ao carrinho"). Vetado: "Compre já!", "Última chance", contagem regressiva.
4. Erro: o que houve + como resolver, sem culpar ("Informe um CEP válido (8 números).").
5. Descrever o que o produto **é** (material, tamanho, uso prático, origem), nunca o que "faz" espiritualmente.
6. Preço, frete e prazo claros antes dos dados pessoais. Sem custo escondido, sem opção pré-marcada contra o cliente.
7. Discrição: confirmação e e-mail não detalham conteúdo religioso além do necessário.
8. Dúvida de prática espiritual → "converse com quem te orienta". A loja responde sobre o produto.

### Bloqueia publicação (qualquer item)

- Promessa ou insinuação de resultado espiritual ("garantido", "infalível", "poderoso", "resultado em X dias").
- Prescrição ritual ou postura de autoridade religiosa.
- Exotizar, folclorizar ou satanizar (em especial Exu/Pombagira). "Macumba/feitiço" nunca pejorativo.
- Urgência, escassez ou medo dirigidos a quem sofre.
- Credencial, selo, história ou dado legal inventado.
- "Abrir caminho" fora do sentido de compra (nunca "destravar a vida").
- Hierarquia entre linhas de direita e esquerda.
