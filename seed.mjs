// seed.mjs — one-time content migration from the original index.html into Supabase.
//
// Usage:
//   export SUPABASE_URL=https://YOUR-PROJECT.supabase.co
//   export SUPABASE_SERVICE_KEY=eyJ...service-role-key
//   export ORIGINAL_HTML=/Users/egekilinc/Downloads/index.html
//   npm run seed
//
// Idempotent: re-running will upsert the same content. Player attempts/purchases
// are NOT touched.

import fs from 'node:fs';
import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL         = required('SUPABASE_URL');
const SUPABASE_SERVICE_KEY = required('SUPABASE_SERVICE_KEY');
const ORIGINAL_HTML        = process.env.ORIGINAL_HTML || '/Users/egekilinc/Downloads/index.html';

function required(name) {
  const v = process.env[name];
  if (!v) { console.error(`✗ missing env var ${name}`); process.exit(1); }
  return v;
}

const supa = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY, {
  auth: { persistSession: false }
});

// ---------------------------------------------------------------- read & extract

console.log(`→ reading ${ORIGINAL_HTML}`);
const src = fs.readFileSync(ORIGINAL_HTML, 'utf8');

/** Extract `const NAME = <literal>;` and eval the literal. Works for arrays, strings, objects. */
function extractConst(name) {
  const re = new RegExp(`(?:const|var|let)\\s+${name}\\s*=\\s*`, 'g');
  const m = re.exec(src);
  if (!m) throw new Error(`could not find const ${name}`);
  let i = m.index + m[0].length;
  // Skip whitespace
  while (/\s/.test(src[i])) i++;
  const start = i;
  const opener = src[i];
  if (opener === '[' || opener === '{') {
    // bracket-match, respecting strings + escapes
    const close = opener === '[' ? ']' : '}';
    let depth = 0, inStr = false, strCh = '', esc = false;
    for (; i < src.length; i++) {
      const ch = src[i];
      if (inStr) {
        if (esc) { esc = false; continue; }
        if (ch === '\\') { esc = true; continue; }
        if (ch === strCh) { inStr = false; }
        continue;
      }
      if (ch === '"' || ch === "'" || ch === '`') { inStr = true; strCh = ch; continue; }
      if (ch === opener) depth++;
      else if (ch === close) { depth--; if (depth === 0) { i++; break; } }
    }
    return src.slice(start, i);
  } else if (opener === "'" || opener === '"' || opener === '`') {
    // single string literal
    let esc = false;
    for (i = start + 1; i < src.length; i++) {
      const ch = src[i];
      if (esc) { esc = false; continue; }
      if (ch === '\\') { esc = true; continue; }
      if (ch === opener) { i++; break; }
    }
    return src.slice(start, i);
  } else {
    // number / identifier — read until ;
    const end = src.indexOf(';', i);
    return src.slice(start, end);
  }
}

function evalLiteral(literal) {
  // The literal is plain JS — eval as expression. Safe because we control input.
  return new Function(`return (${literal});`)();
}

const STATIONS       = evalLiteral(extractConst('STATIONS'));
const PRESENTS       = evalLiteral(extractConst('PRESENTS'));
const LYRICS_QS      = evalLiteral(extractConst('LYRICS_QS'));
const EGGIE_QS       = evalLiteral(extractConst('EGGIE_QS'));
const NIKLAS_TRAITS  = evalLiteral(extractConst('NIKLAS_TRAITS'));
const FOODS          = evalLiteral(extractConst('FOODS'));
const APP_QS         = evalLiteral(extractConst('APP_QS'));
const CAT_QS         = evalLiteral(extractConst('CAT_QS'));
const POOL_NAMES     = evalLiteral(extractConst('POOL_NAMES'));
const NM_BOARD       = evalLiteral(extractConst('NM_BOARD'));
const NM_CORRECT     = evalLiteral(extractConst('NM_CORRECT'));
const NM_COL_LABELS  = evalLiteral(extractConst('NM_COL_LABELS'));

const HAILY_IMG      = evalLiteral(extractConst('HAILY_IMG'));
const AVOCATO_IMG    = evalLiteral(extractConst('AVOCATO_IMG'));
const POOL_PHOTO_1   = evalLiteral(extractConst('POOL_PHOTO_1'));
const POOL_PHOTO_2   = evalLiteral(extractConst('POOL_PHOTO_2'));
const NM_PHOTO       = evalLiteral(extractConst('NM_PHOTO'));

const BG_PHOTOS      = evalLiteral(extractConst('BG_PHOTOS'));
const FOOD_PHOTOS    = evalLiteral(extractConst('FOOD_PHOTOS'));
const AI_ROUNDS      = evalLiteral(extractConst('AI_ROUNDS'));

console.log(`✓ parsed: ${STATIONS.length} stations, ${PRESENTS.length} presents, ${LYRICS_QS.length} lyrics qs, etc.`);

// ---------------------------------------------------------------- upload images

/** Upload a data: URL to Supabase Storage. Returns the public URL. */
async function uploadDataUrl(dataUrl, path) {
  const match = /^data:([^;]+);base64,(.*)$/.exec(dataUrl);
  if (!match) throw new Error(`bad data url for ${path}`);
  const mime = match[1];
  const buf = Buffer.from(match[2], 'base64');
  const { error } = await supa.storage.from('media').upload(path, buf, {
    contentType: mime,
    upsert: true
  });
  if (error) throw error;
  const { data } = supa.storage.from('media').getPublicUrl(path);
  return data.publicUrl;
}

console.log('→ uploading images…');
const urls = {};
let uploaded = 0;

urls.haily   = await uploadDataUrl(HAILY_IMG,    'cats/haily.jpg');     uploaded++;
urls.avocato = await uploadDataUrl(AVOCATO_IMG,  'cats/avocato.jpg');   uploaded++;
urls.pool1   = await uploadDataUrl(POOL_PHOTO_1, 'pool/photo-1.jpg');   uploaded++;
urls.pool2   = await uploadDataUrl(POOL_PHOTO_2, 'pool/photo-2.jpg');   uploaded++;
urls.nm      = await uploadDataUrl(NM_PHOTO,     'nochmal/board.jpg');  uploaded++;

urls.bg = [];
for (let i = 0; i < BG_PHOTOS.length; i++) {
  urls.bg.push(await uploadDataUrl(BG_PHOTOS[i], `bg/slide-${i}.jpg`));
  uploaded++;
}

urls.food = [];
for (let i = 0; i < FOOD_PHOTOS.length; i++) {
  const p = FOOD_PHOTOS[i];
  const url = await uploadDataUrl(p.src, `food/rank-${p.rank}.jpg`);
  urls.food.push({ ...p, src: url });
  uploaded++;
}

urls.ai = [];
for (const r of AI_ROUNDS) {
  const fake = await uploadDataUrl(r.fake, `ai/${r.name}-fake.jpg`);   uploaded++;
  const real = await uploadDataUrl(r.real, `ai/${r.name}-real.jpg`);   uploaded++;
  urls.ai.push({ ...r, fake, real });
}

console.log(`✓ uploaded ${uploaded} images`);

// ---------------------------------------------------------------- DB inserts

async function upsert(table, rows, onConflict) {
  if (!rows.length) return;
  const { error } = await supa.from(table).upsert(rows, { onConflict });
  if (error) { console.error(`✗ upsert ${table}:`, error); throw error; }
}

// stations
const stationRows = STATIONS.map((s, i) => ({
  id: s.id, icon: s.icon, name: s.name, description: s.desc,
  ready: !!s.ready, sort_order: i,
  config: stationConfig(s.id)
}));

function stationConfig(id) {
  switch (id) {
    case 's4': return { foods: FOODS };
    case 's6': return { food_photos: urls.food };
    case 's7': return { haily_img: urls.haily, avocato_img: urls.avocato };
    case 's8': return { names: POOL_NAMES, photos: [urls.pool1, urls.pool2], not_there_correct: 2 };
    case 's9': return {};
    case 's10': return { board: NM_BOARD, photo: urls.nm, correct: NM_CORRECT, col_labels: NM_COL_LABELS };
    default: return {};
  }
}

await upsert('stations', stationRows, 'id');
console.log(`✓ inserted ${stationRows.length} stations`);

// presents
const presentRows = PRESENTS.map((p, i) => ({
  id: p.id, emoji: p.emoji, name: p.name, price: p.price, sort_order: i, visible: true
}));
await upsert('presents', presentRows, 'id');
console.log(`✓ inserted ${presentRows.length} presents`);

// ---------- questions + options ----------
// Wipe and re-insert all questions so re-running keeps it clean.
const { error: delQ } = await supa.from('questions').delete().neq('id', '00000000-0000-0000-0000-000000000000');
if (delQ) throw delQ;

let qCount = 0, oCount = 0;

async function addQ(stationId, type, prompt, sub, mediaUrl, payload, sortOrder, options=[]) {
  const { data, error } = await supa.from('questions').insert({
    station_id: stationId, type, prompt, sub: sub || null,
    media_url: mediaUrl || null, payload: payload || {}, sort_order: sortOrder
  }).select().single();
  if (error) throw error;
  qCount++;
  if (options.length) {
    const optRows = options.map((o, i) => ({
      question_id: data.id, label: o.label, is_correct: !!o.is_correct,
      sort_order: i, payload: o.payload || {}
    }));
    const { error: e2 } = await supa.from('options').insert(optRows);
    if (e2) throw e2;
    oCount += optRows.length;
  }
  return data;
}

// s1 lyrics
for (let i = 0; i < LYRICS_QS.length; i++) {
  const q = LYRICS_QS[i];
  await addQ('s1', 'mcq', q.q, `${q.lang} — ${q.song}`, q.sp, { lang: q.lang, song: q.song, spotify: q.sp }, i,
    q.opts.map((o, j) => ({ label: o, is_correct: j === q.correct })));
}

// s2 eggie
for (let i = 0; i < EGGIE_QS.length; i++) {
  const q = EGGIE_QS[i];
  await addQ('s2', 'mcq', q.q, q.sub, null, {}, i,
    q.opts.map((o, j) => ({ label: o, is_correct: j === q.correct })));
}

// s3 red flag — single trait question
await addQ('s3', 'trait',
  'Which of these does NOT belong to Niklas?',
  'Tap every trait that sounds nothing like him. There are 3 fake-good qualities — find them.',
  null, {}, 0,
  NIKLAS_TRAITS.map(t => ({ label: t.t, is_correct: !!t.good }))   // is_correct = "is fake-good = should be picked"
);

// s4 blind food ranking — one question, foods in station.config
await addQ('s4', 'blind-rank',
  'Blind food ranking',
  'You don\'t see what\'s coming next. Place each food on the ranking from 1 (best) to 10 (worst).',
  null, { foods: FOODS, base_xp: 80 }, 0);

// s5 applications
for (let i = 0; i < APP_QS.length; i++) {
  const q = APP_QS[i];
  if (q.type === 'mcq') {
    await addQ('s5', 'mcq', q.q, null, null, { xp_per_correct: 15 }, i,
      q.opts.map((o, j) => ({ label: o, is_correct: j === q.correct })));
  } else {
    await addQ('s5', 'slider', q.q, null, null, {
      min: q.min, max: q.max, step: q.step, start: q.start,
      correct: q.correct, tolerance: q.tolerance, label: q.label,
      xp_per_correct: 15
    }, i);
  }
}

// s6 WhatsApp — 2 sliders + 1 photo sort
await addQ('s6', 'slider', 'How many WhatsApp group chats are Eggie and Lu BOTH in?', null, null,
  { min: 0, max: 200, step: 1, start: 0, correct: 78, tolerance: 8, label: 'groups', xp_per_correct: 35 }, 0);
await addQ('s6', 'slider', 'How many food ratings did we post in our 2-person food chat?', null, null,
  { min: 0, max: 150, step: 1, start: 0, correct: 59, tolerance: 7, label: 'ratings', xp_per_correct: 35 }, 1);
await addQ('s6', 'photo-sort', 'Food ranking sort',
  'Rank the 8 food photos from #1 (best rating) to #8 (worst). Tap a photo, then a rank slot.',
  null, { photos: urls.food, base_xp: 30, max_bonus: 100 }, 2);

// s7 cats
for (let i = 0; i < CAT_QS.length; i++) {
  const q = CAT_QS[i];
  await addQ('s7', 'cat', q.s, null, null, { xp_per_correct: 14 }, i, [
    { label: 'Haily',   is_correct: q.a === 'haily',   payload: { value: 'haily' } },
    { label: 'Avocato', is_correct: q.a === 'avocato', payload: { value: 'avocato' } }
  ]);
}

// s8 pool
await addQ('s8', 'mcq',
  'Who was NOT at the pool party?',
  null, urls.pool1, { xp: 40 }, 0,
  POOL_NAMES.map((n, j) => ({ label: n, is_correct: j === 2 })));   // Sofia (idx 2)
await addQ('s8', 'fuzzy-text',
  'Who drank the LEAST amount of beer in rage cage?',
  'Hint: not who you think.', urls.pool2,
  { fuzzy_targets: ['liselotte','lieselotte','lise','lotte','baby','thebaby','lisel'], xp: 40 }, 1);

// s9 AI animals
for (let i = 0; i < urls.ai.length; i++) {
  const r = urls.ai[i];
  await addQ('s9', 'ai-spot',
    `Spot the AI animal — ${r.sceneNote}`,
    `How many of the ${r.animalLabel} in this scene are AI-generated?`,
    r.fake,
    { fake: r.fake, real: r.real, correct: 2, xp_per_correct: 30, animal: r.animalLabel },
    i,
    [0,1,2,3].map(n => ({ label: String(n), is_correct: n === 2, payload: { count: n } }))
  );
}

// s10 noch mal
await addQ('s10', 'slider',
  'Lu had one legendary clean run. How many points did she score?',
  null, null,
  { min: 0, max: 200, step: 1, start: 0, correct: 90, tolerance: 8, label: 'points', xp_per_correct: 35 }, 0);
await addQ('s10', 'grid-pick',
  'Find the un-crossed square',
  'Eggie almost crossed every square in one run. Find the one un-crossed square. Up to 3 tries.',
  urls.nm,
  { board: NM_BOARD, correct: NM_CORRECT, col_labels: NM_COL_LABELS, xp_tiers: [80, 40, 15] },
  1);

console.log(`✓ inserted ${qCount} questions / ${oCount} options`);

// background slides — stored in a singleton 'config' row on station 's1'? No, let's store on a special row.
// Simpler: store BG urls in stations.s_meta? Use a dedicated key in a "settings" table — but we don't have one.
// For simplicity put bg slides in stations.config of every station? No — make a 'global' row in stations.config:
// Actually: use s1's config too? Cleanest: add to all stations? No. Let's store on s1 since it's first.
// Best: store in app_settings via a singleton — but we don't have a settings table. Just put on station s1:
{
  const { data: s1 } = await supa.from('stations').select('config').eq('id', 's1').single();
  const merged = { ...(s1?.config || {}), bg_photos: urls.bg };
  await supa.from('stations').update({ config: merged }).eq('id', 's1');
}

console.log('\n✓ done. Open index.html to test.');
