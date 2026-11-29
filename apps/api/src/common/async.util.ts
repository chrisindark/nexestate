/**
 * Run async work in order on a single connection. Supabase transaction pooling
 * does not support query pipelining, so parallel `client.query()` calls on one
 * client are unsafe even though node-postgres queues them.
 */
export async function runSequentially<T>(tasks: Array<() => Promise<T>>): Promise<T[]> {
  const results: T[] = [];
  for (const task of tasks) {
    results.push(await task());
  }
  return results;
}
