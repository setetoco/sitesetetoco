import { redirect } from 'next/navigation'

/** O checkout começa pela Entrega. */
export default function Checkout() {
  redirect('/checkout/entrega')
}
