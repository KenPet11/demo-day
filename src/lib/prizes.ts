import type { PrizeKey } from './api'

// The three prizes, in the order they are given. The host screen and the board both read this.
export const PRIZE_ORDER: PrizeKey[] = ['cx', 'spark', 'judgment']
export const PRIZES: Record<PrizeKey, { title: string; line: string }> = {
  cx: { title: 'Best customer experience', line: 'The most tokens left on a venture’s card.' },
  spark: { title: 'Most Spark points', line: 'The top of the Class Board’s Spark tab.' },
  judgment: { title: 'Best AI Native Judgment', line: 'The most money from the room and the judges combined.' },
}
