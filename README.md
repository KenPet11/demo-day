# Demo Day

The app for Demo Day of Building AI Ventures (Harvard Business School, fall 2026): a guide to every venture on the floor, and the play money the room invests with.

- **Where it runs:** https://kenpet11.github.io/demo-day/ (a static page) on a Supabase database.
- **No sign-in.** The guide opens with the password, a personal link, or a table card or door sign scanned at Demo Day.
- **No one's data is in this repository.** Names, pictures and every venture's words live in the database and are sent only after the password. Pictures sit in private storage behind signed addresses that expire.

## How it is put together

| Part | Where |
| --- | --- |
| The page | `src/` (Vite, React, TypeScript, Tailwind, shadcn/ui) |
| The look | `src/theme/looks/*.css`: one file of tokens per look |
| Tables, closed to the API | `supabase/migrations/001_schema.sql` |
| The money rules | `supabase/migrations/002_api.sql`, function `invest` |
| What only the host can do | `supabase/migrations/003_host.sql` |
| The rule tests | `supabase/migrations/004_tests.sql`, `007`, `008` and `009`: `select * from app.run_tests();` |
| Keeping owner-rights functions out of the exposed schema | `supabase/migrations/005_private_definers.sql` |
| Students by their own link only: the host's one setting, off by default | `supabase/migrations/007_students_by_link.sql` |
| The host's stage, the room's board, the kickoff practice bet, the reveal | `supabase/migrations/008_host_board.sql` |
| A venture that takes feedback, not money, and never pitches (its builder audits the course) | `supabase/migrations/009_feedback_only.sql`, `src/screens/Feedback.tsx` |
| The host screen (`#/host`, opens with the host key) | `src/host/` |
| The room's board for the projector (`#/board`) | `src/board/`, `src/theme/board-screen.css` |
| The whole day rehearsed in a browser | `tools/host-e2e.mjs` |
| Picture upload | `supabase/functions/photos/` |

## The rules, in one place

- Students, mentors and guests each hold $1,000,000. A student spends it in the one round they walk; a mentor or guest has $500,000 a round.
- In a round, the biggest bet is at most half of that round's money and every other bet at most a quarter.
- Nothing on your own venture or your partner's.
- A venture marked feedback only takes no money from anyone: its page has a box for a few words to the builder, in the sender's name.
- Every bet carries a reason of at least three words.
- Investing locks when the round's countdown ends.
- The judges split $20,000,000 evenly among those who come and place it on the ventures that pitch, with no cap.
- Nobody sees a total. Each person sees their own account. The room's board carries a winner or a total only for a prize the host has revealed, and the database enforces that: `board` is the one function a non-host can call for it.

## Who a person is

There is no sign-in. A student and a judge each have a personal link; a mentor or guest types their name once. As shipped, a student can also pick their name from a list or type it. The host has one setting that changes that: with it on, a student's account opens only from that student's own link, the list shows no students, and a student's name typed at the door opens a guest of its own that cannot see or move the student's money. `host_link_only(host key, true | false)` flips it.

## The host and the board

The host screen starts, extends, locks and resets each round; marks which judges came; builds the pitch list in private and announces it; runs the pitch clock (three minutes to pitch, three of questions); and reveals the three prizes one at a time. The host's kickoff practice bet runs the same app a guest uses, on practice money that is never a row in the bets. The board follows the host screen by itself. The host key is never in this repository.

The tests run inside a block that is always rolled back, so they are safe on the live database.

## The database after Demo Day

On 3 December 2026 the Supabase project `demo-day` was exported whole (schema, every row, the 32 pictures, the edge function), as the copy to rebuild from if the project is ever deleted. The project stays up for now: people still open the page. The export is not in this repository: it holds names, emails, personal links and pictures. It is on the course owner's laptop, in `%USERPROFILE%\.demo-day\export-2026-12-03\`, with its own `README.txt` and a manifest checked against the live project.

The schema as it stood live is also here, in `supabase/schema-at-close-2026-12-03.sql` (no data in it). Use it rather than `supabase/migrations/`: migrations 007 to 013 and 018 were applied in parts, with fixes, so those files differ from what ran. The export's `schema/applied-migrations/` holds the 28 parts exactly as applied.

To bring it back for the next run of the course:

1. Create a Supabase project and run `supabase/schema-at-close-2026-12-03.sql` in its SQL editor. It makes the `app` schema, its functions, policies and grants, and the private `faces` bucket.
2. Deploy `supabase/functions/photos` with JWT verification off.
3. Put the new project's URL and publishable key in `src/lib/config.ts` and push to `main`; GitHub Pages rebuilds the page.
4. Set a new host key, once, in the SQL editor: `insert into app.settings (key, value) values ('host_hash', extensions.crypt('<new host key>', extensions.gen_salt('bf')));`. Keep the key out of every repository. Then seed the new class's ventures and people with the host scripts (kept with the course notes, outside this repository): they set the password and door code and upload the pictures through `photos`.
5. Check it: `select * from app.run_tests();`

Only to look at the 2026 results again: after step 1, run the export's `load-data.sql` (every row, in key order, ids kept) and upload its `storage/faces/` into the `faces` bucket under the same names. The picture addresses in those rows belonged to the old project, so the seed script's `--photos` run writes new ones.

## Working on it

```
npm install
npm run dev
npm run build
```
