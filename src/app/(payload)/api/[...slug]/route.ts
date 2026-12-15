/* Gerado pelo Payload e mudado pela loja: tudo passa pelo `withApiGuard`. Se o Payload
 * regerar o arquivo, refazer (tests/int/api-guard.int.spec.ts avisa). */
import config from '@payload-config'
import '@payloadcms/next/css'
import {
  REST_DELETE,
  REST_GET,
  REST_OPTIONS,
  REST_PATCH,
  REST_POST,
  REST_PUT,
} from '@payloadcms/next/routes'

// Da loja: limite por IP e teto de bytes (src/lib/http/apiGuard.ts).
import { withApiGuard } from '@/lib/http/apiGuard'

export const GET = withApiGuard(REST_GET(config))
export const POST = withApiGuard(REST_POST(config))
export const DELETE = withApiGuard(REST_DELETE(config))
export const PATCH = withApiGuard(REST_PATCH(config))

export const PUT = withApiGuard(REST_PUT(config))
export const OPTIONS = withApiGuard(REST_OPTIONS(config))
