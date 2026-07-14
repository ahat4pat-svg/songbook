/* ============================================================
   Songbook — moteur (parser + transpose + rendu "book")
   Supporte les 2 formats OnSong :
     1) ACCORDS AU-DESSUS DES PAROLES (feuille alignée à l'espace)  <-- format de Pat
     2) accords en crochets  [C]  (ChordPro)
   En-tête OnSong : ligne 1 = titre, ligne 2 = artiste.
   ============================================================ */
(function (global) {
  'use strict';

  const SHARP = ['C','C#','D','D#','E','F','F#','G','G#','A','A#','B'];
  const FLAT  = ['C','Db','D','Eb','E','F','Gb','G','Ab','A','Bb','B'];
  const FLAT_KEYS = new Set(['F','Bb','Eb','Ab','Db','Gb','Cb','Dm','Gm','Cm','Fm','Bbm','Ebm']);

  // accord unique : C, Am, G#m7, Am/F#, Csus4, N.C., % ...
  const CHORD_TOKEN = /^(N\.?C\.?|%|\||-|x\d+)$|^[A-G][#b♯♭]?(m|min|maj|M|dim|aug|sus|add|°|\+)?\d{0,2}(sus\d|add\d|maj\d|dim\d|[#b]\d)*(\/[A-G][#b♯♭]?)?\)?\(?$/;

  // libellé de section : courte ligne finissant par ":" (Intro:, Verse 1:, bridge:, Chorus:, Pré-refrain:)
  const SECTION_LINE = /^\s*[A-Za-zÀ-ÿ0-9][A-Za-zÀ-ÿ0-9 .,'’()#\/&-]{0,34}:\s*$/;

  const META_ALIAS = { t:'title', title:'title', st:'subtitle', subtitle:'subtitle',
    a:'artist', artist:'artist', composer:'composer', key:'key', capo:'capo',
    tempo:'tempo', time:'time', duration:'duration', year:'year' };

  function noteIndex(n){ n=n.replace('♯','#').replace('♭','b');
    let i=SHARP.indexOf(n); if(i>=0) return i; return FLAT.indexOf(n); }

  function transposeChord(chord, semi, useFlat){
    if(!semi || !chord) return chord;
    const scale = useFlat ? FLAT : SHARP;
    return chord.replace(/([A-G])([#b♯♭]?)/g, (m, letter, acc) => {
      const idx = noteIndex(letter + (acc||''));
      if(idx < 0) return m;
      return scale[((idx + semi) % 12 + 12) % 12];
    });
  }

  function isChordToken(t){ return CHORD_TOKEN.test(t); }
  function isChordLine(line){
    const s = line.trim();
    if(!s) return false;
    if(s.indexOf('[') >= 0) return false;
    const toks = s.split(/\s+/);
    let real = 0;
    for(const t of toks){ if(!isChordToken(t)) return false; if(/[A-G]/.test(t)) real++; }
    return real >= 1;               // au moins un vrai accord
  }

  // positions (colonne) de chaque accord dans une ligne d'accords
  function chordPositions(line){
    const out = []; const re = /\S+/g; let m;
    while((m = re.exec(line)) !== null){ out.push({ sym: m[0], col: m.index }); }
    return out;
  }

  // fusion ligne-accords + ligne-paroles -> tokens {chd,lyr}
  function mergeOverLyrics(chordLine, lyricLine){
    const chords = chordPositions(chordLine);
    const lyric = lyricLine != null ? lyricLine : '';
    const toks = [];
    let cursor = 0;
    // texte avant le 1er accord
    const firstCol = chords.length ? chords[0].col : lyric.length;
    if(firstCol > 0){ toks.push({ chd:null, lyr: lyric.slice(0, firstCol) }); cursor = firstCol; }
    for(let i=0;i<chords.length;i++){
      const c = chords[i];
      const next = (i+1<chords.length) ? chords[i+1].col : Math.max(lyric.length, c.col+1);
      let seg = lyric.slice(c.col, next);
      if(seg === '') seg = ' ';
      toks.push({ chd: c.sym, lyr: seg });
      cursor = next;
    }
    if(cursor < lyric.length) toks.push({ chd:null, lyr: lyric.slice(cursor) });
    if(!toks.length) toks.push({ chd:null, lyr: lyric });
    return toks;
  }

  // ligne d'accords seule (instrumental) -> tokens
  function chordsOnlyTokens(line){
    return chordPositions(line).map(c => ({ chd:c.sym, lyr:'' }));
  }

  // tokenize crochets [C]parole
  function bracketTokens(line){
    const toks = []; const re = /\[([^\]]*)\]/g; let last=0, m, pending=null;
    while((m = re.exec(line)) !== null){
      const before = line.slice(last, m.index);
      if(before.length){ toks.push({chd:pending, lyr:before}); pending=null; }
      else if(pending!==null){ toks.push({chd:pending, lyr:''}); }
      pending = m[1]; last = re.lastIndex;
    }
    toks.push({chd:pending, lyr:line.slice(last)});
    if(!toks.length) toks.push({chd:null, lyr:line});
    return toks;
  }

  function parse(text){
    const meta = {};
    const blocks = [];
    const lines = (text||'').replace(/\r\n?/g,'\n').replace(/\t/g,'    ').split('\n');

    // ---- en-tête OnSong : ligne 1 = titre, ligne 2 = artiste ----
    let i = 0;
    while(i < lines.length && lines[i].trim()==='') i++;   // saute vides du début
    if(i < lines.length && !SECTION_LINE.test(lines[i]) && !isChordLine(lines[i]) && lines[i].indexOf('[')<0){
      // pas une directive {..}
      if(!/^\s*\{/.test(lines[i])){ meta.title = lines[i].trim(); i++; }
    }
    // ligne artiste (2e ligne plaine, pas section/accords/clé)
    if(i < lines.length && lines[i].trim()!=='' && !SECTION_LINE.test(lines[i]) && !isChordLine(lines[i])
       && lines[i].indexOf('[')<0 && !/^\s*\{/.test(lines[i]) && !/^\s*(key|clé|cle|capo|tempo|time)\s*:/i.test(lines[i])){
      meta.artist = lines[i].trim(); i++;
    }

    // ---- corps ----
    for(; i < lines.length; i++){
      let line = lines[i];

      // directive {k: v}
      const dir = line.match(/^\s*\{\s*([a-zA-Z_]+)\s*:?\s*([^}]*)\}\s*$/);
      if(dir){
        const name = dir[1].toLowerCase(); const val=(dir[2]||'').trim();
        if(META_ALIAS[name]) meta[META_ALIAS[name]] = val;
        else if(name==='c'||name==='comment') blocks.push({type:'section', label: val});
        else if(/^(soc|start_of_chorus)$/.test(name)) blocks.push({type:'section', label: val||'Refrain'});
        else if(/^(sov|start_of_verse)$/.test(name)) blocks.push({type:'section', label: val||'Couplet'});
        continue;
      }
      // métadonnée "Key: C" en ligne
      const kv = line.match(/^\s*(key|clé|cle|capo|tempo|time|year)\s*:\s*(.+?)\s*$/i);
      if(kv){ const k=kv[1].toLowerCase(); const map={'clé':'key',cle:'key'}; meta[map[k]||k]=kv[2].trim(); continue; }

      // section
      if(SECTION_LINE.test(line)){ blocks.push({type:'section', label: line.replace(/:\s*$/,'').trim()}); continue; }

      // vide
      if(line.trim()===''){ blocks.push({type:'space'}); continue; }

      // crochets
      if(line.indexOf('[') >= 0){ blocks.push({type:'line', tokens: bracketTokens(line)}); continue; }

      // accords au-dessus des paroles
      if(isChordLine(line)){
        const nxt = lines[i+1];
        if(nxt != null && nxt.trim()!=='' && !isChordLine(nxt) && !SECTION_LINE.test(nxt) && nxt.indexOf('[')<0
           && !/^\s*\{/.test(nxt)){
          blocks.push({type:'line', tokens: mergeOverLyrics(line, nxt)}); i++;  // consomme la ligne paroles
        } else {
          blocks.push({type:'line', tokens: chordsOnlyTokens(line), chordsOnly:true});
        }
        continue;
      }

      // paroles simples
      blocks.push({type:'line', tokens: [{chd:null, lyr: line}] });
    }

    if(!meta.title) meta.title = 'Sans titre';
    return { meta, blocks };
  }

  function render(parsed, opts){
    opts = opts || {};
    const semi = opts.transpose || 0;
    const key = parsed.meta.key || '';
    const useFlat = FLAT_KEYS.has(key) || FLAT_KEYS.has(transposeChord(key||'C', semi, false));
    const esc = s => (s==null?'':String(s)).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
    const m = parsed.meta;
    let html = `<div class="c-title">${esc(m.title||'')}</div>`;
    const bits = [];
    if(m.artist) bits.push(esc(m.artist));
    if(m.key) bits.push(`<b>Clé ${esc(transposeChord(m.key,semi,useFlat))}</b>`);
    if(m.capo) bits.push(`Capo ${esc(m.capo)}`);
    if(m.tempo) bits.push(`${esc(m.tempo)} bpm`);
    if(bits.length) html += `<div class="c-meta">${bits.map(b=>`<span>${b}</span>`).join('')}</div>`;

    for(const b of parsed.blocks){
      if(b.type==='section'){ html += `<div class="c-section">${esc(b.label)}</div>`; }
      else if(b.type==='space'){ html += `<div class="c-line" style="line-height:1.1">&nbsp;</div>`; }
      else if(b.type==='line'){
        const hasLyr = b.tokens.some(t=>t.lyr && t.lyr.trim());
        const cls = 'c-line' + ((b.chordsOnly || (!hasLyr && b.tokens.some(t=>t.chd!=null))) ? ' chords-only' : '');
        let inner = '';
        for(const t of b.tokens){
          const chd = t.chd!=null ? esc(transposeChord(t.chd, semi, useFlat)) : '';
          let lyr = esc(t.lyr!=null ? t.lyr : '');
          inner += `<span class="tok"><span class="chd">${chd? chd+' ':' '}</span><span class="lyr">${lyr||''}</span></span>`;
        }
        html += `<div class="${cls}">${inner}</div>`;
      }
    }
    return html;
  }

  function toChordPro(song){
    // rendu source pour l'éditeur : garde le body verbatim, entête en tête s'il manque
    if(song.body && (song.body.trim().startsWith(song.title||'###') || /\{title/i.test(song.body))) return song.body;
    let s = '';
    if(song.title) s += song.title + '\n';
    if(song.artist) s += song.artist + '\n';
    s += '\n' + (song.body||'');
    return s;
  }

  global.ChordPro = { parse, render, transposeChord, toChordPro, isChordLine, isChordToken,
    SHARP, FLAT, FLAT_KEYS };
})(window);
