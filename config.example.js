// Copy this file to config.js and fill in the values from Supabase → Settings → API.
// The anon key is safe to expose in client code; RLS protects writes.
// The admin email is the only email allowed to use admin.html (magic-link login).

window.ARCADE_CONFIG = {
  SUPABASE_URL: 'https://YOUR-PROJECT.supabase.co',
  SUPABASE_ANON_KEY: 'YOUR-ANON-KEY',
  ADMIN_EMAIL: 'you@example.com'
};
