const LEADING_COMMENTS_AND_SPACE =
  /^(?:\s+|--[^\n]*(?:\n|$)|\/\*[\s\S]*?\*\/)*/;
const MUTATION_PATTERN = /^(?:insert|update|delete|truncate|merge)\b/i;

export function isMutatingSql(query: unknown): boolean {
  let sql = '';
  if (typeof query === 'string') {
    sql = query;
  } else if (query && typeof query === 'object') {
    const text = (query as { text?: unknown }).text;
    if (typeof text === 'string') sql = text;
  }
  if (!sql) return false;
  return MUTATION_PATTERN.test(sql.replace(LEADING_COMMENTS_AND_SPACE, ''));
}
