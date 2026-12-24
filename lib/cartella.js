// Cartella del paziente: documenti personali e scheda (allergie, farmaci, malattie, interventi).
// Usa Supabase Storage con un bucket privato: nessuna nuova tabella nel database.
// Ogni paziente vede solo la propria cartella (percorso = id dell'utente autenticato).
const BUCKET = "cartella-pazienti";
const MAX_BYTES = 10 * 1024 * 1024;
const TIPI = { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png" };
const PROFILO = "scheda.json";
const CAMPI = ["allergie", "farmaci", "malattie", "interventi"];

async function assicuraBucket(supabase) {
  const { data } = await supabase.storage.getBucket(BUCKET);
  if (data) return;
  const { error } = await supabase.storage.createBucket(BUCKET, {
    public: false, fileSizeLimit: MAX_BYTES, allowedMimeTypes: Object.keys(TIPI)
  });
  if (error && !/already exists/i.test(error.message)) throw error;
}

async function utente(supabase, req) {
  const token = req.headers["x-paz-token"];
  if (!token) return null;
  try {
    const { data: { user }, error } = await supabase.auth.getUser(token);
    return !error && user ? user : null;
  } catch { return null; }
}

function nomeSicuro(nome) {
  return String(nome || "documento").normalize("NFKD").replace(/[^\w.\- ]+/g, "")
    .replace(/\s+/g, "_").replace(/^\.+/, "").slice(0, 80) || "documento";
}

function testo(v) { return String(v || "").replace(/[\u0000-\u001f]/g, " ").trim().slice(0, 1500); }

export function isCartellaRequest(req) {
  return (req.method === "GET" && req.query?.cartella === "1") ||
    (req.method === "POST" && typeof req.body?.azione === "string" && req.body.azione.startsWith("cartella-"));
}

export async function handleCartella(supabase, req, res) {
  res.setHeader("Cache-Control", "no-store");
  const user = await utente(supabase, req);
  if (!user) return res.status(401).json({ error: "Accedi alla tua area paziente." });
  await assicuraBucket(supabase);
  const base = user.id + "/";
  const store = supabase.storage.from(BUCKET);

  if (req.method === "GET") {
    const { data: files, error } = await store.list(user.id, { limit: 200, sortBy: { column: "created_at", order: "desc" } });
    if (error) return res.status(500).json({ error: "Cartella non disponibile." });
    let scheda = {};
    const doc = [];
    for (const f of files || []) {
      if (!f.id) continue;
      if (f.name === PROFILO) {
        const { data } = await store.download(base + PROFILO);
        if (data) { try { scheda = JSON.parse(await data.text()); } catch {} }
        continue;
      }
      const { data: s } = await store.createSignedUrl(base + f.name, 300);
      doc.push({ nome: f.name.replace(/^\d+-/, ""), id: f.name, data: f.created_at,
        dimensione: f.metadata?.size || 0, url: s?.signedUrl || null });
    }
    return res.status(200).json({ scheda, documenti: doc });
  }

  const { azione } = req.body;
  if (azione === "cartella-scheda") {
    const scheda = { aggiornata: new Date().toISOString() };
    for (const c of CAMPI) scheda[c] = testo(req.body[c]);
    const { error } = await store.upload(base + PROFILO, JSON.stringify(scheda),
      { contentType: "application/json", upsert: true });
    if (error) return res.status(500).json({ error: "Scheda non salvata." });
    return res.status(200).json({ ok: true, scheda });
  }
  if (azione === "cartella-carica") {
    const tipo = String(req.body.tipo || "");
    const dimensione = Number(req.body.dimensione || 0);
    if (!TIPI[tipo]) return res.status(400).json({ error: "Puoi caricare solo PDF, JPG o PNG." });
    if (!(dimensione > 0 && dimensione <= MAX_BYTES)) return res.status(400).json({ error: "Il file supera 10 MB." });
    let nome = nomeSicuro(req.body.nome);
    if (!nome.toLowerCase().endsWith("." + TIPI[tipo])) nome += "." + TIPI[tipo];
    const id = Date.now() + "-" + nome;
    const { data, error } = await store.createSignedUploadUrl(base + id);
    if (error) return res.status(500).json({ error: "Caricamento non disponibile." });
    return res.status(200).json({ url: data.signedUrl, id });
  }
  if (azione === "cartella-elimina") {
    const id = String(req.body.id || "");
    if (!id || id.includes("/") || id === PROFILO) return res.status(400).json({ error: "Documento non valido." });
    const { error } = await store.remove([base + id]);
    if (error) return res.status(500).json({ error: "Documento non eliminato." });
    return res.status(200).json({ ok: true });
  }
  return res.status(400).json({ error: "Azione non valida." });
}
