/** Browser-side caller for the painter Host exact Fetch RPC routes. */
export async function painterRpc(ctx: any, endpoint: string, payload: unknown): Promise<any> {
  const connection = ctx.get?.('connection') ?? ctx.connection
  if (connection === undefined) throw new Error('connection service is unavailable')
  const result = await connection.rpc.call('/api', `painter/${endpoint}`, payload)
  if (result === null || typeof result !== 'object' || result.ok !== true) {
    throw new Error(result?.error?.message ?? 'RPC failed')
  }
  return result.value
}
