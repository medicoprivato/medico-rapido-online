// Agenda dei videoconsulti: orari in ora italiana, ogni 20 minuti, tutti i giorni.
// Usa Supabase Storage (bucket privato): un file per appuntamento, creato senza sovrascrivere,
// così due pazienti non possono prendere lo stesso orario. Nessuna nuova tabella.
const BUCKET = "agenda-videoconsulti";
const PASSO = 20;            // minuti tra un appuntamento e l'altro (15 di visita + 5 di margine)
const PREAVVISO_ORE = 2;     // tempo minimo per mandare il collegamento Teams
const GIORNI = 14;           // si prenota al massimo due settimane avanti
const TZ = "Europe/Rome";

function offsetMinuti(dataUtc) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: TZ, hourCycle: "h23",
    year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })
    .formatToParts(dataUtc).map(x => [x.type, x.value]));
  const comeUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute);
  return Math.round((comeUtc - Math.floor(dataUtc.getTime() / 60000) * 60000) / 60000);
}
export function romaInUtc(slot) {                // "2026-12-25T10:20" -> Date
  const [d, t] = slot.split("T"); const [y, m, g] = d.split("-").map(Number); const [h, mi] = t.split(":").map(Number);
  const guess = new Date(Date.UTC(y, m - 1, g, h, mi));
  return new Date(guess.getTime() - offsetMinuti(guess) * 60000);
}
export function oggiRoma(ora = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(ora);
}
export function slotValido(slot) {
  return typeof slot === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(slot) &&
    Number(slot.slice(14, 16)) % PASSO === 0 && Number(slot.slice(11, 13)) < 24;
}
export function etichetta(slot) {
  return new Intl.DateTimeFormat("it-IT", { timeZone: TZ, weekday: "long", day: "numeric", month: "long",
    hour: "2-digit", minute: "2-digit" }).format(romaInUtc(slot)) + " (ora italiana)";
}
function dentroFinestra(slot, ora = new Date()) {
  const t = romaInUtc(slot).getTime();
  return t >= ora.getTime() + PREAVVISO_ORE * 3600000 && t <= ora.getTime() + GIORNI * 86400000;
}

async function bucket(supabase) {
  const { data } = await supabase.storage.getBucket(BUCKET);
  if (!data) {
    const { error } = await supabase.storage.createBucket(BUCKET, { public: false });
    if (error && !/already exists/i.test(error.message)) throw error;
  }
  return supabase.storage.from(BUCKET);
}

async function occupati(store, giorno) {
  const { data } = await store.list("prenotati/" + giorno, { limit: 200 });
  return new Set((data || []).filter(f => f.id).map(f => giorno + "T" + f.name.replace(".json", "").replace("-", ":")));
}
async function bloccato(store, giorno) {
  const { data } = await store.list("bloccati", { limit: 1000 });
  return (data || []).some(f => f.name === giorno + ".json");
}

export async function orariLiberi(supabase, giorno, ora = new Date()) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(giorno)) return [];
  const store = await bucket(supabase);
  if (await bloccato(store, giorno)) return [];
  const presi = await occupati(store, giorno);
  const liberi = [];
  for (let m = 0; m < 24 * 60; m += PASSO) {
    const slot = giorno + "T" + String(Math.floor(m / 60)).padStart(2, "0") + ":" + String(m % 60).padStart(2, "0");
    if (!presi.has(slot) && dentroFinestra(slot, ora)) liberi.push(slot);
  }
  return liberi;
}

// Prenota un orario. Ritorna { ok } oppure { errore }.
export async function prenota(supabase, slot, dati) {
  if (!slotValido(slot) || !dentroFinestra(slot)) return { errore: "Orario non disponibile. Scegline un altro." };
  const store = await bucket(supabase);
  const giorno = slot.slice(0, 10);
  if (await bloccato(store, giorno)) return { errore: "Orario non disponibile. Scegline un altro." };
  const path = "prenotati/" + giorno + "/" + slot.slice(11).replace(":", "-") + ".json";
  const { error } = await store.upload(path, JSON.stringify({ slot, ...dati, creato: new Date().toISOString() }),
    { contentType: "application/json", upsert: false });
  if (error) return { errore: "Questo orario è appena stato preso. Scegline un altro." };
  return { ok: true, path };
}
export async function annullaPrenotazione(supabase, path) {
  const store = await bucket(supabase); await store.remove([path]);
}

// Per il medico: appuntamenti dei prossimi giorni e giorni bloccati.
export async function agendaMedico(supabase) {
  const store = await bucket(supabase);
  const out = [];
  const oggi = new Date();
  for (let i = 0; i <= GIORNI; i++) {
    const giorno = oggiRoma(new Date(oggi.getTime() + i * 86400000));
    const { data } = await store.list("prenotati/" + giorno, { limit: 200 });
    for (const f of (data || []).filter(x => x.id)) {
      const { data: blob } = await store.download("prenotati/" + giorno + "/" + f.name);
      let info = {}; try { info = JSON.parse(await blob.text()); } catch {}
      out.push({ slot: info.slot, quando: info.slot ? etichetta(info.slot) : giorno, nome: info.nome || "", email: info.email || "" });
    }
  }
  out.sort((a, b) => String(a.slot).localeCompare(String(b.slot)));
  const { data: bl } = await store.list("bloccati", { limit: 1000 });
  const bloccati = (bl || []).filter(f => f.id).map(f => f.name.replace(".json", "")).filter(g => g >= oggiRoma()).sort();
  return { appuntamenti: out, bloccati };
}
export async function bloccaGiorno(supabase, giorno, blocca) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(giorno)) return false;
  const store = await bucket(supabase);
  if (blocca) await store.upload("bloccati/" + giorno + ".json", "{}", { contentType: "application/json", upsert: true });
  else await store.remove(["bloccati/" + giorno + ".json"]);
  return true;
}
