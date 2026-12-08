/** Pastas permitidas no Cloudinary: cada ambiente só mexe na sua. */
const CLOUDINARY_FOLDERS = ['dev', 'test', 'prod'] as const
type CloudinaryFolder = (typeof CLOUDINARY_FOLDERS)[number]

export type CloudinaryEnv = {
  cloudName: string
  apiKey: string
  apiSecret: string
  folder: CloudinaryFolder
}

/**
 * Lê e valida as variáveis do Cloudinary na subida do app. Variável vazia ou
 * pasta desconhecida param aqui, com o nome da variável (nunca o valor): sem
 * isso, produção subiria calada e escreveria na raiz da nuvem.
 */
export function cloudinaryEnv(
  env: Record<string, string | undefined> = process.env,
): CloudinaryEnv {
  const read = (name: string): string => {
    const value = env[name]
    if (typeof value !== 'string' || value.trim() === '' || value !== value.trim()) {
      throw new Error(`${name} precisa estar definida no .env (sem espaços).`)
    }
    return value
  }
  const folder = read('CLOUDINARY_FOLDER')
  if (!(CLOUDINARY_FOLDERS as readonly string[]).includes(folder)) {
    throw new Error(`CLOUDINARY_FOLDER precisa ser uma de: ${CLOUDINARY_FOLDERS.join(', ')}.`)
  }
  return {
    cloudName: read('CLOUDINARY_CLOUD_NAME'),
    apiKey: read('CLOUDINARY_API_KEY'),
    apiSecret: read('CLOUDINARY_API_SECRET'),
    folder: folder as CloudinaryFolder,
  }
}
