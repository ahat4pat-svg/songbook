/* ============================================================
   Songbook — application (stockage, vues, éditeur, présentation)
   ============================================================ */
(function () {
  'use strict';
  const $ = s => document.querySelector(s);
  const $$ = s => Array.from(document.querySelectorAll(s));
  const KEY = 'songbook.v1';

  // ---------- stockage ----------
  let DB = load();
  function load() {
    let db = null;
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) db = JSON.parse(raw);
    } catch (e) {}
    if (!db) {
      const seeded = (window.SEED_SONGS || []).map(s => normalize(s));
      return { songs: seeded, sets: (window.SEED_SETS || []).slice(), settings: { theme: 'dark', fontScale: 1 }, seedVersion: window.SEED_VERSION || 1 };
    }
    // RÉCONCILIATION : ajoute chansons ET shows du seed absents (ex. récupérés) — n'efface JAMAIS rien
    if ((db.seedVersion || 0) < (window.SEED_VERSION || 0)) {
      const have = new Set(db.songs.map(s => s.id));
      (window.SEED_SONGS || []).forEach(s => { if (!have.has(s.id)) db.songs.push(normalize(s)); });
      if (!db.sets) db.sets = [];
      // remplace les shows issus du seed (garde ceux créés par l'utilisateur)
      db.sets = db.sets.filter(s => !s.seed).concat((window.SEED_SETS || []).slice());
      db.seedVersion = window.SEED_VERSION;
      try { localStorage.setItem(KEY, JSON.stringify(db)); } catch(e){}
    }
    return db;
  }
  function save() { localStorage.setItem(KEY, JSON.stringify(DB)); }
  function uid() { return 's' + Math.abs(hash(JSON.stringify(DB) + performance.now() + Object.keys(DB.songs).length)).toString(36); }
  function hash(str){ let h=0; for(let i=0;i<str.length;i++){h=(h<<5)-h+str.charCodeAt(i);h|=0;} return h; }
  function normalize(s) {
    const parsed = ChordPro.parse(s.body != null ? s.body : (s.chordpro || ''));
    return {
      id: s.id || uid(),
      title: s.title || parsed.meta.title || 'Sans titre',
      artist: s.artist || parsed.meta.artist || '',
      key: s.key || parsed.meta.key || '',
      capo: s.capo || parsed.meta.capo || '',
      tempo: s.tempo || parsed.meta.tempo || '',
      book: s.book || '',
      body: s.body != null ? s.body : (s.chordpro || ''),
      modified: s.modified || Date.now()
    };
  }
  function songById(id){ return DB.songs.find(s => s.id === id); }

  // ---------- toast ----------
  let toastT;
  function toast(msg) {
    const t = $('#toast'); t.textContent = msg; t.classList.add('show');
    clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 2000);
  }

  // ---------- navigation onglets ----------
  $$('.tab').forEach(tab => tab.addEventListener('click', () => {
    $$('.tab').forEach(t => t.classList.remove('active'));
    tab.classList.add('active');
    $$('.view').forEach(v => v.classList.remove('active'));
    $('#view-' + tab.dataset.view).classList.add('active');
    if (tab.dataset.view === 'shows') renderShows();
  }));

  // ---------- thème ----------
  function applyTheme() {
    document.body.classList.toggle('light', DB.settings.theme === 'light');
    $('meta[name=theme-color]').setAttribute('content', DB.settings.theme === 'light' ? '#fbfaf7' : '#0e0f13');
  }
  $('#btn-theme').addEventListener('click', () => {
    DB.settings.theme = DB.settings.theme === 'light' ? 'dark' : 'light';
    save(); applyTheme();
  });

  // ============================================================
  //  LIBRAIRIE
  // ============================================================
  const q = $('#q');
  let currentBook = '*'; // '*' = tout ; '' = Général ; sinon nom du book
  q.addEventListener('input', renderLibrary);
  function booksList() {
    const set = new Set();
    DB.songs.forEach(s => set.add(s.book || ''));
    // Général en premier, puis les autres triés
    const others = [...set].filter(b => b !== '').sort((a,b)=>a.localeCompare(b,'fr'));
    return ['', ...others];
  }
  function bookBarHtml() {
    const books = booksList();
    if (books.length <= 1) return ''; // un seul book -> pas de barre
    const chip = (val, label) => {
      const n = val === '*' ? DB.songs.length : DB.songs.filter(s => (s.book||'') === val).length;
      const active = currentBook === val ? ' active' : '';
      return `<button class="book-chip${active}" data-book="${escapeHtml(val)}">${escapeHtml(label)}<span class="bn">${n}</span></button>`;
    };
    let h = `<div class="book-bar">` + chip('*', 'Tout');
    books.forEach(b => h += chip(b, b === '' ? 'Général' : b));
    return h + `</div>`;
  }
  function renderLibrary() {
    const term = q.value.trim().toLowerCase();
    let songs = DB.songs.slice().sort((a, b) => a.title.localeCompare(b.title, 'fr'));
    if (currentBook !== '*') songs = songs.filter(s => (s.book||'') === currentBook);
    if (term) songs = songs.filter(s =>
      (s.title + ' ' + s.artist).toLowerCase().includes(term));
    const host = $('#lib-list');
    if (!songs.length) {
      host.innerHTML = `<div class="empty"><div class="big">♪</div>
        ${term ? 'Aucune chanson trouvée.' : `Ton book est vide.<br>Ajoute ta première chanson.<br><br>
        <button class="btn primary" id="empty-new">+ Nouvelle chanson</button>
        <button class="btn" id="empty-guide" style="margin-left:8px">❔ Comment faire</button>`}</div>`;
      host.innerHTML = bookBarHtml() + host.innerHTML;
      const en = document.getElementById('empty-new'); if (en) en.addEventListener('click', openNew);
      const eg = document.getElementById('empty-guide'); if (eg) eg.addEventListener('click', openGuide);
      wireBookChips();
      return;
    }
    // groupe par 1re lettre
    const groups = {};
    songs.forEach(s => { const L = (s.title[0] || '#').toUpperCase(); (groups[L] = groups[L] || []).push(s); });
    let html = bookBarHtml();
    Object.keys(groups).sort((a,b)=>a.localeCompare(b,'fr')).forEach(L => {
      html += `<div class="sec-label">${L}<span class="n">${groups[L].length}</span></div>`;
      html += `<div class="songlist">` + groups[L].map(s => songItem(s)).join('') + `</div>`;
    });
    host.innerHTML = html;
    wireBookChips();
    $$('#lib-list .song-item').forEach(el =>
      el.addEventListener('click', () => openPresentation(el.dataset.id)));
  }
  function wireBookChips() {
    $$('#lib-list .book-chip').forEach(el => el.addEventListener('click', () => {
      currentBook = el.dataset.book; renderLibrary();
    }));
  }
  function songItem(s) {
    const tag = (currentBook === '*' && s.book) ? `<div class="btag">${escapeHtml(s.book)}</div>` : '';
    return `<div class="song-item" data-id="${s.id}">
      <div>
        <div class="t">${escapeHtml(s.title)}</div>
        ${s.artist ? `<div class="m">${escapeHtml(s.artist)}</div>` : ''}
      </div>
      ${tag}
      ${s.key ? `<div class="key">${escapeHtml(s.key)}</div>` : ''}
    </div>`;
  }
  function escapeHtml(s){ return (s||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;'); }

  // ============================================================
  //  PRÉSENTATION
  // ============================================================
  const pres = $('#pres');
  let presState = { id: null, transpose: 0, scrolling: false, scrollRAF: null };
  function openPresentation(id) {
    const s = songById(id); if (!s) return;
    presState.id = id; presState.transpose = 0;
    $('#pres-title').textContent = s.title;
    $('#tr-val').textContent = '0';
    document.documentElement.style.setProperty('--pres-scale', DB.settings.fontScale);
    drawChart();
    pres.classList.add('open');
    $('#pres-scroll').scrollTop = 0;
  }
  function drawChart() {
    const s = songById(presState.id); if (!s) return;
    const parsed = ChordPro.parse(s.body || '');
    if (s.title)  parsed.meta.title  = s.title;
    if (s.artist) parsed.meta.artist = s.artist;
    if (s.key)    parsed.meta.key    = s.key;
    if (s.capo)   parsed.meta.capo   = s.capo;
    if (s.tempo)  parsed.meta.tempo  = s.tempo;
    $('#chart').innerHTML = ChordPro.render(parsed, { transpose: presState.transpose });
  }
  $('#pres-close').addEventListener('click', () => { stopScroll(); pres.classList.remove('open'); });
  $('#tr-up').addEventListener('click', () => { presState.transpose++; upd(); });
  $('#tr-down').addEventListener('click', () => { presState.transpose--; upd(); });
  function upd() { $('#tr-val').textContent = (presState.transpose > 0 ? '+' : '') + presState.transpose; drawChart(); }
  $('#fs-up').addEventListener('click', () => setFont(DB.settings.fontScale + 0.1));
  $('#fs-down').addEventListener('click', () => setFont(DB.settings.fontScale - 0.1));
  function setFont(v) {
    DB.settings.fontScale = Math.min(2.2, Math.max(0.7, +v.toFixed(2)));
    document.documentElement.style.setProperty('--pres-scale', DB.settings.fontScale);
    save();
  }
  // autoscroll
  $('#scroll-toggle').addEventListener('click', () => presState.scrolling ? stopScroll() : startScroll());
  function startScroll() {
    presState.scrolling = true; $('#scroll-toggle').textContent = '❚❚ Stop';
    const el = $('#pres-scroll'); let acc = 0;
    const step = () => {
      if (!presState.scrolling) return;
      acc += 0.4; if (acc >= 1) { el.scrollTop += 1; acc = 0; }
      presState.scrollRAF = requestAnimationFrame(step);
    };
    presState.scrollRAF = requestAnimationFrame(step);
  }
  function stopScroll() {
    presState.scrolling = false; if (presState.scrollRAF) cancelAnimationFrame(presState.scrollRAF);
    $('#scroll-toggle').textContent = '▶ Défil.';
  }
  $('#pres-edit').addEventListener('click', () => { stopScroll(); openEditor(presState.id); });
  $('#pres-print').addEventListener('click', () => printSongs([presState.id], presState.transpose));

  // ============================================================
  //  IMPRESSION (fond blanc, encre minimale)
  // ============================================================
  function chartHtml(song, transpose) {
    const parsed = ChordPro.parse(song.body || '');
    if (song.title)  parsed.meta.title  = song.title;
    if (song.artist) parsed.meta.artist = song.artist;
    if (song.key)    parsed.meta.key    = song.key;
    if (song.capo)   parsed.meta.capo   = song.capo;
    if (song.tempo)  parsed.meta.tempo  = song.tempo;
    return ChordPro.render(parsed, { transpose: transpose || 0 });
  }
  function printSongs(ids, transpose) {
    const list = ids.map(id => songById(id)).filter(Boolean);
    if (!list.length) return;
    $('#print-area').innerHTML = list.map(s =>
      `<div class="print-song"><div class="chart">${chartHtml(s, transpose)}</div></div>`).join('');
    setTimeout(() => window.print(), 60);
  }
  function printAllBook() {
    const list = DB.songs.slice().sort((a,b)=>a.title.localeCompare(b.title,'fr'));
    openModal(`<h3>Imprimer tout le book</h3>
      <div class="sub">${list.length} chansons, une par page (fond blanc). Ça peut être long à charger — c'est normal.</div>
      <div class="actions"><button class="btn ghost" data-close>Annuler</button>
      <button class="btn primary" id="m-print">Imprimer les ${list.length}</button></div>`);
    $('#m-print').addEventListener('click', () => { closeModal(); printSongs(list.map(s=>s.id), 0); });
  }

  // ============================================================
  //  ÉDITEUR (split-view live)
  // ============================================================
  const editor = $('#editor');
  let edState = { id: null };
  function openEditor(id) {
    const s = id ? songById(id) : null;
    edState.id = id || null;
    $('#ed-title').value = s ? s.title : '';
    $('#ed-text').value = s ? ChordPro.toChordPro(s) : '';
    livePreview();
    editor.classList.add('open');
    $('#ed-text').focus();
  }
  function openNew() { openEditor(null); }
  $('#ed-text').addEventListener('input', livePreview);
  $('#ed-title').addEventListener('input', livePreview);
  function livePreview() {
    let src = $('#ed-text').value;
    const t = $('#ed-title').value.trim();
    // le titre du champ prime
    if (t && !/^\s*\{\s*title/im.test(src)) src = `{title: ${t}}\n` + src;
    const parsed = ChordPro.parse(src);
    if (t) parsed.meta.title = t;
    $('#ed-preview').innerHTML = ChordPro.render(parsed, {});
  }
  $('#ed-close').addEventListener('click', () => editor.classList.remove('open'));
  $('#ed-present').addEventListener('click', () => { const id = doSave(); if (id) { editor.classList.remove('open'); openPresentation(id); } });
  $('#ed-save').addEventListener('click', () => { if (doSave()) { editor.classList.remove('open'); renderLibrary(); toast('Enregistré ✓'); } });
  function doSave() {
    let body = $('#ed-text').value;
    const parsed = ChordPro.parse(body);
    const title = $('#ed-title').value.trim() || parsed.meta.title || 'Sans titre';
    // retire un éventuel bloc directive du body pour garder body = corps (on stocke title/meta à part)
    const song = normalize({
      id: edState.id, title,
      artist: parsed.meta.artist, key: parsed.meta.key,
      capo: parsed.meta.capo, tempo: parsed.meta.tempo,
      body: stripLeadingMeta(body), modified: Date.now()
    });
    if (edState.id) {
      const i = DB.songs.findIndex(s => s.id === edState.id);
      if (i >= 0) DB.songs[i] = song; else DB.songs.push(song);
    } else { DB.songs.push(song); edState.id = song.id; }
    save();
    return song.id;
  }
  function stripLeadingMeta(body) {
    // enlève les directives meta connues en tête pour éviter le doublon d'en-tête
    const lines = body.replace(/\r\n?/g,'\n').split('\n');
    const metaRe = /^\s*\{\s*(title|t|artist|a|key|capo|tempo|subtitle|st)\s*:/i;
    let i = 0;
    while (i < lines.length && (metaRe.test(lines[i]) || lines[i].trim() === '')) i++;
    return lines.slice(i).join('\n').replace(/^\n+/, '');
  }

  // ============================================================
  //  SHOWS (setlists par date)
  // ============================================================
  // --- LISTE des shows : UNE page, compacte (pas les tounes) ---
  function renderShows() {
    const host = $('#show-list');
    if (!DB.sets.length) {
      host.innerHTML = `<div class="empty"><div class="big">🎤</div>Aucun show.<br>Crée ta setlist pour une date.</div>`;
      return;
    }
    host.innerHTML = `<div class="show-rows">` + DB.sets.slice()
      .sort((a,b)=>(b.date||'').localeCompare(a.date||'') || a.name.localeCompare(b.name,'fr'))
      .map(set => {
        const n = (set.songIds||[]).filter(id => songById(id)).length;
        return `<div class="show-row" data-id="${set.id}">
          <div class="sr-main"><div class="nm">${escapeHtml(set.name)}</div>
            <div class="sr-sub">${n} chanson${n>1?'s':''}${set.date?' · '+escapeHtml(set.date):''}</div></div>
          <span class="sr-go">›</span></div>`;
      }).join('') + `</div>`;
    $$('#show-list .show-row').forEach(el => el.addEventListener('click', () => openShowView(el.dataset.id)));
  }

  // --- PAGE d'un show : ses tounes (liens vers le répertoire général) ---
  const showview = $('#showview');
  let svState = null;
  function openShowView(setId) {
    const set = DB.sets.find(s => s.id === setId); if (!set) return;
    svState = setId;
    $('#sv-title').textContent = set.name;
    const songs = (set.songIds||[]).map(id => songById(id)).filter(Boolean);
    $('#sv-sub').textContent = `${songs.length} chanson${songs.length>1?'s':''}${set.date?' · '+set.date:''}`;
    $('#sv-list').innerHTML = songs.length
      ? `<div class="songlist">` + songs.map((s,i)=>`
          <div class="song-item" data-sid="${s.id}">
            <span class="sr-idx">${i+1}</span>
            <div><div class="t">${escapeHtml(s.title)}</div>${s.artist?`<div class="m">${escapeHtml(s.artist)}</div>`:''}</div>
            ${s.key?`<div class="key">${escapeHtml(s.key)}</div>`:''}</div>`).join('') + `</div>`
      : `<div class="empty"><div class="big">🎵</div>Show vide.<br>Ajoute des chansons (elles viennent de ton répertoire).</div>`;
    $$('#sv-list .song-item').forEach(el => el.addEventListener('click', () => openPresentation(el.dataset.sid)));
    showview.classList.add('open');
    $('#sv-list').parentElement.scrollTop = 0;
  }
  $('#sv-close').addEventListener('click', () => { showview.classList.remove('open'); renderShows(); });
  $('#sv-add').addEventListener('click', () => addSongToShowModal(svState));
  $('#sv-del').addEventListener('click', () => {
    openModal(`<h3>Supprimer ce show ?</h3><div class="sub">Tes chansons restent dans le répertoire — seul le show est retiré.</div>
      <div class="actions"><button class="btn ghost" data-close>Annuler</button>
      <button class="btn primary" id="m-del">Supprimer</button></div>`);
    $('#m-del').addEventListener('click', () => {
      DB.sets = DB.sets.filter(s => s.id !== svState); save(); closeModal();
      showview.classList.remove('open'); renderShows();
    });
  });
  $('#btn-new-show').addEventListener('click', () => {
    openModal(`<h3>Nouveau show</h3><div class="sub">Une setlist pour une date.</div>
      <div class="body">
        <input id="m-name" placeholder="Nom (ex. Bar Le Local)"/>
        <input id="m-date" type="date"/>
      </div>
      <div class="actions"><button class="btn ghost" data-close>Annuler</button>
      <button class="btn primary" id="m-ok">Créer</button></div>`);
    $('#m-ok').addEventListener('click', () => {
      const name = $('#m-name').value.trim() || 'Show'; const date = $('#m-date').value;
      DB.sets.push({ id: 'set'+Date.now().toString(36), name, date, songIds: [] });
      save(); closeModal(); renderShows();
    });
  });
  function addSongToShowModal(setId) {
    const list = DB.songs.slice().sort((a,b)=>a.title.localeCompare(b.title,'fr'));
    openModal(`<h3>Ajouter au show</h3>
      <div class="body"><input class="search" id="m-q" placeholder="Chercher…"/>
      <div id="m-songs" style="max-height:44vh;overflow:auto;display:flex;flex-direction:column;gap:1px;background:var(--line);border-radius:10px"></div></div>
      <div class="actions"><button class="btn primary" data-close>Fait</button></div>`);
    const draw = (term='') => {
      $('#m-songs').innerHTML = list.filter(s=>(s.title+s.artist).toLowerCase().includes(term.toLowerCase()))
        .map(s=>`<div class="song-item" data-id="${s.id}" style="background:var(--bg3)">
          <div><div class="t">${escapeHtml(s.title)}</div></div>
          <div class="key">${escapeHtml(s.key||'')}</div></div>`).join('');
      $$('#m-songs .song-item').forEach(el=>el.addEventListener('click',()=>{
        const set = DB.sets.find(x=>x.id===setId);
        if(set){ set.songIds.push(el.dataset.id); save(); toast('Ajoutée ✓');
          if(svState===setId && showview.classList.contains('open')) openShowView(setId); }
      }));
    };
    draw(); $('#m-q').addEventListener('input', e => draw(e.target.value));
  }

  // ============================================================
  //  MENU / IMPORT / EXPORT
  // ============================================================
  $('#btn-menu').addEventListener('click', () => {
    openModal(`<h3>Menu</h3>
      <div class="body">
        <button class="btn" id="mi-print">🖨 Imprimer tout le book (${DB.songs.length})</button>
        <button class="btn" id="mi-import">⇩ Importer (coller du ChordPro / OnSong)</button>
        <button class="btn" id="mi-import-json">⇪ Importer une sauvegarde (.json)</button>
        <button class="btn" id="mi-export">⇧ Exporter tout (sauvegarde .json)</button>
        <button class="btn" id="mi-connect">📱 Importer depuis mon OnSong (téléphone)</button>
        <div class="pill">${DB.songs.length} chansons · ${DB.sets.length} shows</div>
      </div>
      <div class="actions"><button class="btn primary" data-close>Fermer</button></div>`);
    $('#mi-print').addEventListener('click', printAllBook);
    $('#mi-import').addEventListener('click', importPasteModal);
    $('#mi-export').addEventListener('click', exportAll);
    $('#mi-import-json').addEventListener('click', importJsonModal);
    $('#mi-connect').addEventListener('click', connectModal);
  });
  function importPasteModal() {
    openModal(`<h3>Importer une chanson</h3>
      <div class="sub">Colle le texte ChordPro / OnSong. Une chanson par bloc (séparés par une ligne <code>---</code> pour plusieurs).</div>
      <div class="body"><textarea id="m-text" placeholder="{title: …}\n{key: G}\n\n[G]Paroles…"></textarea></div>
      <div class="actions"><button class="btn ghost" data-close>Annuler</button>
      <button class="btn primary" id="m-imp">Importer</button></div>`);
    $('#m-imp').addEventListener('click', () => {
      const chunks = $('#m-text').value.split(/^\s*---+\s*$/m).map(c=>c.trim()).filter(Boolean);
      let n = 0;
      chunks.forEach(c => { DB.songs.push(normalize({ body: c })); n++; });
      save(); closeModal(); renderLibrary(); toast(n + ' chanson' + (n>1?'s':'') + ' importée' + (n>1?'s':'') + ' ✓');
    });
  }
  function importJsonModal() {
    const inp = document.createElement('input'); inp.type = 'file'; inp.accept = '.json,application/json';
    inp.addEventListener('change', () => {
      const f = inp.files[0]; if (!f) return;
      const r = new FileReader();
      r.onload = () => {
        try {
          const data = JSON.parse(r.result);
          // GARDE ABSOLUMENT TOUT — meme les doubles, on ajoute tel quel
          (data.songs||[]).map(normalize).forEach(s => DB.songs.push(s));
          if (data.sets) data.sets.forEach(set => { if(!DB.sets.find(x=>x.id===set.id)) DB.sets.push(set); });
          save(); closeModal(); renderLibrary(); toast('Sauvegarde importée ✓');
        } catch(e){ toast('Fichier invalide'); }
      };
      r.readAsText(f);
    });
    inp.click();
  }
  function exportAll() {
    const blob = new Blob([JSON.stringify(DB, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'songbook-sauvegarde.json';
    a.click(); toast('Sauvegarde exportée ✓');
  }
  function connectModal() {
    openModal(`<h3>Importer depuis mon OnSong</h3>
      <div class="sub">Ton téléphone OnSong (édition ordinateur) sert tes chansons sur le réseau. Entre l'adresse affichée dans OnSong (ex. <code>192.168.2.159</code>) — on relie ça ensemble.</div>
      <div class="body">
        <input id="m-host" placeholder="192.168.2.159" value="192.168.2.159"/>
        <div class="pill">La 1re fois, ton téléphone demandera d'autoriser la connexion. On finalise ce pont ensemble.</div>
      </div>
      <div class="actions"><button class="btn primary" data-close>OK</button></div>`);
  }

  // ---------- modal helpers ----------
  const overlay = $('#overlay'), modal = $('#modal');
  function openModal(html){ modal.innerHTML = html; overlay.classList.add('open');
    modal.querySelectorAll('[data-close]').forEach(b=>b.addEventListener('click', closeModal)); }
  function closeModal(){ overlay.classList.remove('open'); }
  overlay.addEventListener('click', e => { if (e.target === overlay) closeModal(); });

  // ============================================================
  //  GUIDE — comment entrer / éditer une chanson (le coeur, comme OnSong)
  // ============================================================
  function openGuide() {
    openModal(`<h3>Comment entrer une chanson</h3>
      <div class="sub">Tape ta chanson en texte. Les accords et les sections s'affichent tout seuls sur l'écran de présentation.</div>
      <div class="body" style="gap:14px">
        <div><b style="color:var(--o2)">1 · L'en-tête</b><br>
          <span style="color:var(--mut);font-size:13px">Ligne 1 = <b>titre</b>. Ligne 2 = <b>artiste</b>. (ou <code style="color:var(--o2)">{key: G}</code> <code style="color:var(--o2)">{capo: 2}</code> pour la clé et le capo)</span></div>
        <div><b style="color:var(--o2)">2 · Les sections</b><br>
          <span style="color:var(--mut);font-size:13px">Une ligne qui finit par « : » → <code style="color:var(--o2)">Couplet :</code> <code style="color:var(--o2)">Refrain :</code> <code style="color:var(--o2)">Pont :</code></span></div>
        <div><b style="color:var(--o2)">3 · Les accords — 2 façons</b><br>
          <span style="color:var(--mut);font-size:13px">A) <b>au-dessus des mots</b> (aligné avec les espaces) :</span>
          <pre style="background:var(--bg);border:1px solid var(--line);border-radius:9px;padding:10px;font-size:12.5px;overflow:auto;margin-top:5px">Refrain :
 G            Em
 Voici mes paroles ici</pre>
          <span style="color:var(--mut);font-size:13px">B) <b>en crochets</b> avant la syllabe :</span>
          <pre style="background:var(--bg);border:1px solid var(--line);border-radius:9px;padding:10px;font-size:12.5px;overflow:auto;margin-top:5px">[G]Voici mes pa[Em]roles ici</pre>
        </div>
        <div style="color:var(--mut);font-size:13px">Les deux marchent. En présentation : <b>transpose ±</b>, <b>taille</b> du texte, <b>défilement auto</b>, et <b>🖨 imprimer</b>.</div>
        <button class="btn primary" id="g-try">Essayer maintenant →</button>
      </div>
      <div class="actions"><button class="btn ghost" data-close>Fermer</button></div>`);
    $('#g-try').addEventListener('click', () => { closeModal(); openNew();
      $('#ed-text').value = `Ma chanson\nMon nom\n{key: G}\n\nCouplet :\n G            Em\n Voici mes paroles ici, avec les accords\n C          D        G\n Pile au-dessus des bons mots\n\nRefrain :\n[C]Et voi[G]là, c'est [D]ton book à [G]toi`;
      $('#ed-text').dispatchEvent(new Event('input')); });
  }
  $('#btn-help').addEventListener('click', openGuide);

  // ---------- nouveaux boutons ----------
  $('#btn-new').addEventListener('click', openNew);
  $('#fab').addEventListener('click', openNew);

  // ---------- clavier ----------
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') { closeModal(); if(pres.classList.contains('open')){stopScroll();pres.classList.remove('open');} editor.classList.remove('open'); }
    if ((e.metaKey||e.ctrlKey) && e.key === 's' && editor.classList.contains('open')) { e.preventDefault(); $('#ed-save').click(); }
  });

  // ---------- boot ----------
  applyTheme();
  renderLibrary();
  window.__DB = DB; // pour import programmatique (N°5)
  window.__addSong = (obj) => { DB.songs.push(normalize(obj)); save(); renderLibrary(); };
})();
