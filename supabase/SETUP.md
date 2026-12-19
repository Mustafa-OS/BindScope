# Supabase setup

Fifteen minutes, and the product works without it the whole time. Nothing below
is required for the demo.

## 1. Make the project

1. Go to supabase.com and create a project. Note the database password.
2. Wait for it to provision, about two minutes.
3. Project Settings → API. Copy the **Project URL** and the **anon public** key.

## 2. Create the table

SQL Editor → New query → paste all of `supabase/schema.sql` → Run.

It creates one table, `runs`, with row-level security on. A signed-in person
sees only their own runs. Anonymous runs are readable by anyone with the anon
key, which is deliberate: the demo must work with nobody signed in, and no
personal data goes in the table.

## 3. Point the app at it

Add to `.env` in the project root, for the backend:

```
SUPABASE_URL=https://<project>.supabase.co
SUPABASE_ANON_KEY=<anon public key>
```

And to `frontend/.env.local`, for the interface:

```
VITE_SUPABASE_URL=https://<project>.supabase.co
VITE_SUPABASE_ANON_KEY=<anon public key>
```

Restart both. `GET /health` will report `"supabase": {"configured": true,
"reachable": true}` and the header will say "synced".

## 4. Email sign-in

Authentication → Providers → Email is on by default and sends magic links with
no extra setup. Authentication → URL Configuration: add `http://localhost:5173`
to the redirect allow list.

Sign-in is optional everywhere. Without it runs are anonymous and still saved.

## What this does and does not do

**Does:** mirrors every finished run to Postgres, gives the interface a history
list, files runs under a person when signed in, and lets a run be reopened from
another machine.

**Does not:** become a dependency. The backend writes local JSON first and
pushes afterwards. If Supabase is missing, down, or rejects the write, the run
still succeeds, the interface still shows everything, and the failure is
recorded on the run rather than raised. `/history` falls back to local files.

That was the condition for adding it at all: a live demo must not depend on a
third-party service being up at the moment you present.

## Checking it

```bash
python scripts/store.py          # prints whether it is configured and reachable
python scripts/demo_check.py     # the full readiness report
```
