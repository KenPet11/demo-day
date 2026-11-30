# Demo Day

The app for Demo Day of Building AI Ventures (Harvard Business School, fall 2026): a guide to every venture on the floor, and the play money the room invests with.

- **Where it runs:** https://kenpet11.github.io/demo-day/ (a static page) on a Supabase database.
- **No sign-in.** The guide opens with a password, a personal link, or a code scanned in the room.
- **No one's data is in this repository.** Names, pictures and every venture's words live in the database and are sent only after the password. Pictures sit in private storage behind signed addresses that expire.

## How it is put together

| Part | Where |
| --- | --- |
| The page | `src/` (Vite, React, TypeScript, Tailwind, shadcn/ui) |
| The look | `src/theme/looks/*.css`: one file of tokens per look |
| Tables, closed to the API | `supabase/migrations/001_schema.sql` |
| The money rules | `supabase/migrations/002_api.sql`, function `invest` |
| What only the host can do | `supabase/migrations/003_host.sql` |
| The rule tests | `supabase/migrations/004_tests.sql`: `select * from app.run_tests();` |
| Keeping owner-rights functions out of the exposed schema | `supabase/migrations/005_private_definers.sql` |
| Picture upload | `supabase/functions/photos/` |

## The rules, in one place

- Students, mentors and guests each hold $1,000,000. A student spends it in the one round they walk; a mentor or guest has $500,000 a round.
- In a round, the biggest bet is at most half of that round's money and every other bet at most a quarter.
- Nothing on your own venture or your partner's.
- Every bet carries a reason of at least three words.
- Investing locks when the round's countdown ends.
- The judges split $20,000,000 evenly among those who come and place it on the ventures that pitch, with no cap.
- Nobody sees a total. Each person sees their own account.

The tests run inside a block that is always rolled back, so they are safe on the live database.

## Working on it

```
npm install
npm run dev
npm run build
```
