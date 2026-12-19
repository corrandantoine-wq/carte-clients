// Faux supabase-js en mémoire, pour tester l'interface sans serveur.
// Reproduit le sous-ensemble de l'API utilisé par app.js, avec les règles d'accès
// principales (favoris propres à chacun, collaborateurs autorisés).
// window.__SEED__ (défini avant le chargement) permet de pré-remplir la base.
(() => {
  const db = window.__db = {
    users: [{ id: 'u-admin', email: 'admin@soc.fr', password: 'motdepasse1', confirmed: true, factors: [{ id: 'f-admin', factor_type: 'totp', status: 'verified' }] },
            { id: 'u-bob', email: 'bob@soc.fr', password: 'motdepasse1', confirmed: true },
            { id: 'u-intrus', email: 'intrus@gmail.com', password: 'motdepasse1', confirmed: true }],
    members: [{ email: 'admin@soc.fr', role: 'admin' }, { email: 'bob@soc.fr', role: 'user' }],
    clients: [], favorites: [], client_history: [], invites: [], visites: [], tournees: [], storage: {}, hubspot: { meetings: {}, files: {}, calls: [] },
    crm_fields: [{ property: 'name', label: 'Nom dans le CRM', position: 1 }, { property: 'lifecyclestage', label: 'Étape du cycle de vie', position: 2 }, { property: 'notes_last_contacted', label: 'Dernier contact', position: 3 }],
  };
  for (const [k, v] of Object.entries(window.__SEED__ || {})) db[k] = Array.isArray(db[k]) ? [...db[k], ...v] : v;
  let session = null; const listeners = [];
  // Arrivée par un lien d'invitation : Supabase ouvre une session pour la personne invitée.
  if (/type=invite/.test(location.hash) && window.__SEED__?.inviteEmail) {
    const email = window.__SEED__.inviteEmail;
    db.users.push({ id: 'u-' + email, email, password: null, confirmed: true });
    session = { user: { id: 'u-' + email, email } };
  }
  // Arrivée par un lien « mot de passe oublié » : session de niveau aal1, sans le code à 6 chiffres.
  if (/type=recovery/.test(location.hash) && window.__SEED__?.recoveryEmail) {
    const u = db.users.find(x => x.email === window.__SEED__.recoveryEmail);
    session = { user: { id: u.id, email: u.email }, aal: 'aal1' };
    db.recoveryLanding = true;
  }
  const emit = (ev, s) => listeners.forEach(cb => cb(ev, s));
  const uid = () => session?.user.id;
  const isAdmin = () => session?.aal === 'aal2' && db.members.some(m => m.email === session?.user.email && m.role === 'admin');
  const me = () => db.users.find(u => u.id === uid());
  // Reproduit le déclencheur d'historique de la base (003_historique_corbeille.sql).
  const FIELDS = ['nom', 'code_client', 'adresse', 'code_postal', 'ville', 'telephone', 'email', 'notes', 'hubspot_id', 'assigned_to'];
  // Reproduit la règle d'attribution (004_secteurs.sql).
  const assignOk = (before, after) => isAdmin() || (before == null && after === session?.user.email) || (before === session?.user.email && after == null);
  let histId = 0;
  function log(action, row, changes = {}) {
    db.client_history.push({ id: ++histId, client_id: row.id, client_nom: row.nom, action, changes, user_id: uid(), user_email: session?.user.email, at: new Date(Date.now() + histId).toISOString() });
  }
  function logUpdate(before, after) {
    const changes = {};
    for (const k of FIELDS) if ((before[k] ?? null) !== (after[k] ?? null)) changes[k] = [before[k] ?? null, after[k] ?? null];
    const act = !before.deleted_at && after.deleted_at ? 'suppression' : before.deleted_at && !after.deleted_at ? 'restauration' : Object.keys(changes).length ? 'modification' : null;
    if (act) log(act, after, changes);
  }
  class Q {
    constructor(t) { this.t = t; this.op = 'select'; this.f = []; this.ret = false; }
    select() { if (this.op !== 'select') this.ret = true; return this; }
    insert(rows) { this.op = 'insert'; this.p = [].concat(rows); return this; }
    upsert(rows, o = {}) { this.op = 'upsert'; this.p = [].concat(rows); this.key = o.onConflict || 'email'; return this; }
    update(p) { this.op = 'update'; this.p = p; return this; }
    delete() { this.op = 'delete'; return this; }
    eq(k, v) { this.f.push(r => r[k] === v); return this; }
    neq(k, v) { this.f.push(r => r[k] !== v); return this; }
    not(k, op, v) { this.f.push(r => r[k] != null); return this; }
    is(k, v) { this.f.push(r => (r[k] ?? null) === v); return this; }
    gte(k, v) { this.f.push(r => r[k] >= v); return this; }
    limit(n) { this.lim = n; return this; }
    order(k, o = {}) { this.ord = k; this.desc = o.ascending === false; return this; }
    range(a, b) { this.rg = [a, b]; return this; }
    single() { this.one = true; return this; }
    maybeSingle() { this.one = 'maybe'; return this; }
    rows() {
      let rows = db[this.t];
      if (this.t === 'favorites' || this.t === 'tournees') rows = rows.filter(r => r.user_id === uid());
      if (this.t === 'dernieres_visites') { // vue : dernière visite de chaque client
        const m = new Map(); for (const v of db.visites) if (!m.has(v.client_id) || m.get(v.client_id) < v.at) m.set(v.client_id, v.at);
        rows = [...m].map(([client_id, at]) => ({ client_id, at }));
      }
      return rows.filter(r => this.f.every(fn => fn(r)));
    }
    then(res, rej) {
      let out;
      if (this.op === 'select') {
        out = this.rows().map(r => ({ ...r }));
        if (this.ord) { out.sort((a, b) => String(a[this.ord]).localeCompare(String(b[this.ord]))); if (this.desc) out.reverse(); }
        if (this.lim) out = out.slice(0, this.lim);
        if (this.rg) out = out.slice(this.rg[0], this.rg[1] + 1);
      } else if (this.op === 'insert' || this.op === 'upsert') {
        out = this.p.map(r => {
          const row = { ...r };
          if (this.t === 'clients') Object.assign(row, { id: crypto.randomUUID(), created_by: uid(), hubspot_id: r.hubspot_id ?? null, deleted_at: r.deleted_at ?? null, assigned_to: r.assigned_to ?? null });
          if (this.t === 'favorites') row.user_id = uid();
          if (this.t === 'tournees') Object.assign(row, { id: crypto.randomUUID(), user_id: uid(), user_email: session.user.email, genre: r.genre || 'modele',
            etapes: r.etapes || [], faites: r.faites || [], created_at: new Date().toISOString(), updated_at: new Date().toISOString() });
          if (this.t === 'visites') Object.assign(row, { id: crypto.randomUUID(), at: new Date().toISOString(), user_id: uid(), user_email: session.user.email,
            type: r.type || 'visite', notes: r.notes || '', hubspot_statut: r.hubspot_statut || 'aucun', audio_path: null, hubspot_file_id: null, hubspot_erreur: null });
          if (this.op === 'upsert') { const k = this.key; const ex = row[k] != null && db[this.t].find(x => x[k] === row[k]); if (ex) { const before = { ...ex }; Object.assign(ex, r); if (this.t === 'clients') logUpdate(before, ex); return { ...ex }; } }
          db[this.t].push(row); if (this.t === 'clients') log('création', row); return row;
        });
      } else if (this.op === 'update') {
        out = this.rows();
        if (this.t === 'clients' && 'assigned_to' in this.p && out.some(r => (r.assigned_to ?? null) !== this.p.assigned_to && !assignOk(r.assigned_to ?? null, this.p.assigned_to))) {
          return Promise.resolve({ data: null, error: { message: 'Seul un administrateur peut attribuer ce client à un autre commercial.', code: '42501' } }).then(res, rej);
        }
        if (this.t === 'clients' && this.p.deleted_at && out.some(r => !r.deleted_at && r.created_by !== uid() && !isAdmin())) {
          return Promise.resolve({ data: null, error: { message: 'Seul l\'auteur de la fiche ou un administrateur peut la supprimer.', code: '42501' } }).then(res, rej);
        }
        out.forEach(r => { const before = { ...r }; Object.assign(r, this.p); if (this.t === 'clients') logUpdate(before, r); });
        out = out.map(r => ({ ...r }));
      } else if (this.op === 'delete') {
        out = this.rows();
        if (this.t === 'clients') { if (!isAdmin()) out = []; out.forEach(r => log('suppression définitive', r)); } // suppression définitive : admin seulement
        db[this.t] = db[this.t].filter(r => !out.includes(r));
      }
      const data = this.one ? (out[0] ?? null) : out;
      return Promise.resolve({ data, error: null }).then(res, rej);
    }
  }
  const client = {
    from: t => new Q(t),
    rpc: async (fn, { items }) => { let n = 0; for (const it of items) { const c = db.clients.find(x => x.id === it.id); if (c) { c.lat = it.lat; c.lng = it.lng; n++; } } return { data: n, error: null }; },
    // Stockage de fichiers (enregistrements en attente de transfert vers HubSpot).
    storage: { from: bucket => ({
      upload: async (path, blob, o = {}) => { db.storage[`${bucket}/${path}`] = { size: blob.size, type: o.contentType }; return { data: { path }, error: null }; },
      remove: async paths => { for (const p of paths) delete db.storage[`${bucket}/${p}`]; return { data: [], error: null }; },
    }) },
    channel: () => ({ on() { return this; }, subscribe() { return this; }, unsubscribe() {} }),
    functions: { invoke: async (name, { body }) => {
      if (name === 'inviter') { // reproduit supabase/functions/inviter (avec le délai d'un vrai appel réseau)
        if (!isAdmin()) return { data: { error: 'Réservé aux administrateurs.' } };
        if (!db.members.some(m => m.email === body.email)) return { data: { error: 'Ajoutez d\'abord cette adresse à la liste des collaborateurs.' } };
        db.inviteCalls = (db.inviteCalls || 0) + 1;
        const before = db.users.find(u => u.email === body.email);
        await new Promise(r => setTimeout(r, 400));
        if (before?.confirmed) return { data: { status: 'existe' } };
        db.invites.push(body.email);
        if (before) return { data: { status: 'renvoyée' } };
        if (db.users.some(u => u.email === body.email)) return { data: { status: 'déjà envoyée' } }; // appel simultané
        db.users.push({ id: 'u-' + body.email, email: body.email, password: null, confirmed: false });
        return { data: { status: 'invité' } };
      }
      await new Promise(r => setTimeout(r, 300));
      if (name === 'rdv') { // reproduit supabase/functions/rdv (HubSpot simulé)
        db.hubspot.calls.push(body);
        if (body.action === 'liste') {
          const c = db.clients.find(x => x.id === body.client_id);
          if (!c?.hubspot_id) return { data: { rdv: [] } };
          const now = Date.now(), iso = t => new Date(t).toISOString();
          return { data: { rdv: window.__SEED__?.rdv ?? [
            { id: '7001', titre: 'Présentation gamme', debut: iso(now - 20 * 60e3), fin: iso(now + 40 * 60e3), resultat: 'SCHEDULED' },
            { id: '7002', titre: 'Point livraison', debut: iso(now + 3 * 86400e3), fin: iso(now + 3 * 86400e3 + 36e5), resultat: 'SCHEDULED' }] } };
        }
        const v = db.visites.find(x => x.id === body.visite_id);
        if (!v) return { data: { error: 'Compte rendu introuvable' } };
        if (body.action === 'audio') return { data: v.hubspot_file_id ? { url: 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQAAAAA=' } : { error: 'Pas d’enregistrement.' } };
        if (body.action === 'envoyer') {
          if (window.__SEED__?.hubspotDown) { Object.assign(v, { hubspot_statut: 'erreur', hubspot_erreur: 'HubSpot 503 : service indisponible' }); return { data: { error: 'HubSpot 503 : service indisponible' } }; }
          const mid = v.hubspot_meeting_id || '9001';
          const m = db.hubspot.meetings[mid] ||= { notes: '', attachments: [] };
          if (v.audio_path) {
            if (!db.storage[`enregistrements/${v.audio_path}`]) return { data: { error: 'enregistrement introuvable' } };
            v.hubspot_file_id = 'f' + Object.keys(db.hubspot.files).length; db.hubspot.files[v.hubspot_file_id] = db.storage[`enregistrements/${v.audio_path}`];
            m.attachments.push(v.hubspot_file_id); delete db.storage[`enregistrements/${v.audio_path}`];
          }
          m.notes = `CR ${v.id} : ${v.notes}`; m.outcome = v.resultat === 'absent' ? 'NO_SHOW' : 'COMPLETED';
          Object.assign(v, { hubspot_meeting_id: mid, hubspot_statut: 'envoye', hubspot_erreur: null, audio_path: null });
          return { data: { visite: { ...v } } };
        }
      }
      // Comme la vraie passerelle : « pas configuré » tant que le jeton manque (seed hubspotOn pour le brancher).
      if (body.action === 'search' && !body.q) return window.__SEED__?.hubspotOn ? { data: { results: [] } } : { data: { error: "HubSpot n'est pas encore configuré (secret HUBSPOT_TOKEN manquant)." } };
      if (body.action === 'search') return { data: { results: [
        { id: '1001', name: body.q + ' (HubSpot)', detail: '12 rue de Rivoli, 75004 Paris · dupont.fr' },
        { id: '1002', name: body.q + ' Lyon', detail: '69007 Lyon' }] } };
      if (body.action === 'get') return { data: { id: body.id, url: 'https://app.hubspot.com/contacts/123/company/' + body.id,
        fields: db.crm_fields.map(f => ({ label: f.label, value: { name: 'Boulangerie Dupont SAS', lifecyclestage: 'Client', notes_last_contacted: '4 novembre 2026' }[f.property] || '' })) } };
      if (body.action === 'properties') return { data: { properties: [
        { name: 'name', label: 'Nom de l’entreprise' }, { name: 'lifecyclestage', label: 'Étape du cycle de vie' },
        { name: 'notes_last_contacted', label: 'Dernier contact' }, { name: 'annualrevenue', label: 'Chiffre d’affaires annuel' },
        { name: 'hubspot_owner_id', label: 'Propriétaire' }] } };
    } },
    auth: {
      onAuthStateChange(cb) { listeners.push(cb); setTimeout(() => cb(db.recoveryLanding ? 'PASSWORD_RECOVERY' : 'INITIAL_SESSION', session), 0); return { data: { subscription: { unsubscribe() {} } } }; },
      async getSession() { return { data: { session } }; },
      async signInWithPassword({ email, password }) {
        const u = db.users.find(x => x.email === email && x.password === password);
        if (!u) return { data: {}, error: { message: 'Invalid login credentials' } };
        if (!u.confirmed) return { data: {}, error: { message: 'Email not confirmed' } };
        session = { user: { id: u.id, email: u.email }, aal: 'aal1' }; emit('SIGNED_IN', session); return { data: { session }, error: null };
      },
      async signUp({ email, password }) {
        if (db.users.some(x => x.email === email)) return { data: {}, error: { message: 'User already registered' } };
        db.users.push({ id: 'u-' + email, email, password, confirmed: false }); return { data: { session: null }, error: null };
      },
      async signOut() { session = null; emit('SIGNED_OUT', null); return { error: null }; },
      async resetPasswordForEmail() { return { error: null }; },
      // Double vérification (TOTP) ; le code valide du faux Supabase est 123456.
      mfa: {
        async getAuthenticatorAssuranceLevel() {
          const verified = (me()?.factors || []).some(f => f.status === 'verified');
          return { data: { currentLevel: session?.aal || 'aal1', nextLevel: verified ? 'aal2' : 'aal1' }, error: null };
        },
        async listFactors() { const all = me()?.factors || []; return { data: { all, totp: all.filter(f => f.status === 'verified') }, error: null }; },
        async enroll() {
          const u = me(); u.factors = u.factors || []; const f = { id: 'f-' + Date.now(), factor_type: 'totp', status: 'unverified' }; u.factors.push(f);
          window.__db.enrollments = (window.__db.enrollments || 0) + 1;
          return { data: { id: f.id, type: 'totp', totp: { qr_code: 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10"/></svg>', secret: 'JBSWY3DPEHPK3PXP' } }, error: null };
        },
        async unenroll({ factorId }) { const u = me(); u.factors = (u.factors || []).filter(f => f.id !== factorId); return { data: {}, error: null }; },
        async challengeAndVerify({ factorId, code }) {
          const f = (me()?.factors || []).find(x => x.id === factorId);
          if (!f || code !== '123456') return { data: null, error: { message: 'Invalid TOTP code entered' } };
          f.status = 'verified'; session = { ...session, aal: 'aal2' }; emit('MFA_CHALLENGE_VERIFIED', session);
          return { data: {}, error: null };
        },
      },
      async updateUser({ password }) {
        const u = db.users.find(x => x.id === uid());
        // Comme Supabase : compte avec double vérification → code exigé avant de changer le mot de passe.
        if ((u?.factors || []).some(f => f.status === 'verified') && session?.aal !== 'aal2')
          return { error: { message: 'AAL2 session is required to update email or password when MFA is enabled.' } };
        if (u) u.password = password; return { error: null };
      },
    },
  };
  window.supabase = { createClient: () => client };
})();
