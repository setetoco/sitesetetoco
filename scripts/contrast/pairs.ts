/**
 * Pares de uso do gate de contraste: cada primeiro plano sobre cada fundo em
 * que ele de fato aparece na loja. A lista é de USOS, não de tokens: uma cor
 * nova numa superfície nova precisa de par aqui, senão o gate não a vê.
 * Limiares: texto 4,5:1 (WCAG 1.4.3), componente e foco 3:1 (WCAG 1.4.11).
 * Pares translúcidos (overlay, bordas com alpha) ficam fora: são decorativos.
 */

export interface UsagePair {
  readonly name: string;
  readonly foreground: string;
  readonly background: string;
  readonly kind: 'text' | 'ui';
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
    name: 'texto secundário sobre borda-padrao (hover do pill)',
    foreground: 'texto-secundario',
    background: 'borda-padrao',
    kind: 'text',
  },
  {
    name: 'texto primário sobre borda-padrao (hover do pill)',
    foreground: 'texto-primario',
    background: 'borda-padrao',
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
    name: 'texto sobre ação (default)',
    foreground: 'texto-sobre-acao',
    background: 'acao-primaria',
    kind: 'text',
  },
  {
    name: 'texto sobre ação (hover)',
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
    name: 'destaque como texto sobre base (gold-600)',
    foreground: 'destaque-texto',
    background: 'superficie-base',
    kind: 'text',
  },
  {
    name: 'destaque como texto sobre elevada (gold-600)',
    foreground: 'destaque-texto',
    background: 'superficie-elevada',
    kind: 'text',
  },
  {
    name: 'texto inverso sobre superfície do cabeçalho',
    foreground: 'texto-inverso',
    background: 'superficie-cabecalho',
    kind: 'text',
  },
  {
    name: 'texto inverso sobre hover do cabeçalho',
    foreground: 'texto-inverso',
    background: 'superficie-cabecalho-hover',
    kind: 'text',
  },
  {
    name: 'marca dourada sobre superfície do cabeçalho (conservador: valida como texto)',
    foreground: 'destaque-marca',
    background: 'superficie-cabecalho',
    kind: 'text',
  },
  {
    name: 'destaque como texto sobre superfície do cabeçalho (gold-300)',
    foreground: 'destaque-texto-inverso',
    background: 'superficie-cabecalho',
    kind: 'text',
  },
  {
    name: 'destaque como texto sobre superfície inversa (gold-300)',
    foreground: 'destaque-texto-inverso',
    background: 'superficie-inversa',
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
    name: 'erro sobre base',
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
    name: 'borda funcional sobre base',
    foreground: 'borda-enfase',
    background: 'superficie-base',
    kind: 'ui',
  },
  { name: 'anel de foco sobre base', foreground: 'foco', background: 'superficie-base', kind: 'ui' },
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
    name: 'anel de foco sobre superfície inversa (outline = foco-inverso)',
    foreground: 'foco-inverso',
    background: 'superficie-inversa',
    kind: 'ui',
  },
  {
    name: 'anel de foco sobre superfície do cabeçalho (outline = foco-inverso)',
    foreground: 'foco-inverso',
    background: 'superficie-cabecalho',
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
    name: 'destaque como texto (eyebrow de categoria) sobre cartão',
    foreground: 'destaque-texto',
    background: 'superficie-cartao',
    kind: 'text',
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
    name: 'sucesso como texto sobre cartão (frete grátis conquistado)',
    foreground: 'feedback-sucesso-texto',
    background: 'superficie-cartao',
    kind: 'text',
  },
  {
    name: 'preenchimento da barra no estado atingido sobre o trilho',
    foreground: 'feedback-sucesso-texto',
    background: 'superficie-elevada',
    kind: 'ui',
  },
  {
    name: 'sucesso como texto ("Grátis") sobre cartão selecionado/hover',
    foreground: 'feedback-sucesso-texto',
    background: 'superficie-elevada',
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
    name: 'ícone da opção de frete sobre superfície de apoio',
    foreground: 'acao-primaria',
    background: 'superficie-apoio',
    kind: 'ui',
  },
  {
    name: 'texto primário sobre superfície de apoio (botão do cupom)',
    foreground: 'texto-primario',
    background: 'superficie-apoio',
    kind: 'text',
  },
  {
    name: 'texto desabilitado sobre superfície de apoio',
    foreground: 'texto-desabilitado',
    background: 'superficie-apoio',
    kind: 'text',
  },
  {
    name: 'erro sobre cartão (mensagem de campo do checkout)',
    foreground: 'feedback-erro-texto',
    background: 'superficie-cartao',
    kind: 'text',
  },
  {
    name: 'ícone do dado guardado sobre cartão',
    foreground: 'acao-primaria',
    background: 'superficie-cartao',
    kind: 'ui',
  },
  {
    name: 'texto secundário sobre apoio (eyebrow e "Trocar" da revisão)',
    foreground: 'texto-secundario',
    background: 'superficie-apoio',
    kind: 'text',
  },
  {
    name: 'anel de foco sobre apoio (links "Trocar" da revisão)',
    foreground: 'foco',
    background: 'superficie-apoio',
    kind: 'ui',
  },
  {
    name: 'texto inverso sobre miniatura do Resumo',
    foreground: 'texto-inverso',
    background: 'superficie-miniatura',
    kind: 'text',
  },
  {
    name: 'texto inverso sobre selo de quantidade',
    foreground: 'texto-inverso',
    background: 'superficie-selo-quantidade',
    kind: 'text',
  },
];
