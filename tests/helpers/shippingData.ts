let count = 0

/**
 * SKU, peso e medidas que produto sem variações e variação publicados exigem
 * (src/fields/shippingData.ts). SKU único entre os processos (Vitest e Playwright) e só com
 * dígitos: a busca indexa o SKU, e letras poderiam casar com o termo buscado.
 */
export const shippingData = () => ({
  sku: `${process.pid}-${Date.now()}-${++count}`,
  weight: 350,
  height: 15,
  width: 6,
  length: 6,
})
