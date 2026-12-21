import re

with open('src/lib/stake.server.ts', 'r') as f:
    content = f.read()

# Fix eventLinks regex
old_re = r'https://stake\\.com/(\?:\[a-z\]{2}/)\?sports/${sport}/\[a-z0-9-\]+\/\[a-z0-9-\]+'
new_re = r'https://stake\\.com/(?:[a-z]{2}/)?sports//[a-z0-9-]+(/[a-z0-9-]+)*'
# The literal in code is: `https://stake\.com/(?:[a-z]{2}/)?sports/${sport}/[a-z0-9-]+/[a-z0-9-]+`
content = content.replace(
    '`https://stake\\.com/(?:[a-z]{2}/)?sports/${sport}/[a-z0-9-]+/[a-z0-9-]+`',
    '`https://stake\\.com/(?:[a-z]{2}/)?sports/${sport}/[a-z0-9-]+(/[a-z0-9-]+)*`'
)

# Improve stakeNameTokens
old_tokens = """function stakeNameTokens(value: string): string[] {
  return value
    .normalize("NFD")
    .replace(/[\\u0300-\\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .split(" ")
    .filter((t) => t.length > 1);
}"""

new_tokens = """function stakeNameTokens(value: string): string[] {
  return value
    .normalize("NFD")
    .replace(/[\\u0300-\\u036f]/g, "")
    .toLowerCase()
    .replace(/['\u2019]s\\b/g, "") // remove possessive 's
    .replace(/[^a-z0-9]+/g, " ")
    .split(" ")
    .filter((t) => t.length > 1)
    .map(t => (t.endsWith('s') && t.length > 5) ? t.slice(0, -1) : t);
}"""

# Use a more robust replace for the functions
similarity_block = """function stakeNameSimilarity(a: string, b: string): number {
  const left = stakeNameTokens(a);
  const right = stakeNameTokens(b);
  if (!left.length || !right.length) return 0;
  const hits = left.filter((token) => right.includes(token)).length;
  return hits / Math.max(left.length, right.length);
}"""

new_similarity_block = """function stakeNameSimilarity(a: string, b: string): number {
  const left = stakeNameTokens(a);
  const right = stakeNameTokens(b);
  if (!left.length || !right.length) return 0;
  
  const shorter = left.length <= right.length ? left : right;
  const longer = left.length <= right.length ? right : left;
  
  const hits = shorter.filter((token) => longer.includes(token)).length;
  const score = hits / shorter.length;
  const lengthPenalty = Math.min(left.length, right.length) / Math.max(left.length, right.length);
  
  return score * (0.8 + 0.2 * lengthPenalty);
}"""

content = content.replace(old_tokens, new_tokens)
content = content.replace(similarity_block, new_similarity_block)

with open('src/lib/stake.server.ts', 'w') as f:
    f.write(content)
