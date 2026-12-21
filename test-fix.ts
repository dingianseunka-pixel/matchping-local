function stakeNameTokens(value: string): string[] {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .split(" ")
    .filter((t) => t.length > 1)
    .map(t => (t.endsWith('s') && t.length > 4) ? t.slice(0, -1) : t);
}

function stakeNameSimilarity(a: string, b: string): number {
  const left = stakeNameTokens(a);
  const right = stakeNameTokens(b);
  if (!left.length || !right.length) return 0;
  
  // Use a mix of token hits and substring matches for robustness
  let hits = 0;
  for (const l of left) {
    if (right.some(r => r === l || (l.length > 3 && r.includes(l)) || (r.length > 3 && l.includes(r)))) {
      hits++;
    }
  }
  
  return hits / Math.max(left.length, right.length);
}

const tests = [
    ["Real Madrid", "Real Madrid"],
    ["Manchester United", "Man Utd"],
    ["Manchester United", "Manchester Utd"],
    ["Manchester United", "Manchester United FC"],
    ["LA Lakers", "Los Angeles Lakers"],
    ["Djurgården", "Djurgardens IF"],
    ["Inter Milan", "Inter"],
];

for (const [a, b] of tests) {
    console.log(`"${a}" vs "${b}": ${stakeNameSimilarity(a, b)}`);
}
