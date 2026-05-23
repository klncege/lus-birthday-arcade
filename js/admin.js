// admin.js — magic-link gated CRUD for content, plus player & leaderboard tools.

import { supa, ADMIN_EMAIL } from './supabase.js';

const $ = id => document.getElementById(id);
$('admin-email-display').textContent = ADMIN_EMAIL || '(set ADMIN_EMAIL in config.js)';

let session = null;

// ---------- auth bootstrap ----------
(async () => {
  const { data } = await supa.auth.getSession();
  session = data?.session || null;
  if (session) onAuthed();
  supa.auth.onAuthStateChange((_e, s) => {
    session = s;
    if (s) onAuthed();
  });
})();

$('login-btn').onclick = async () => {
  const email = $('login-email').value.trim();
  if (!email) return;
  $('login-status').textContent = 'Sending…';
  const { error } = await supa.auth.signInWithOtp({
    email,
    options: { emailRedirectTo: window.location.href }
  });
  $('login-status').textContent = error
    ? 'Error: ' + error.message
    : 'Check your email and click the link.';
};

function isAdmin() {
  return session?.user?.email && session.user.email.toLowerCase() === (ADMIN_EMAIL||'').toLowerCase();
}

async function onAuthed() {
  if (!isAdmin()) {
    $('login-status').textContent = `Signed in as ${session.user.email}, but only ${ADMIN_EMAIL} is allowed. Sign out and try again.`;
    return;
  }
  $('login').remove();
  mountAdmin();
}

// ---------- UI ----------
function mountAdmin() {
  $('page').innerHTML = `
    <div class="admin-header">
      <h1>🎛 Arcade admin</h1>
      <div>
        <span style="font-size:12px;color:var(--color-text-secondary);margin-right:10px;">${session.user.email}</span>
        <button class="admin-btn secondary" id="signout">Sign out</button>
      </div>
    </div>
    <div class="admin-tabs">
      <button class="admin-tab active" data-tab="content">Stations & Questions</button>
      <button class="admin-tab" data-tab="presents">Presents</button>
      <button class="admin-tab" data-tab="players">Players</button>
      <button class="admin-tab" data-tab="leaderboard">Leaderboard</button>
      <button class="admin-tab" data-tab="media">Media</button>
      <button class="admin-tab" data-tab="danger">Danger zone</button>
    </div>
    <div id="admin-content"></div>
  `;
  $('signout').onclick = async () => { await supa.auth.signOut(); location.reload(); };
  document.querySelectorAll('.admin-tab').forEach(t => {
    t.onclick = () => {
      document.querySelectorAll('.admin-tab').forEach(x => x.classList.remove('active'));
      t.classList.add('active');
      renderTab(t.dataset.tab);
    };
  });
  renderTab('content');
}

async function renderTab(tab) {
  const root = $('admin-content');
  root.innerHTML = '<div class="loading">Loading…</div>';
  if (tab === 'content')      await renderContent(root);
  else if (tab === 'presents')await renderPresents(root);
  else if (tab === 'players') await renderPlayers(root);
  else if (tab === 'leaderboard') await renderLeaderboard(root);
  else if (tab === 'media')   renderMedia(root);
  else if (tab === 'danger')  renderDanger(root);
}

function toast(msg, isError=false) {
  const t = document.createElement('div');
  t.className = 'toast' + (isError?' error':'');
  t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 2500);
}
const esc = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

// ---------- content tab ----------
async function renderContent(root) {
  const [{data:stations},{data:questions},{data:options}] = await Promise.all([
    supa.from('stations').select('*').order('sort_order'),
    supa.from('questions').select('*').order('sort_order'),
    supa.from('options').select('*').order('sort_order')
  ]);
  const qByStation = {};
  for (const q of questions) (qByStation[q.station_id] ||= []).push(q);
  const oByQ = {};
  for (const o of options) (oByQ[o.question_id] ||= []).push(o);

  root.innerHTML = stations.map(s => `
    <div class="panel" id="station-${s.id}">
      <div style="display:flex;gap:10px;align-items:start;">
        <div style="font-size:32px;">${s.icon||''}</div>
        <div style="flex:1;">
          <input class="admin-input" data-field="name" data-id="${s.id}" value="${esc(s.name)}" style="font-weight:700;margin-bottom:6px;">
          <textarea class="admin-textarea" data-field="description" data-id="${s.id}">${esc(s.description||'')}</textarea>
          <label style="font-size:12px;color:var(--color-text-secondary);"><input type="checkbox" data-field="ready" data-id="${s.id}" ${s.ready?'checked':''}> Ready (visible to players)</label>
        </div>
        <button class="admin-btn" onclick="saveStation('${s.id}')">Save</button>
      </div>
      <div style="margin-top:14px;">
        ${(qByStation[s.id]||[]).map(q => qHtml(q, oByQ[q.id]||[])).join('')}
      </div>
    </div>
  `).join('');

  // bind save
  window.saveStation = async (id) => {
    const panel = $('station-' + id);
    const fields = {};
    panel.querySelectorAll(`[data-field][data-id="${id}"]`).forEach(el => {
      fields[el.dataset.field] = el.type === 'checkbox' ? el.checked : el.value;
    });
    const { error } = await supa.from('stations').update(fields).eq('id', id);
    toast(error ? error.message : `Saved ${id}`, !!error);
  };

  window.saveQuestion = async (qid) => {
    const wrap = document.querySelector(`[data-qrow="${qid}"]`);
    const prompt = wrap.querySelector('[data-qfield="prompt"]').value;
    const sub    = wrap.querySelector('[data-qfield="sub"]').value;
    const media  = wrap.querySelector('[data-qfield="media_url"]').value;
    const { error } = await supa.from('questions').update({ prompt, sub, media_url: media || null }).eq('id', qid);
    if (error) return toast(error.message, true);

    // save options too
    const opts = wrap.querySelectorAll('[data-orow]');
    for (const orow of opts) {
      const oid = orow.dataset.orow;
      const label = orow.querySelector('[data-ofield="label"]').value;
      const isCorrect = orow.querySelector('[data-ofield="is_correct"]').checked;
      await supa.from('options').update({ label, is_correct: isCorrect }).eq('id', oid);
    }
    toast('Saved');
  };

  window.deleteQuestion = async (qid) => {
    if (!confirm('Delete this question?')) return;
    await supa.from('questions').delete().eq('id', qid);
    renderTab('content');
  };
}

function qHtml(q, opts) {
  return `
    <div class="question-row" data-qrow="${q.id}">
      <div class="head">
        <span class="type-pill">${q.type}</span>
        <button class="admin-btn" onclick="saveQuestion('${q.id}')">Save</button>
        <button class="admin-btn danger" onclick="deleteQuestion('${q.id}')">×</button>
      </div>
      <input class="admin-input" data-qfield="prompt" value="${esc(q.prompt)}" placeholder="Prompt" style="margin-bottom:4px;">
      <input class="admin-input" data-qfield="sub" value="${esc(q.sub||'')}" placeholder="Subtitle (optional)" style="margin-bottom:4px;">
      <input class="admin-input" data-qfield="media_url" value="${esc(q.media_url||'')}" placeholder="Media URL or Spotify track ID" style="margin-bottom:4px;">
      ${opts.length ? `<div style="margin-top:8px;font-size:11px;color:var(--color-text-secondary);text-transform:uppercase;letter-spacing:.5px;">Options</div>` : ''}
      ${opts.map(o => `
        <div class="option-row" data-orow="${o.id}">
          <input type="checkbox" class="check" data-ofield="is_correct" ${o.is_correct?'checked':''} title="Correct?">
          <input type="text" data-ofield="label" value="${esc(o.label)}" class="admin-input">
        </div>`).join('')}
    </div>
  `;
}

// ---------- presents ----------
async function renderPresents(root) {
  const { data } = await supa.from('presents').select('*').order('sort_order');
  root.innerHTML = `<div class="panel"><h2>Presents</h2>
    <table><thead><tr><th>Emoji</th><th>Name</th><th>Price</th><th>Visible</th><th></th></tr></thead><tbody>
      ${data.map(p => `<tr data-pid="${p.id}">
        <td><input class="admin-input" data-pfield="emoji" value="${esc(p.emoji||'')}"></td>
        <td><input class="admin-input" data-pfield="name" value="${esc(p.name)}"></td>
        <td><input class="admin-input" data-pfield="price" type="number" value="${p.price}"></td>
        <td><input type="checkbox" data-pfield="visible" ${p.visible?'checked':''}></td>
        <td><button class="admin-btn" onclick="savePresent('${p.id}')">Save</button></td>
      </tr>`).join('')}
    </tbody></table></div>`;
  window.savePresent = async (id) => {
    const row = document.querySelector(`[data-pid="${id}"]`);
    const upd = {};
    row.querySelectorAll('[data-pfield]').forEach(el => {
      let v = el.type === 'checkbox' ? el.checked : el.value;
      if (el.dataset.pfield === 'price') v = parseInt(v) || 0;
      upd[el.dataset.pfield] = v;
    });
    const { error } = await supa.from('presents').update(upd).eq('id', id);
    toast(error ? error.message : `Saved ${id}`, !!error);
  };
}

// ---------- players ----------
async function renderPlayers(root) {
  const { data: players } = await supa.from('players').select('*').order('created_at');
  const { data: attempts } = await supa.from('attempts').select('player_id, station_id');
  const { data: purchases } = await supa.from('purchases').select('*');
  const { data: coins } = await supa.from('player_coins').select('*');

  const coinsBy = Object.fromEntries(coins.map(c => [c.player_id, c.coins]));
  const attBy = {};
  for (const a of attempts) (attBy[a.player_id] ||= []).push(a.station_id);
  const purBy = {};
  for (const p of purchases) (purBy[p.player_id] ||= []).push(p);

  root.innerHTML = `<div class="panel"><h2>Players</h2>
    <table><thead><tr><th></th><th>Name</th><th>XP</th><th>Stations</th><th>Purchases</th><th></th></tr></thead><tbody>
      ${players.map(p => {
        const purs = purBy[p.id] || [];
        return `<tr>
          <td>${p.emoji||'🎉'}</td>
          <td><strong>${esc(p.display_name)}</strong><br><span style="font-size:11px;color:#999;">${p.id}</span></td>
          <td>${coinsBy[p.id] ?? 0}</td>
          <td>${(attBy[p.id]||[]).length}</td>
          <td>${purs.map(x => `<span style="display:inline-block;margin:2px;padding:2px 8px;background:${x.redeemed_at?'#d9f5e3':'#fff3d6'};border-radius:999px;font-size:11px;">${x.present_id}${x.redeemed_at?' ✓':''} ${x.redeemed_at?'':`<a href="javascript:void(0)" onclick="redeem('${x.id}')">redeem</a>`}</span>`).join('') || '—'}</td>
          <td>
            <button class="admin-btn secondary" onclick="resetPlayer('${p.id}')">Reset</button>
            <button class="admin-btn danger" onclick="deletePlayer('${p.id}')">Delete</button>
          </td>
        </tr>`;
      }).join('')}
    </tbody></table></div>`;
  window.redeem = async (purchaseId) => {
    await supa.from('purchases').update({ redeemed_at: new Date().toISOString() }).eq('id', purchaseId);
    renderTab('players');
  };
  window.resetPlayer = async (id) => {
    if (!confirm('Reset this player\'s attempts and purchases?')) return;
    await supa.from('attempts').delete().eq('player_id', id);
    await supa.from('purchases').delete().eq('player_id', id);
    toast('Player reset'); renderTab('players');
  };
  window.deletePlayer = async (id) => {
    if (!confirm('Delete this player entirely?')) return;
    await supa.from('players').delete().eq('id', id);
    renderTab('players');
  };
}

// ---------- leaderboard (read-only view) ----------
async function renderLeaderboard(root) {
  const { data } = await supa.from('leaderboard').select('*');
  root.innerHTML = `<div class="panel"><h2>Live leaderboard</h2>
    <table><thead><tr><th>#</th><th></th><th>Name</th><th>XP</th><th>Stations done</th></tr></thead><tbody>
      ${data.map((p,i) => `<tr>
        <td><strong>${i+1}</strong></td>
        <td style="font-size:22px;">${p.emoji||'🎉'}</td>
        <td>${esc(p.display_name)}</td>
        <td><strong>${p.coins}</strong></td>
        <td>${p.stations_done}</td>
      </tr>`).join('')}
    </tbody></table></div>`;
}

// ---------- media uploader ----------
function renderMedia(root) {
  root.innerHTML = `<div class="panel"><h2>Upload media</h2>
    <p style="color:var(--color-text-secondary);font-size:13px;">Files are uploaded to the public <code>media</code> bucket. Copy the URL and paste it into a question's media_url.</p>
    <input type="file" id="media-file" accept="image/*" style="margin:12px 0;">
    <input class="admin-input" id="media-path" placeholder="Path (e.g. cats/new-haily.jpg)" style="margin-bottom:8px;">
    <button class="admin-btn" id="media-upload">Upload</button>
    <p id="media-result" style="margin-top:12px;font-size:13px;"></p>
  </div>`;
  $('media-upload').onclick = async () => {
    const file = $('media-file').files?.[0];
    const path = $('media-path').value.trim();
    if (!file || !path) return toast('Pick a file and set a path', true);
    const { error } = await supa.storage.from('media').upload(path, file, { upsert: true, contentType: file.type });
    if (error) return toast(error.message, true);
    const { data } = supa.storage.from('media').getPublicUrl(path);
    $('media-result').innerHTML = `Uploaded: <a href="${data.publicUrl}" target="_blank">${data.publicUrl}</a> <button class="admin-btn secondary" onclick="navigator.clipboard.writeText('${data.publicUrl}')">Copy</button>`;
  };
}

// ---------- danger ----------
function renderDanger(root) {
  root.innerHTML = `<div class="panel"><h2>Danger zone</h2>
    <p style="color:var(--color-text-secondary);font-size:13px;">Wipes every player's attempts and purchases. Content (stations, questions, presents) is kept.</p>
    <button class="admin-btn danger" onclick="wipeAll()">Reset all player progress</button>
    <p style="color:var(--color-text-secondary);font-size:13px;margin-top:18px;">Delete all players too:</p>
    <button class="admin-btn danger" onclick="wipePlayers()">Delete all players</button>
  </div>`;
  window.wipeAll = async () => {
    if (!confirm('Wipe all attempts and purchases? Cannot be undone.')) return;
    await supa.from('attempts').delete().neq('id', '00000000-0000-0000-0000-000000000000');
    await supa.from('purchases').delete().neq('id', '00000000-0000-0000-0000-000000000000');
    toast('Wiped');
  };
  window.wipePlayers = async () => {
    if (!confirm('Delete ALL players (and cascade their data)?')) return;
    await supa.from('players').delete().neq('id', '00000000-0000-0000-0000-000000000000');
    toast('All players deleted');
  };
}
