import { validateAnamnesis, identityDeclarationNotes } from "../lib/validate-anamnesis.js";
import { createClient } from "@supabase/supabase-js";
import nodemailer from "nodemailer";
import { paidProduct, usedCredits } from "../lib/catalog.js";
import { prenota, annullaPrenotazione, etichetta, slotValido } from "../lib/agenda.js";

// A paid Stripe Checkout session is usable for exactly one medical request.
// No recurring subscription is created for a €30 consultation.
const normal = value => String(value || "").trim().toLowerCase();
const escapeHtml = value => String(value || "").replace(/[&<>"']/g, ch =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]);

export default async function handler(req, res) {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") return res.status(405).json({ error: "Metodo non consentito" });

  const { tipo, patientText, patientName, dateOfBirth, phone, clinicalData,
    aiResponse, conversazione, allegati, consenso, codiceFiscale, docType, docNumber } = req.body || {};
  const anamnesisError = validateAnamnesis(req.body);
  if (anamnesisError) return res.status(400).json({error:anamnesisError});
  const email = normal(req.body?.email);
  const paymentSessionId = String(req.body?.paymentSessionId || "");
  if (!patientName || !patientText || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !consenso) {
    return res.status(400).json({ error: "Nome, email, richiesta clinica e consenso sono obbligatori." });
  }
  if (!/^cs_(test_|live_)[a-zA-Z0-9]+$/.test(paymentSessionId)) {
    return res.status(402).json({ error: "Pagamento non trovato. Completa prima il pagamento." });
  }

  try {
    const stripe = (await import("stripe")).default(process.env.STRIPE_SECRET_KEY);
    const session = await stripe.checkout.sessions.retrieve(paymentSessionId);
    const product = paidProduct(session);
    if (!product || normal(session.metadata?.email_paziente) !== email) {
      return res.status(402).json({ error: "Pagamento non confermato oppure email diversa da quella usata per pagare." });
    }

    const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
    // The receipt marker associates one paid Checkout Session with one recorded consultation.
    const used = await usedCredits(supabase, paymentSessionId);
    if (used >= product.credits) return res.status(402).json({ error: "Questo pagamento è già stato utilizzato. Per una nuova richiesta occorre un nuovo acquisto." });

    // Videoconsulto: il paziente può scegliere un orario libero dal calendario.
    let appuntamento = null, prenotazione = null;
    const slotScelto = String(req.body?.appuntamento || "");
    if (product.video && slotScelto) {
      if (!slotValido(slotScelto)) return res.status(400).json({ error: "Orario non valido. Scegline un altro." });
      prenotazione = await prenota(supabase, slotScelto, { nome: String(patientName).slice(0, 120), email, sessione: paymentSessionId });
      if (prenotazione.errore) return res.status(409).json({ error: prenotazione.errore });
      appuntamento = etichetta(slotScelto);
    }

    const cf = codiceFiscale ? String(codiceFiscale).trim().toUpperCase().replace(/\s+/g, "") : null;
    const clinicalNotes = [
      clinicalData,
      identityDeclarationNotes(req.body),
      (!cf && docType && docNumber) ? `Documento identità: ${docType} ${String(docNumber).trim().toUpperCase()}` : "",
      product.video ? (appuntamento ? `Servizio: VIDEOCONSULTO - appuntamento prenotato: ${appuntamento}` : "Servizio: VIDEOCONSULTO - concordare l'appuntamento con il paziente") : "",
      product.credits > 1 ? `Pacchetto: consulto ${used + 1} di ${product.credits}` : "",
      `Pagamento Stripe: ${paymentSessionId}`
    ].filter(Boolean).join(" | ");
    const ip = req.headers["x-forwarded-for"]?.split(",")[0] || "unknown";
    const { error } = await supabase.from("consults").insert({
      tipo, patient_text: patientText, patient_name: patientName,
      date_of_birth: dateOfBirth, email, phone, clinical_data: clinicalNotes,
      ai_response: aiResponse, conversazione, allegati: allegati || [],
      consenso: true, codice_fiscale: cf, stato: "in_attesa", ip_address: ip
    });
    if (error) { if (prenotazione?.path) await annullaPrenotazione(supabase, prenotazione.path).catch(() => {}); throw error; }

    // Email delivery must not undo a successful paid consultation registration.
    try {
      const transporter = nodemailer.createTransport({
        service: "gmail",
        auth: { user: (process.env.GMAIL_USER || "").trim(), pass: (process.env.GMAIL_APP_PASSWORD || "").replace(/\s+/g, "") }
      });
      const deliveries = await Promise.allSettled([
      transporter.sendMail({
        from: `Medico Subito <${(process.env.GMAIL_USER || "").trim()}>`,
        to: (process.env.GMAIL_USER || "").trim(),
        subject: `Nuova richiesta pagata (${product.video ? "videoconsulto" : "consulto scritto"}): ${String(tipo || "consulto")}`,
        html: `<p>È disponibile un nuovo consulto nella dashboard Medico Subito. Accedi all’area riservata per la valutazione.</p>${appuntamento ? `<p>Videoconsulto prenotato: <strong>${escapeHtml(appuntamento)}</strong>. Invia al paziente il collegamento Microsoft Teams.</p>` : ""}`
      }),
        transporter.sendMail({
        from: `Medico Subito <${(process.env.GMAIL_USER || "").trim()}>`,
        to: email,
        subject: "Medico Subito - richiesta ricevuta",
        html: product.video && appuntamento
          ? `<p>Gentile ${escapeHtml(patientName)}, il tuo videoconsulto è prenotato per <strong>${escapeHtml(appuntamento)}</strong>. Prima dell'appuntamento il medico ti invierà via email il collegamento alla videochiamata su Microsoft Teams.</p><p>Per le emergenze chiama il 112.</p>`
          : product.video
          ? `<p>Gentile ${escapeHtml(patientName)}, la tua richiesta di videoconsulto è stata ricevuta. Il medico ti scriverà entro 24 ore per concordare il giorno e l'ora del videoconsulto e ti invierà il collegamento alla videochiamata su Microsoft Teams.</p><p>Per le emergenze chiama il 112.</p>`
          : `<p>Gentile ${escapeHtml(patientName)}, la tua richiesta è stata ricevuta. Un medico la valuterà e risponderà entro 24 ore dalla ricezione della richiesta completa.</p><p>Per le emergenze chiama il 112.</p>`
      })
      ]);
      for (const result of deliveries) if(result.status === 'rejected') console.error('Consult email delivery failed', result.reason?.code);
    } catch (mailError) { console.error("Email delivery:", mailError.message); }
    return res.status(200).json({ ok: true, remaining: product.credits - used - 1 });
  } catch (error) {
    console.error("Consult payment verification or submission:", error.message);
    return res.status(503).json({ error: "Impossibile completare la richiesta ora. Il pagamento resta valido: riprova senza pagare nuovamente." });
  }
}
