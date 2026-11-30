import type { PrizeKey } from './api'

// The three prizes, in the order they are given. The host screen and the board both read this.
export const PRIZE_ORDER: PrizeKey[] = ['cx', 'spark', 'judgment']
export const PRIZES: Record<PrizeKey, { title: string; line: string }> = {
  cx: { title: 'Best customer experience', line: 'Voted by the room, one vote each.' },
  spark: { title: 'Most Spark points', line: 'The most Spark, the class’s own points, earned across the course.' },
  judgment: { title: 'Best AI Native Judgment', line: 'The most money from the room and the judges combined.' },
}
