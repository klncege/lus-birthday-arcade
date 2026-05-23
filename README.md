# Lu's Birthday Arcade — multiplayer edition

A party game with profiles, leaderboard, and an admin page. Static site (GitHub Pages) + Supabase (Postgres + Storage + Realtime).

```
birthday-arcade/
├── schema.sql           — run once in Supabase SQL editor
├── seed.mjs             — Node script: imports content + images from the old index.html
├── package.json
├── config.example.js    — copy to config.js with your Supabase keys
├── index.html           — guest game (the one you share)
├── admin.html           — Eggie's admin page (magic-link login)
├── js/
│   ├── supabase.js      — shared client + helpers
│   ├── app.js           — game logic (player splash, 10 stations, leaderboard)
│   └── admin.js         — admin CRUD
└── css/styles.css
```

## One-time setup

### 1. Create a Supabase project
- supabase.com → New project (free tier is fine)
- Wait ~1 minute for it to provision.

### 2. Run the schema
- In Supabase → SQL Editor → New query → paste `schema.sql` → Run.
- This creates the tables, views, RLS policies, and the `media` storage bucket.

### 3. Configure
- Copy `config.example.js` → `config.js`
- Fill in `SUPABASE_URL`, `SUPABASE_ANON_KEY` (Project Settings → API)
- Set `ADMIN_EMAIL` to the email you'll use for the admin page

### 4. Seed the database
The seed script reads the **original** `/Users/egekilinc/Downloads/index.html`, extracts all the questions and base64 images, uploads images to Supabase Storage, and inserts everything into the DB.

```bash
cd birthday-arcade
npm install
# Supabase service-role key (Settings → API → service_role) — needed for inserts
export SUPABASE_URL=https://YOUR-PROJECT.supabase.co
export SUPABASE_SERVICE_KEY=eyJ...service-role-key
export ORIGINAL_HTML=/Users/egekilinc/Downloads/index.html
npm run seed
```

You should see something like:
```
✓ uploaded 22 images
✓ inserted 10 stations
✓ inserted 8 presents
✓ inserted 42 questions / 95 options
```

### 5. Try it locally
```bash
npm run serve
# open http://localhost:8080
```

The first time you load it you'll get a "Who are you?" splash. Pick an emoji, type a name, and play.

### 6. Deploy to GitHub Pages
```bash
git init && git add . && git commit -m "init"
gh repo create lus-birthday-arcade --public --source . --push
gh api -X PATCH repos/:owner/lus-birthday-arcade/pages -f source.branch=main -f source.path=/
```
Or via the GitHub UI: Settings → Pages → Source = `main` / `/`.

> ⚠️ Don't commit `config.js` to a public repo — it has your Supabase URL/key. The anon key is technically safe to expose, but if you want to be extra careful: put `config.js` in a private repo, or use GitHub Actions secrets to inject it at deploy.

## During the party

- Share the GitHub Pages URL with guests.
- Each guest picks their own profile on first load. Their `player_id` is stored in localStorage so refreshes don't lose progress.
- The leaderboard tab updates live as people play (via Supabase Realtime).
- You (Eggie) open `/admin.html` → magic-link login → manage everything.

## Admin page features
- Edit any station / question / option without redeploying
- Upload new images (auto-resized, stored in Supabase Storage)
- See all players, their coins, completed stations, purchases
- Mark a purchased present as redeemed (so it doesn't get redeemed twice)
- Reset a single player (lets them replay everything)
- Reset all data (nuclear option)

## Cost
Supabase free tier: 500MB DB, 1GB storage, 2GB bandwidth/month. Plenty for a party.

## Troubleshooting
- **"Failed to load content"** → check `config.js` URL/key are right.
- **Images don't load** → check the `media` bucket exists and is public (it should be after running `schema.sql`).
- **Can't log into admin** → check Supabase → Authentication → Email is enabled, and that `ADMIN_EMAIL` matches the email you're using.
- **Leaderboard not updating live** → Supabase → Database → Replication → make sure `attempts` and `purchases` have realtime enabled.
