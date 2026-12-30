/**
 * Pares de uso do gate de contraste: cada primeiro plano sobre cada fundo em
 * que ele de fato aparece na loja. A lista é de USOS, não de tokens: uma cor
 * nova numa superfície nova precisa de par aqui, senão o gate não a vê.
 * Limiares: texto 4,5:1 (WCAG 1.4.3), componente e foco 3:1 (WCAG 1.4.11).
 * Pares translúcidos (overlay, bordas com alpha) ficam fora: são decorativos.
 */

export interface UsagePair {
  readonly name: string
  readonly foreground: string
  readonly background: string
  readonly kind: 'text' | 'ui'
}

export const USAGE_PAIRS: readonly UsagePair[] = [
  {
    name: 'texto primário sobre base',
    foreground: 'texto-primario',
    background: 'superficie-base',
    kind: 'text',
  },
  {
    name: 'texto primário sobre elevada',
    foreground: 'texto-primario',
    background: 'superficie-elevada',
    kind: 'text',
  },
  {
    name: 'texto secundário sobre base',
    foreground: 'texto-secundario',
    background: 'superficie-base',
    kind: 'text',
  },
  {
    name: 'texto secundário sobre elevada',
    foreground: 'texto-secundario',
    background: 'superficie-elevada',
    kind: 'text',
  },
  {
    name: 'texto desabilitado sobre base (conservador)',
    foreground: 'texto-desabilitado',
    background: 'superficie-base',
    kind: 'text',
  },
  {
    name: 'texto desabilitado sobre elevada (conservador)',
    foreground: 'texto-desabilitado',
    background: 'superficie-elevada',
    kind: 'text',
  },
  {
    name: 'texto inverso sobre superfície inversa',
    foreground: 'texto-inverso',
    background: 'superficie-inversa',
    kind: 'text',
  },
  {
    name: 'ação como texto de link sobre base',
    foreground: 'acao-primaria',
    background: 'superficie-base',
    kind: 'text',
  },
  {
    name: 'ação como texto de link sobre elevada',
    foreground: 'acao-primaria',
    background: 'superficie-elevada',
    kind: 'text',
  },
  {
    name: 'ação no hover como texto de link sobre base (botão link)',
    foreground: 'acao-primaria-hover',
    background: 'superficie-base',
    kind: 'text',
  },
  {
    name: 'ação no hover como texto de link sobre cartão (botão link)',
    foreground: 'acao-primaria-hover',
    background: 'superficie-cartao',
    kind: 'text',
  },
  {
    name: 'texto sobre ação (botão marrom, chip selecionado)',
    foreground: 'texto-sobre-acao',
    background: 'acao-primaria',
    kind: 'text',
  },
  {
    name: 'texto sobre ação no hover (botão marrom, chip selecionado)',
    foreground: 'texto-sobre-acao',
    background: 'acao-primaria-hover',
    kind: 'text',
  },
  {
    name: 'texto sobre ação (ativa)',
    foreground: 'texto-sobre-acao',
    background: 'acao-primaria-ativa',
    kind: 'text',
  },
  {
    name: 'destaque como texto sobre base (dourado de texto; slogan do logo claro)',
    foreground: 'destaque-texto',
    background: 'superficie-base',
    kind: 'text',
  },
  {
    name: 'destaque como texto sobre elevada (dourado de texto)',
    foreground: 'destaque-texto',
    background: 'superficie-elevada',
    kind: 'text',
  },
  {
    name: 'marca dourada sobre superfície inversa (logo escuro na vitrine) (conservador: valida como texto)',
    foreground: 'destaque-marca',
    background: 'superficie-inversa',
    kind: 'text',
  },
  {
    name: 'texto inverso sobre superfície inversa elevada (cabeçalho)',
    foreground: 'texto-inverso',
    background: 'superficie-inversa-elevada',
    kind: 'text',
  },
  {
    name: 'texto inverso sobre realce inverso (hover do cabeçalho)',
    foreground: 'texto-inverso',
    background: 'superficie-inversa-realce',
    kind: 'text',
  },
  {
    name: 'marca dourada sobre superfície inversa elevada (cabeçalho) (conservador: valida como texto)',
    foreground: 'destaque-marca',
    background: 'superficie-inversa-elevada',
    kind: 'text',
  },
  {
    name: 'texto sobre marca dourada (contador do carrinho no cabeçalho)',
    foreground: 'texto-sobre-destaque',
    background: 'destaque-marca',
    kind: 'text',
  },
  {
    name: 'destaque como texto sobre superfície inversa elevada (cabeçalho) (dourado de texto inverso)',
    foreground: 'destaque-texto-inverso',
    background: 'superficie-inversa-elevada',
    kind: 'text',
  },
  {
    name: 'destaque como texto sobre superfície inversa (dourado de texto inverso)',
    foreground: 'destaque-texto-inverso',
    background: 'superficie-inversa',
    kind: 'text',
  },
  {
    name: 'destaque como texto sobre realce inverso (Trono no slide do hero, ícone do cartão escuro)',
    foreground: 'destaque-texto-inverso',
    background: 'superficie-inversa-realce',
    kind: 'text',
  },
  {
    name: 'ação como texto de link sobre cartão (link do cartão de destaque da home)',
    foreground: 'acao-primaria',
    background: 'superficie-cartao',
    kind: 'text',
  },
  {
    name: 'sucesso sobre fundo tintado',
    foreground: 'feedback-sucesso-texto',
    background: 'feedback-sucesso-fundo',
    kind: 'text',
  },
  {
    name: 'erro sobre fundo tintado',
    foreground: 'feedback-erro-texto',
    background: 'feedback-erro-fundo',
    kind: 'text',
  },
  {
    name: 'aviso sobre fundo tintado',
    foreground: 'feedback-aviso-texto',
    background: 'feedback-aviso-fundo',
    kind: 'text',
  },
  {
    name: 'info sobre fundo tintado',
    foreground: 'feedback-info-texto',
    background: 'feedback-info-fundo',
    kind: 'text',
  },
  {
    name: 'sucesso sobre base',
    foreground: 'feedback-sucesso-texto',
    background: 'superficie-base',
    kind: 'text',
  },
  {
    name: 'texto inverso sobre erro (ação destrutiva)',
    foreground: 'texto-inverso',
    background: 'feedback-erro-texto',
    kind: 'text',
  },
  {
    name: 'erro sobre base (FormError: mensagem de campo)',
    foreground: 'feedback-erro-texto',
    background: 'superficie-base',
    kind: 'text',
  },
  {
    name: 'aviso sobre base',
    foreground: 'feedback-aviso-texto',
    background: 'superficie-base',
    kind: 'text',
  },
  {
    name: 'info sobre base',
    foreground: 'feedback-info-texto',
    background: 'superficie-base',
    kind: 'text',
  },
  {
    name: 'borda funcional sobre base (campo, chip, quadro)',
    foreground: 'borda-enfase',
    background: 'superficie-base',
    kind: 'ui',
  },
  {
    name: 'anel de foco sobre base',
    foreground: 'foco',
    background: 'superficie-base',
    kind: 'ui',
  },
  {
    name: 'anel de foco sobre elevada',
    foreground: 'foco',
    background: 'superficie-elevada',
    kind: 'ui',
  },
  {
    name: 'ação como componente sobre base',
    foreground: 'acao-primaria',
    background: 'superficie-base',
    kind: 'ui',
  },
  {
    name: 'glifo dourado da arte provisória sobre o tom quente (decorativo; conservador: valida como componente)',
    foreground: 'destaque-texto-inverso',
    background: 'arte-provisoria-quente',
    kind: 'ui',
  },
  {
    name: 'glifo dourado da arte provisória sobre a borda escura (decorativo; conservador: valida como componente)',
    foreground: 'destaque-texto-inverso',
    background: 'arte-provisoria-escura',
    kind: 'ui',
  },
  {
    name: 'anel de foco sobre superfície inversa (outline = foco-inverso)',
    foreground: 'foco-inverso',
    background: 'superficie-inversa',
    kind: 'ui',
  },
  {
    name: 'anel de foco sobre superfície inversa elevada (cabeçalho) (outline = foco-inverso)',
    foreground: 'foco-inverso',
    background: 'superficie-inversa-elevada',
    kind: 'ui',
  },
  {
    name: 'texto primário sobre cartão',
    foreground: 'texto-primario',
    background: 'superficie-cartao',
    kind: 'text',
  },
  {
    name: 'texto secundário sobre cartão',
    foreground: 'texto-secundario',
    background: 'superficie-cartao',
    kind: 'text',
  },
  {
    name: 'texto desabilitado sobre cartão',
    foreground: 'texto-desabilitado',
    background: 'superficie-cartao',
    kind: 'text',
  },
  {
    name: 'destaque como texto sobre cartão (eyebrow; slogan do logo claro)',
    foreground: 'destaque-texto',
    background: 'superficie-cartao',
    kind: 'text',
  },
  {
    name: 'borda funcional sobre elevada (campo em painel, botão indisponível tracejado)',
    foreground: 'borda-enfase',
    background: 'superficie-elevada',
    kind: 'ui',
  },
  {
    name: 'borda funcional sobre cartão',
    foreground: 'borda-enfase',
    background: 'superficie-cartao',
    kind: 'ui',
  },
  {
    name: 'anel de foco sobre cartão',
    foreground: 'foco',
    background: 'superficie-cartao',
    kind: 'ui',
  },
  {
    name: 'anel de foco sobre fundo de erro (links do resumo de erros)',
    foreground: 'foco',
    background: 'feedback-erro-fundo',
    kind: 'ui',
  },
  {
    name: 'sucesso como texto sobre cartão',
    foreground: 'feedback-sucesso-texto',
    background: 'superficie-cartao',
    kind: 'text',
  },
  {
    name: 'texto sobre destaque forte (CTA do resumo)',
    foreground: 'texto-sobre-destaque',
    background: 'acao-destaque-forte',
    kind: 'text',
  },
  {
    name: 'texto sobre destaque forte no hover (CTA do resumo)',
    foreground: 'texto-sobre-destaque',
    background: 'acao-destaque-forte-hover',
    kind: 'text',
  },
  {
    name: 'aviso sobre cartão (as mensagens de aviso e a cópia que falhou, no painel do Pix)',
    foreground: 'feedback-aviso-texto',
    background: 'superficie-cartao',
    kind: 'text',
  },
  {
    name: 'erro sobre cartão (FormError e mensagem de campo do checkout)',
    foreground: 'feedback-erro-texto',
    background: 'superficie-cartao',
    kind: 'text',
  },
  {
    name: 'ação como componente sobre cartão (caixa de seleção marcada)',
    foreground: 'acao-primaria',
    background: 'superficie-cartao',
    kind: 'ui',
  },
  {
    name: 'visto inverso sobre sucesso (etapa concluída do checkout)',
    foreground: 'texto-inverso',
    background: 'feedback-sucesso-texto',
    kind: 'ui',
  },
  {
    name: 'destaque forte como borda e anel sobre cartão (opção escolhida: frete, pagamento)',
    foreground: 'acao-destaque-forte',
    background: 'superficie-cartao',
    kind: 'ui',
  },
  {
    name: 'anel de foco sobre o realce escuro (controles do hero, botão do menu no hover)',
    foreground: 'foco-inverso',
    background: 'superficie-inversa-realce',
    kind: 'ui',
  },
  {
    name: 'anel de foco sobre fundo de sucesso (aviso e selo)',
    foreground: 'foco',
    background: 'feedback-sucesso-fundo',
    kind: 'ui',
  },
  {
    name: 'anel de foco sobre fundo de aviso',
    foreground: 'foco',
    background: 'feedback-aviso-fundo',
    kind: 'ui',
  },
  {
    name: 'anel de foco sobre fundo de informação',
    foreground: 'foco',
    background: 'feedback-info-fundo',
    kind: 'ui',
  },
  {
    name: 'texto primário sobre a borda padrão (chip da busca no hover)',
    foreground: 'texto-primario',
    background: 'borda-padrao',
    kind: 'text',
  },
]
