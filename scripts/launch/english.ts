import ts from 'typescript'

import { lineException, type Leftover } from './leftovers.ts'

/**
 * Texto de interface em inglês, para `pnpm check:launch`. Lê o código com o
 * parser do TypeScript e olha só o que vira texto de tela:
 * - texto JSX (`<p>…</p>`, `{'…'}`, `{`…`}`);
 * - valor de atributo/propriedade de texto (title, label, placeholder, aria-label, alt, description, message);
 * - mensagem de `new Error(…)` (a loja mostra o erro na tela) e de `toast(…)`.
 * O texto reprova se tiver uma palavra que só existe em inglês. Palavra que também
 * existe em português ou que o português usa (no, total, status, login, e-mail, pix,
 * code de "QR code") fica de fora para não dar falso positivo.
 * Exceção: `check-launch-ok: <motivo>` na própria linha (ver leftovers.ts).
 */
const UI_KEYS = new Set([
  'title',
  'label',
  'placeholder',
  'aria-label',
  'ariaLabel',
  'aria-description',
  'alt',
  'description',
  'message',
])

const ENGLISH_ONLY = new Set(
  `the your you our we they my this that these those there here what which who when where why how
  to of and with without from for by on at an it its if is are was were be been has have had does did
  will would can could should must not please thanks thank welcome sorry try again error errors invalid
  required optional missing failed success successfully unknown something went wrong loading
  low high latest newest oldest arrivals alphabetic price prices sort filter filters search results
  result showing hide view all none new add added delete deleted update updated save saved cancel close
  open submit send sent back next previous cart order orders product products items quantity stock out
  available unavailable shipping billing address addresses payment payments pay account password sign
  register user users name first last phone city state country zip postal enter select choose click home
  shop page details content category categories free tax taxes yes
  internal custom default outline hero impact medium collection collections selection selected ecommerce
  archive archives carousel carousels warning half full third thirds populated docs grid grids block blocks
  form forms enable show caption gallery image images columns column style type size limit key value label
  reference appearance variant options related roles nav`.split(/\s+/),
)

/**
 * O texto tem palavra que só existe em inglês? Caminho ou módulo
 * (`src/lib/payment.ts`, `next/image`) é código citado, não frase.
 * Também usado pelo guarda do painel (`tests/int/admin-pt-br.int.spec.ts`).
 */
export const isEnglishText = (text: string) =>
  (
    text
      .replace(/\S*[/.]\w\S*/g, ' ')
      .toLowerCase()
      .match(/[a-zà-ÿ]+/g) ?? []
  ).some((word) => ENGLISH_ONLY.has(word))

const LOGICAL = new Set([
  ts.SyntaxKind.BarBarToken,
  ts.SyntaxKind.QuestionQuestionToken,
  ts.SyntaxKind.AmpersandAmpersandToken,
])

const nameOf = (name: ts.PropertyName) =>
  ts.isIdentifier(name) || ts.isStringLiteral(name) ? name.text : undefined

/**
 * O literal vira texto de tela? Sobe por `a ? 'x' : 'y'`, `a || 'x'`, `a && 'x'`,
 * parênteses e `as`. Condição e comparação (`tone === 'error'`) não são texto.
 */
function isUiText(node: ts.Node): boolean {
  let n = node
  for (;;) {
    const p = n.parent
    if (ts.isConditionalExpression(p)) {
      if (p.condition === n) return false
    } else if (ts.isBinaryExpression(p)) {
      if (!LOGICAL.has(p.operatorToken.kind)) return false
      if (p.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken && p.left === n)
        return false
    } else if (!ts.isParenthesizedExpression(p) && !ts.isAsExpression(p)) break
    n = p
  }
  const parent = n.parent
  if (ts.isJsxExpression(parent)) {
    const holder = parent.parent
    if (ts.isJsxElement(holder) || ts.isJsxFragment(holder)) return true
    return ts.isJsxAttribute(holder) && UI_KEYS.has(holder.name.getText())
  }
  if (ts.isJsxAttribute(parent)) return UI_KEYS.has(parent.name.getText())
  if (ts.isPropertyAssignment(parent) && parent.initializer === n) {
    const key = nameOf(parent.name)
    return !!key && UI_KEYS.has(key)
  }
  if (ts.isNewExpression(parent) && /Error$/.test(parent.expression.getText())) return true
  if (ts.isCallExpression(parent)) return /^toast(\.\w+)?$/.test(parent.expression.getText())
  return false
}

function literalText(node: ts.Node): string | null {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return node.text
  if (ts.isTemplateExpression(node))
    return node.head.text + node.templateSpans.map((s) => s.literal.text).join('')
  return null
}

export function findEnglishUiText(source: string, file: string): Leftover[] {
  const kind = /\.[jt]sx$/.test(file) ? ts.ScriptKind.TSX : ts.ScriptKind.TS
  const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, kind)
  const lines = source.split('\n')
  const found: Leftover[] = []

  const report = (pos: number, text: string) => {
    if (!text || !isEnglishText(text)) return
    const line = sf.getLineAndCharacterOfPosition(pos).line + 1
    const exception = lineException(lines[line - 1] ?? '')
    if (exception === 'ok') return
    found.push(
      exception === 'sem-motivo'
        ? { category: 'Exceção sem motivo', file, line, text: (lines[line - 1] ?? '').trim() }
        : { category: 'Texto em inglês', file, line, text },
    )
  }

  const visit = (node: ts.Node) => {
    if (ts.isJsxText(node)) {
      const raw = node.text
      report(node.end - raw.length + Math.max(raw.search(/\S/), 0), raw.replace(/\s+/g, ' ').trim())
      return
    }
    const text = literalText(node)
    if (text !== null) {
      if (isUiText(node)) report(node.getStart(sf), text.trim())
      return
    }
    ts.forEachChild(node, visit)
  }
  visit(sf)
  return found
}
