import Stripe from 'stripe';
const PLANS=Object.freeze({base:{amount:12900,quota:8},standard:{amount:22900,quota:15},plus:{amount:39900,quota:30}});
export async function createPharmacyTestCheckout({organizationId,plan,customerId,attemptId}){
 const key=process.env.PHARMACY_STRIPE_TEST_KEY;
 if(!key?.startsWith('sk_test_')) throw new Error('Test Stripe configuration required');
 if(!Object.hasOwn(PLANS,plan)||!organizationId||!customerId||!attemptId) throw new Error('Invalid checkout parameters');
 const stripe=new Stripe(key);
 const priceId=process.env['PHARMACY_TEST_PRICE_'+plan.toUpperCase()];
 if(!priceId) throw new Error('Test price missing');
 const price=await stripe.prices.retrieve(priceId);
 if(price.livemode||!price.active||price.currency!=='eur'||price.unit_amount!==PLANS[plan].amount||price.recurring?.interval!=='month'||price.recurring?.interval_count!==1) throw new Error('Test price mismatch');
 const origin=process.env.PHARMACY_TEST_ORIGIN;
 if(!origin||!/^https:\/\/[a-z0-9-]+\.vercel\.app$/.test(origin)) throw new Error('Preview origin required');
 return stripe.checkout.sessions.create({mode:'subscription',customer:customerId,line_items:[{price:priceId,quantity:1}],success_url:origin+'/farmacie-demo/?checkout=test-success',cancel_url:origin+'/farmacie-demo/?checkout=test-cancel',metadata:{service:'pharmacy_test',organization_id:organizationId,plan},subscription_data:{metadata:{service:'pharmacy_test',organization_id:organizationId,plan}}},{idempotencyKey:'pharmacy-test:'+organizationId+':'+attemptId});
}
export {PLANS};
// Server-only helper. Not exposed as an endpoint; caller must verify organization membership and customer ownership.
