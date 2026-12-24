// Patient products. Every server-side payment check must use this catalog.
export const PRODUCTS = {
  consulto_singolo_30: { amount: 3000, credits: 1, video: false,
    name: "Medico Subito - consulto medico scritto",
    description: "Una valutazione medica scritta individuale, senza abbonamento.",
    receipt: "Consulto medico scritto (una richiesta)" },
  pacchetto_3_consulti: { amount: 7500, credits: 3, video: false,
    name: "Medico Subito - pacchetto 3 consulti scritti",
    description: "Tre consulti medici scritti (25 euro ciascuno), senza scadenza e senza rinnovo automatico.",
    receipt: "Pacchetto 3 consulti medici scritti" },
  pacchetto_5_consulti: { amount: 11500, credits: 5, video: false,
    name: "Medico Subito - pacchetto 5 consulti scritti",
    description: "Cinque consulti medici scritti (23 euro ciascuno), senza scadenza e senza rinnovo automatico.",
    receipt: "Pacchetto 5 consulti medici scritti" },
  videoconsulto_45: { amount: 4500, credits: 1, video: true,
    name: "Medico Subito - videoconsulto",
    description: "Un videoconsulto con il medico (circa 15 minuti) nel giorno e nell'ora scelti dal calendario, con relazione scritta.",
    receipt: "Videoconsulto medico (una richiesta)" }
};

export const productFor = id => Object.prototype.hasOwnProperty.call(PRODUCTS, id) ? PRODUCTS[id] : null;

// A paid one-time Checkout Session that matches a catalog product exactly.
export function paidProduct(session) {
  const product = productFor(session?.metadata?.servizio);
  if (!product) return null;
  if (session.mode !== "payment" || session.payment_status !== "paid" ||
      session.currency !== "eur" || session.amount_total !== product.amount) return null;
  return { id: session.metadata.servizio, ...product };
}

export async function usedCredits(supabase, paymentSessionId) {
  const { count, error } = await supabase.from("consults")
    .select("id", { count: "exact", head: true })
    .ilike("clinical_data", "%Pagamento Stripe: " + paymentSessionId + "%");
  if (error) throw error;
  return count || 0;
}
