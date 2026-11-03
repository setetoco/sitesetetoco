/**
 * Os 22 PARES DE USO de 19.10 (transcritos do doc da #19 — os TSVs da categoria
 * eram artefato de sessão; o texto do doc é a fonte).
 *
 * Reconstrução VERIFICADA contra os números citados em 19.10 (Lote C da #20):
 * os 18 pares de texto reproduzem os mínimos publicados por opção (A 4.91 ·
 * B 4.98 · C 5.07 — todos em texto-desabilitado × superficie-elevada) e o
 * mínimo de UI cai em borda-enfase × superficie-base (A 4.33 · B 4.55 ·
 * C 4.79), com CTA sobre a base no range citado 6.03–7.97. Isso também prova
 * que borda-enfase × superficie-elevada NÃO estava no conjunto original
 * (3.94 na opção A contradiria o mínimo citado).
 *
 * NOTA DE RECONSTRUÇÃO (declarada — não é fato do doc): a descrição nomeia
 * "borda funcional/foco/ação como componente" (3 pares), somando 21; o 22º é
 * ambíguo no texto. Adotado: foco × superficie-elevada — o anel (2.4.7) tem
 * de ser visível também sobre superfície elevada; numericamente idêntico ao
 * outro candidato plausível (ação × elevada), pois foco = acao-primaria na
 * paleta. A escolha endurece o gate, não o afrouxa.
 *
 * Política conservadora (19.10): até texto-desabilitado valida a 4.5:1.
 *
 * LOTE 0 DA #21 (direção B aprovada ⏸ 2026-07-15): +3 pares de USO — ação
 * como texto de link sobre base/elevada e o anel de foco sobre superfície
 * inversa (outline de contexto escuro).
 *
 * ADR-0017 (2026-07-20, Lote 0.4): paleta marrom/dourado/creme do protótipo
 * do dono — MESMOS pares de uso (os papéis não mudaram), VALORES novos em
 * globals.css, +4 pares do papel novo "destaque" (texto sobre o CTA dourado
 * nos 2 estados + dourado como texto pequeno em fundo claro via gold-600).
 * O anel de foco em contexto escuro passa a ser `acao-destaque` (gold-400,
 * anel do protótipo).
 *
 * ONDA 2 do Lote 0.4 (header igual ao protótipo): +6 pares dos papéis novos
 * do chrome do cabeçalho — texto/ações sobre `superficie-cabecalho`
 * (brown-700) e hover (brown-600), dourados de marca (gold-400) e de texto
 * sobre escuras (gold-300), e o anel de foco de contexto escuro também
 * sobre o chrome. Total: 35 (29 texto + 6 ui).
 *
 * 24-133 (paridade estrutural do carrinho): +6 pares do papel novo
 * `superficie-cartao` (#FFFFFF — o cartão do protótipo sobre o creme da
 * página). Entram os primeiros planos que de fato POUSAM no cartão hoje:
 * os três textos, o dourado do eyebrow, o contorno funcional dos campos e o
 * anel de foco dos controles que vivem dentro dos painéis.
 *
 * NÃO entra `borda-padrao` × `superficie-cartao` (1,17:1), e é decisão, não
 * esquecimento: essa borda é DIVISÓRIA DECORATIVA (mesma doutrina já
 * registrada no slot em globals.css). O que identifica o cartão agora é a
 * própria diferença de superfície (branco sobre creme), não a linha — e
 * 1.4.11 fala de informação necessária para identificar COMPONENTES e
 * ESTADOS, não de contêiner. Nenhum controle depende dela para ser percebido:
 * campo tem `borda-enfase`, foco tem `foco`, botão tem preenchimento próprio.
 *
 * 24-138 (achado MÉDIO-6 da revisão 24-137): a V3 do carrinho (barra do frete
 * grátis + chips de sugestão) estreou USOS novos e o gate estava cego a eles —
 * "43/43 verde" não queria dizer "auditado", porque esta lista é de USOS, não de
 * tokens, e a onda não a estendeu. Varredura completa dos primeiros planos que
 * pousam nas superfícies novas, com o destino de cada um:
 *
 * - `feedback-sucesso-texto` × `superficie-cartao` — o "Você ganhou frete
 *   grátis" da barra e o "Grátis" da opção de frete no resumo. Par INÉDITO →
 *   entra abaixo.
 * - `feedback-sucesso-texto` × `superficie-elevada` — preenchimento da barra no
 *   estado atingido, sobre o trilho. Par INÉDITO → entra abaixo como `ui`.
 * - `destaque-texto` × `superficie-elevada` — preenchimento no estado NÃO
 *   atingido, sobre o trilho (⏸ dono, via (a) do achado MÉDIO-3). Já coberto
 *   pela linha "destaque como texto sobre elevada", que valida 4,5:1 — teto mais
 *   alto que os 3:1 de 1.4.11 exigidos aqui.
 * - `destaque-texto` × `superficie-cartao` — o `<strong>` de "Faltam R$ X" no
 *   painel. Já coberto pela linha do eyebrow de categoria sobre cartão.
 * - `feedback-erro-texto` × `superficie-base` — anel do chip culpado, sobre a
 *   superfície do próprio chip (que o achado MÉDIO-2 devolveu para `base`). Já
 *   coberto por "erro sobre base" (texto, 4,5:1).
 * - `acao-primaria` × `superficie-base` — o quadrado do "+" sobre o chip. Já
 *   coberto por "ação como componente sobre base".
 *
 * Os quatro últimos NÃO viram linha nova de propósito: uma segunda entrada com
 * os MESMOS dois tokens não pode falhar sozinha (o limiar dela é igual ou mais
 * frouxo que o da linha existente), então acrescentaria número ao placar sem
 * acrescentar garantia — exatamente o tipo de verde vazio que este achado
 * criticou. Enumerá-los aqui é o que fecha a cegueira; a lista cresce quando o
 * PAR é novo.
 */
export interface ParDeUso {
  readonly nome: string;
  readonly primeiroPlano: string;
  readonly fundo: string;
  readonly tipo: 'texto' | 'ui';
}

export const PARES_DE_USO: readonly ParDeUso[] = [
  // -- texto × superfícies (3 × 2) --
  {
    nome: 'texto primário sobre base',
    primeiroPlano: 'texto-primario',
    fundo: 'superficie-base',
    tipo: 'texto',
  },
  {
    nome: 'texto primário sobre elevada',
    primeiroPlano: 'texto-primario',
    fundo: 'superficie-elevada',
    tipo: 'texto',
  },
  {
    nome: 'texto secundário sobre base',
    primeiroPlano: 'texto-secundario',
    fundo: 'superficie-base',
    tipo: 'texto',
  },
  {
    // Estados de hover que trocam o fundo para borda-padrao (pill do seletor
    // de variações) — o gate era cego a fundo de hover (H3 MÉDIO-2 da #22).
    nome: 'texto secundário sobre borda-padrao (hover do pill)',
    primeiroPlano: 'texto-secundario',
    fundo: 'borda-padrao',
    tipo: 'texto',
  },
  {
    // Rótulo principal da pílula sobre o MESMO fundo de hover — a cegueira
    // a fundo de hover valia pros dois textos do pill, não só pro esgotada.
    nome: 'texto primário sobre borda-padrao (hover do pill)',
    primeiroPlano: 'texto-primario',
    fundo: 'borda-padrao',
    tipo: 'texto',
  },
  {
    nome: 'texto secundário sobre elevada',
    primeiroPlano: 'texto-secundario',
    fundo: 'superficie-elevada',
    tipo: 'texto',
  },
  {
    nome: 'texto desabilitado sobre base (conservador)',
    primeiroPlano: 'texto-desabilitado',
    fundo: 'superficie-base',
    tipo: 'texto',
  },
  {
    nome: 'texto desabilitado sobre elevada (conservador)',
    primeiroPlano: 'texto-desabilitado',
    fundo: 'superficie-elevada',
    tipo: 'texto',
  },
  // -- texto inverso --
  {
    nome: 'texto inverso sobre superfície inversa',
    primeiroPlano: 'texto-inverso',
    fundo: 'superficie-inversa',
    tipo: 'texto',
  },
  // -- ação como TEXTO de link (Lote 0 da #21 — direção B: links terracota
  //    no cartão de vazio digno; novos USOS, mesmos tokens de 19.10) --
  {
    nome: 'ação como texto de link sobre base (Lote 0 #21)',
    primeiroPlano: 'acao-primaria',
    fundo: 'superficie-base',
    tipo: 'texto',
  },
  {
    nome: 'ação como texto de link sobre elevada (Lote 0 #21)',
    primeiroPlano: 'acao-primaria',
    fundo: 'superficie-elevada',
    tipo: 'texto',
  },
  // -- texto sobre ação (3 estados) --
  {
    nome: 'texto sobre ação (default)',
    primeiroPlano: 'texto-sobre-acao',
    fundo: 'acao-primaria',
    tipo: 'texto',
  },
  {
    nome: 'texto sobre ação (hover)',
    primeiroPlano: 'texto-sobre-acao',
    fundo: 'acao-primaria-hover',
    tipo: 'texto',
  },
  {
    nome: 'texto sobre ação (ativa)',
    primeiroPlano: 'texto-sobre-acao',
    fundo: 'acao-primaria-ativa',
    tipo: 'texto',
  },
  // -- ação de DESTAQUE (CTA dourado — ADR-0017): texto sobre o CTA nos dois
  //    estados + dourado como TEXTO pequeno em fundo claro (só gold-600;
  //    gold-400/300 como texto em fundo claro reprovam AA e são proibidos) --
  {
    nome: 'texto sobre destaque (default — ADR-0017)',
    primeiroPlano: 'texto-sobre-destaque',
    fundo: 'acao-destaque',
    tipo: 'texto',
  },
  {
    nome: 'texto sobre destaque (hover — ADR-0017)',
    primeiroPlano: 'texto-sobre-destaque',
    fundo: 'acao-destaque-hover',
    tipo: 'texto',
  },
  {
    nome: 'destaque como texto sobre base (gold-600 — ADR-0017)',
    primeiroPlano: 'destaque-texto',
    fundo: 'superficie-base',
    tipo: 'texto',
  },
  {
    nome: 'destaque como texto sobre elevada (gold-600 — ADR-0017)',
    primeiroPlano: 'destaque-texto',
    fundo: 'superficie-elevada',
    tipo: 'texto',
  },
  // -- chrome do cabeçalho (Onda 2 do Lote 0.4): texto e dourados sobre a
  //    superfície própria do header (brown-700) e o hover das ações --
  {
    nome: 'texto inverso sobre superfície do cabeçalho (Onda 2)',
    primeiroPlano: 'texto-inverso',
    fundo: 'superficie-cabecalho',
    tipo: 'texto',
  },
  {
    nome: 'texto inverso sobre hover do cabeçalho (Onda 2)',
    primeiroPlano: 'texto-inverso',
    fundo: 'superficie-cabecalho-hover',
    tipo: 'texto',
  },
  {
    nome: 'marca dourada sobre superfície do cabeçalho (conservador: valida como texto — Onda 2)',
    primeiroPlano: 'destaque-marca',
    fundo: 'superficie-cabecalho',
    tipo: 'texto',
  },
  {
    nome: 'destaque como texto sobre superfície do cabeçalho (gold-300 — Onda 2)',
    primeiroPlano: 'destaque-texto-inverso',
    fundo: 'superficie-cabecalho',
    tipo: 'texto',
  },
  {
    nome: 'destaque como texto sobre superfície inversa (gold-300 — Onda 2)',
    primeiroPlano: 'destaque-texto-inverso',
    fundo: 'superficie-inversa',
    tipo: 'texto',
  },
  // -- 4 feedbacks em fundo tintado --
  {
    nome: 'sucesso sobre fundo tintado',
    primeiroPlano: 'feedback-sucesso-texto',
    fundo: 'feedback-sucesso-fundo',
    tipo: 'texto',
  },
  {
    nome: 'erro sobre fundo tintado',
    primeiroPlano: 'feedback-erro-texto',
    fundo: 'feedback-erro-fundo',
    tipo: 'texto',
  },
  {
    nome: 'aviso sobre fundo tintado',
    primeiroPlano: 'feedback-aviso-texto',
    fundo: 'feedback-aviso-fundo',
    tipo: 'texto',
  },
  {
    nome: 'info sobre fundo tintado',
    primeiroPlano: 'feedback-info-texto',
    fundo: 'feedback-info-fundo',
    tipo: 'texto',
  },
  // -- 4 feedbacks sobre a base --
  {
    nome: 'sucesso sobre base',
    primeiroPlano: 'feedback-sucesso-texto',
    fundo: 'superficie-base',
    tipo: 'texto',
  },
  {
    nome: 'erro sobre base',
    primeiroPlano: 'feedback-erro-texto',
    fundo: 'superficie-base',
    tipo: 'texto',
  },
  {
    nome: 'aviso sobre base',
    primeiroPlano: 'feedback-aviso-texto',
    fundo: 'superficie-base',
    tipo: 'texto',
  },
  {
    nome: 'info sobre base',
    primeiroPlano: 'feedback-info-texto',
    fundo: 'superficie-base',
    tipo: 'texto',
  },
  // -- UI (1.4.11 >= 3:1): borda funcional · foco · ação como componente --
  {
    nome: 'borda funcional sobre base',
    primeiroPlano: 'borda-enfase',
    fundo: 'superficie-base',
    tipo: 'ui',
  },
  { nome: 'anel de foco sobre base', primeiroPlano: 'foco', fundo: 'superficie-base', tipo: 'ui' },
  {
    nome: 'anel de foco sobre elevada (nota de reconstrução)',
    primeiroPlano: 'foco',
    fundo: 'superficie-elevada',
    tipo: 'ui',
  },
  {
    nome: 'ação como componente sobre base',
    primeiroPlano: 'acao-primaria',
    fundo: 'superficie-base',
    tipo: 'ui',
  },
  // Lote 0 da #21 (superfícies escuras) recalibrado no ADR-0017: sobre
  // `superficie-inversa` o anel NÃO usa `foco` (#8a6318 = 3.02:1, no limite) —
  // globals.css troca o outline para `acao-destaque` (gold-400, anel do
  // protótipo) em `.superficie-escura`. Este par valida a COR EFETIVA do anel
  // no contexto escuro (2.4.7/1.4.11) — e, de carona, o preenchimento do CTA
  // dourado sobre superfícies escuras (mesmos tokens).
  {
    nome: 'anel de foco sobre superfície inversa (outline = acao-destaque — ADR-0017)',
    primeiroPlano: 'acao-destaque',
    fundo: 'superficie-inversa',
    tipo: 'ui',
  },
  // Onda 2: o chrome do cabeçalho (brown-700) também é contexto
  // `.superficie-escura` — o mesmo anel `acao-destaque` precisa de 3:1 aqui.
  {
    nome: 'anel de foco sobre superfície do cabeçalho (outline = acao-destaque — Onda 2)',
    primeiroPlano: 'acao-destaque',
    fundo: 'superficie-cabecalho',
    tipo: 'ui',
  },
  // -- 24-133: papel novo `superficie-cartao` (cartão do carrinho) --
  {
    nome: 'texto primário sobre cartão',
    primeiroPlano: 'texto-primario',
    fundo: 'superficie-cartao',
    tipo: 'texto',
  },
  {
    // Variação do item, dica do CEP, "Continuar comprando", linha do Mercado
    // Pago, rótulo "Remover" e o rótulo mudo das linhas de total.
    nome: 'texto secundário sobre cartão',
    primeiroPlano: 'texto-secundario',
    fundo: 'superficie-cartao',
    tipo: 'texto',
  },
  {
    // Política conservadora de 19.10: até o desabilitado valida 4.5:1. Aqui é
    // o `−`/`+` do stepper nos limites (1 e 99), que ficam dentro do cartão.
    nome: 'texto desabilitado sobre cartão',
    primeiroPlano: 'texto-desabilitado',
    fundo: 'superficie-cartao',
    tipo: 'texto',
  },
  {
    nome: 'destaque como texto (eyebrow de categoria) sobre cartão',
    primeiroPlano: 'destaque-texto',
    fundo: 'superficie-cartao',
    tipo: 'texto',
  },
  {
    nome: 'borda funcional sobre cartão',
    primeiroPlano: 'borda-enfase',
    fundo: 'superficie-cartao',
    tipo: 'ui',
  },
  {
    nome: 'anel de foco sobre cartão',
    primeiroPlano: 'foco',
    fundo: 'superficie-cartao',
    tipo: 'ui',
  },
  // -- 24-138: usos estreados pela barra do frete grátis (V3 do carrinho) --
  {
    // "Você ganhou frete grátis" (strong da barra, dentro do painel de cartão)
    // e o "Grátis" da opção mais barata na cotação do resumo.
    nome: 'sucesso como texto sobre cartão (frete grátis conquistado)',
    primeiroPlano: 'feedback-sucesso-texto',
    fundo: 'superficie-cartao',
    tipo: 'texto',
  },
  {
    // Preenchimento da barra no estado atingido, sobre o trilho
    // (`superficie-elevada`): componente não-textual, 1.4.11 pede 3:1.
    nome: 'preenchimento da barra no estado atingido sobre o trilho',
    primeiroPlano: 'feedback-sucesso-texto',
    fundo: 'superficie-elevada',
    tipo: 'ui',
  },
  {
    // B3 (24-159/24-160): o MESMO par existia como `ui` (preenchimento da
    // barra, 3:1) mas também aparece como TEXTO — "Grátis" da opção zerada
    // pelo frete grátis (`cartao-opcao-frete.tsx`) quando o cartão está
    // selecionado/hover (`bg-superficie-elevada`, `cartao-opcao-frete.tsx:170`).
    // 4,53:1 passa a 4,5:1 por 0,03 — SEM esta linha nenhum gate vigiava essa
    // margem, porque a entrada `ui` acima valida com o teto mais frouxo (3:1)
    // e nunca teria acusado a regressão.
    nome: 'sucesso como texto ("Grátis") sobre cartão selecionado/hover',
    primeiroPlano: 'feedback-sucesso-texto',
    fundo: 'superficie-elevada',
    tipo: 'texto',
  },
  // -- 24-148: usos estreados pela paridade visual do resumo/frete --
  {
    // Rótulo do CTA "Finalizar compra" sobre o degrau FORTE do dourado
    // (protótipo gold-500). É o par que decide se o slot novo pode existir.
    nome: 'texto sobre destaque forte (CTA do resumo — 24-148)',
    primeiroPlano: 'texto-sobre-destaque',
    fundo: 'acao-destaque-forte',
    tipo: 'texto',
  },
  {
    // Hover do mesmo CTA: o degrau forte sobe para gold-400. Numericamente
    // igual ao par `texto sobre destaque (default)`, mas é USO distinto —
    // esta lista é de usos, e um retune futuro de um slot não pode passar
    // despercebido no outro.
    nome: 'texto sobre destaque forte no hover (CTA do resumo — 24-148)',
    primeiroPlano: 'texto-sobre-destaque',
    fundo: 'acao-destaque-forte-hover',
    tipo: 'texto',
  },
  {
    // Ícone da transportadora dentro do quadro de apoio de cada opção de
    // frete: glifo `acao-primaria` sobre `superficie-apoio`. Não-textual
    // (1.4.11, 3:1) — o nome do serviço ao lado é quem informa.
    nome: 'ícone da opção de frete sobre superfície de apoio (24-148)',
    primeiroPlano: 'acao-primaria',
    fundo: 'superficie-apoio',
    tipo: 'ui',
  },
  {
    // Rótulo do botão secundário do cupom ("Aplicar"/"Remover"), que passa a
    // pousar em `superficie-apoio` como no protótipo (`.coupon .apply`).
    nome: 'texto primário sobre superfície de apoio (botão do cupom — 24-148)',
    primeiroPlano: 'texto-primario',
    fundo: 'superficie-apoio',
    tipo: 'texto',
  },
  {
    // Estado inerte do mesmo botão durante o pending — política conservadora
    // de 19.10: até o desabilitado valida 4.5:1.
    nome: 'texto desabilitado sobre superfície de apoio (24-148)',
    primeiroPlano: 'texto-desabilitado',
    fundo: 'superficie-apoio',
    tipo: 'texto',
  },
  // NÃO entra `texto-secundario` × `superficie-base` para o eyebrow da
  // transportadora e o prazo do cartão de opção: é o MESMO par que já abre
  // esta lista ("texto secundário sobre base"). Uso novo, par velho — a lista
  // é de pares distintos, não de ocorrências.
  // -- 24-155: as etapas do checkout passam a morar dentro do cartão --
  {
    // Mensagem de erro POR CAMPO do form de endereço. Até a 24-155 ela pousava
    // em `superficie-base` (a página); agora o form inteiro vive no painel, e
    // o fundo do texto de erro passou a ser o cartão. Par novo de verdade — a
    // linha "erro sobre base" não cobre este fundo.
    nome: 'erro sobre cartão (mensagem de campo do checkout — 24-155)',
    primeiroPlano: 'feedback-erro-texto',
    fundo: 'superficie-cartao',
    tipo: 'texto',
  },
  {
    // Glifo do quadro de dado guardado (envelope do e-mail, alfinete do
    // endereço) — `acao-primaria` sobre o quadrado branco DENTRO do bloco de
    // apoio. É o inverso do ícone da opção de frete, que corre sobre
    // `superficie-apoio`: aqui o quadrado é o cartão e a moldura é o apoio.
    // Não-textual (1.4.11, 3:1) e decorativo — auditado pelo mesmo critério do
    // precedente da 24-148, não por obrigação.
    nome: 'ícone do dado guardado sobre cartão (24-155)',
    primeiroPlano: 'acao-primaria',
    fundo: 'superficie-cartao',
    tipo: 'ui',
  },
  // -- 24-208: a revisão (/checkout/pagamento) veste o quadro de dado guardado --
  {
    // Rótulo-eyebrow ("E-MAIL", "ENDEREÇO DE ENTREGA", "FRETE") e o link
    // "Trocar" de cada linha da revisão, em `texto-secundario` SOBRE o quadro
    // de apoio. Par novo de verdade: o apoio já tinha `texto-primario` (linhas
    // do endereço guardado, 24-148) e `texto-desabilitado` (botão inerte), mas
    // nunca o secundário — nas etapas de `/checkout` o quadro só carrega
    // texto primário.
    nome: 'texto secundário sobre apoio (eyebrow e "Trocar" da revisão — 24-208)',
    primeiroPlano: 'texto-secundario',
    fundo: 'superficie-apoio',
    tipo: 'texto',
  },
  {
    // BAIXO-3 do parecer a11y da 24-208: os 3 links "Trocar" da revisão são
    // focáveis SOBRE o quadro de apoio e o anel global (`:focus-visible`,
    // `outline-offset: 2px`) desenha sobre o apoio. O buraco é anterior (o
    // botão do cupom da 24-148 já focava ali), mas esta lane triplica as
    // instâncias — o gate passa a cobrir o anel, não só o texto.
    nome: 'anel de foco sobre apoio (links "Trocar" da revisão — 24-208)',
    primeiroPlano: 'foco',
    fundo: 'superficie-apoio',
    tipo: 'ui',
  },
  // NÃO entram (24-208), por serem o MESMO par de outra linha:
  // - `feedback-sucesso-texto` × `superficie-cartao` na frase "Pagamento
  //   confirmado" ao lado do selo — é "sucesso como texto sobre cartão".
  // - `texto-sobre-destaque` × `acao-destaque` no check do selo — é "texto
  //   sobre destaque (default)".
  // - `feedback-*-texto` × `feedback-*-fundo` nas mensagens de estado do painel
  //   e no chip "Código copiado." — são os três "sobre fundo tintado".
  // - `texto-primario` × `superficie-elevada` no BR Code (`font-codigo`) — é
  //   "texto primário sobre elevada". O esqueleto e a moldura do QR são
  //   decorativos (fora do gate, mesma nota do esqueleto de frete).
  // -- 24-212: paridade pixel do funil com o protótipo da entrega --
  {
    // A inicial do produto na miniatura sem imagem (`.s-item .thumb`, brown-600).
    nome: 'texto inverso sobre miniatura do Resumo (24-212)',
    primeiroPlano: 'texto-inverso',
    fundo: 'superficie-miniatura',
    tipo: 'texto',
  },
  {
    // O "2" de quantidade no canto da miniatura (`.thumb .q`, brown-800, 11px).
    nome: 'texto inverso sobre selo de quantidade (24-212)',
    primeiroPlano: 'texto-inverso',
    fundo: 'superficie-selo-quantidade',
    tipo: 'texto',
  },
  // NÃO entram (24-212): `borda-funil` (translúcida, contorno decorativo — o
  // campo do funil segue delimitado por `borda-enfase` no hover e pelo anel
  // `foco` no foco) e `contorno-dourado` (borda do numeral e faixa do Resumo,
  // sem texto sobre ele).
  // NÃO entram, por serem o MESMO par de outra linha:
  // - `texto-sobre-destaque` × `acao-destaque` no botão primário do checkout e
  //   no marcador da etapa corrente — é "texto sobre destaque (default)".
  // - `texto-primario` × `superficie-apoio` nas linhas do endereço guardado —
  //   é a linha do botão do cupom (24-148).
  // - `texto-secundario` × `superficie-cartao` na descrição de cada etapa e no
  //   marcador inerte — é "texto secundário sobre cartão" (24-133).
  // - `borda-enfase` × `superficie-cartao` no contorno do campo e do marcador
  //   inerte — é "borda funcional sobre cartão" (24-133).
];
