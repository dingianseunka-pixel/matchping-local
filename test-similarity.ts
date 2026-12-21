function stakeNameTokens(value: string): string[] {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .split(" ")
    .filter((t) => t.length > 1);
}

function stakeNameSimilarity(a: string, b: string): number {
  const left = stakeNameTokens(a);
  const right = stakeNameTokens(b);
  if (!left.length || !right.length) return 0;
  const hits = left.filter((token) => right.includes(token)).length;
  return hits / Math.max(left.length, right.length);
}

const tests = [
    ["Real Madrid", "Real Madrid"],
    ["Manchester United", "Man Utd"],
    ["Manchester United", "Manchester Utd"],
    ["Manchester United", "Manchester United FC"],
    ["LA Lakers", "Los Angeles Lakers"],
    ["Djurgården", "Djurgardens IF"],
];

for (const [a, b] of tests) {
    console.log(`"${a}" vs "${b}": ${stakeNameSimilarity(a, b)}`);
}
