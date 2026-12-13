// Three small games. The rules are plain functions so they can be tested.
const LINES = [[0,1,2],[3,4,5],[6,7,8],[0,3,6],[1,4,7],[2,5,8],[0,4,8],[2,4,6]];
export const winner = b => LINES.map(([a, x, y]) => b[a] && b[a] === b[x] && b[a] === b[y] ? b[a] : '').find(Boolean)
  || (b.every(Boolean) ? 'draw' : '');

// The computer wins if it can, blocks if it must, otherwise takes the best free square.
export function computerMove(board, random = Math.random) {
  const free = board.map((v, i) => v ? -1 : i).filter(i => i >= 0);
  for (const mark of ['O', 'X']) {
    const i = free.find(i => winner(board.map((v, j) => j === i ? mark : v)) === mark);
    if (i !== undefined) return i;
  }
  if (!board[4]) return 4;
  return free[Math.floor(random() * free.length)];
}

export function shuffledPairs(faces, random = Math.random) {
  const cards = [...faces, ...faces];
  for (let i = cards.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [cards[i], cards[j]] = [cards[j], cards[i]];
  }
  return cards;
}
