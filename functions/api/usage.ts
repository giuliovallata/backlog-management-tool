import { authenticate, failure, json, usage, type PageContext } from '../_lib/shared'

export const onRequestGet = async ({ request, env }: PageContext): Promise<Response> => {
  try { await authenticate(request,env); return json(await usage(env)) }
  catch (cause) { return failure(cause) }
}
