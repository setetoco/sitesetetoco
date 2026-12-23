import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'

/**
 * Leitura da documentação para os testes que a protegem (`tests/int/docs-*.int.spec.ts`).
 * A lista de arquivos vem do git, então o que o `.gitignore` tira nunca é aberto; arquivo de
 * ambiente fica fora mesmo se um dia entrar na lista. Só o `.env.example` é lido.
 */

const ENV_FILE = /(^|\/)\.env(?!\.example$)[^/]*$/

/** Arquivos do repositório que existem na pasta: os do git e os novos ainda sem commit. */
export const REPO_FILES: readonly string[] = execFileSync(
  'git',
  ['ls-files', '--cached', '--others', '--exclude-standard', '-z'],
  { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
)
  .split('\0')
  .filter((file) => file && !ENV_FILE.test(file) && existsSync(file))

const texts = new Map<string, string>()

/** Texto de um arquivo do repositório (cada um é lido uma vez só). */
export function readRepo(file: string): string {
  const known = texts.get(file)
  if (known !== undefined) return known
  const text = readFileSync(path.join(process.cwd(), file), 'utf8')
  texts.set(file, text)
  return text
}

/** Texto fora dos blocos de código (os modelos mostram caminhos e IDs de mentira). */
export function proseOf(markdown: string): string {
  return markdown.replace(/^```[\s\S]*?^```/gm, '')
}

/** Títulos do documento, em texto puro (sem link, crase nem negrito). */
export function headings(markdown: string): string[] {
  return [...proseOf(markdown).matchAll(/^#{1,6} +(.+)$/gm)].map((m) =>
    m[1]
      .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/[`*]/g, '')
      .trim(),
  )
}

/** Âncora que o GitHub dá a um título (sem o número que ele põe nos repetidos). */
export function slugOf(heading: string): string {
  return heading
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\s_-]/gu, '')
    .replace(/\s/g, '-')
}

/** Seções `##` do documento, na ordem. */
export function sections(markdown: string): { title: string; body: string }[] {
  return markdown
    .split(/^## +/m)
    .slice(1)
    .map((part) => {
      const [title, ...body] = part.split('\n')
      return { title: title.trim(), body: body.join('\n') }
    })
}

/** Linhas de tabela, já em células (`\|` não separa), sem a linha de traços. */
export function tableRows(markdown: string): string[][] {
  return markdown
    .split('\n')
    .filter((line) => line.startsWith('|') && !/^\|[\s|:-]+$/.test(line))
    .map((line) =>
      line
        .trimEnd()
        .split(/(?<!\\)\|/)
        .slice(1, -1)
        .map((cell) => cell.trim()),
    )
}
