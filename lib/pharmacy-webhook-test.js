import Stripe from 'stripe';
import {PLANS} from './pharmacy-billing-test.js';
export async function verifyPharmacyTestInvoice(rawBody,signature){
 const key=process.env.PHARMACY_STRIPE_TEST_KEY, secret=process.env.PHARMACY_STRIPE_TEST_WEBHOOK_SECRET;
 if(!key?.startsWith('sk_test_')||!secret?.startsWith('whsec_')) throw new Error('Test configuration required');
 const stripe=new Stripe(key);
 const event=stripe.webhooks.constructEvent(rawBody,signature,secret);
 if(event.livemode) throw new Error('Live event rejected');
 if(event.type!=='invoice.paid') return null;
 const invoice=event.data.object;
 if(!invoice.paid||invoice.currency!=='eur'||!invoice.subscription||invoice.amount_paid<=0) return null;
 const subscription=await stripe.subscriptions.retrieve(typeof invoice.subscription==='string'?invoice.subscription:invoice.subscription.id);
 const meta=subscription.metadata;
 if(subscription.livemode||meta.service!=='pharmacy_test'||!Object.hasOwn(PLANS,meta.plan)||!meta.organization_id) return null;
 const priceId=process.env['PHARMACY_TEST_PRICE_'+meta.plan.toUpperCase()];
 if(!priceId||subscription.items.data.length!==1||subscription.items.data[0].price.id!==priceId||subscription.items.data[0].quantity!==1) throw new Error('Unexpected subscription items');
 const lines=invoice.lines.data.filter(l=>l.type==='subscription'&&!l.proration&&l.price?.id===priceId);
 if(invoice.lines.has_more||lines.length!==1||!lines[0].period?.start||lines[0].period.end<=lines[0].period.start) throw new Error('Unexpected invoice period');
 return {eventId:event.id,organizationId:meta.organization_id,subscriptionId:subscription.id,customerId:typeof subscription.customer==='string'?subscription.customer:subscription.customer.id,plan:meta.plan,quota:PLANS[meta.plan].quota,startsAt:new Date(lines[0].period.start*1000).toISOString(),endsAt:new Date(lines[0].period.end*1000).toISOString()};
}
// Caller must atomically verify billing account ownership, deduplicate eventId,
// and upsert the exact paid period without resetting consumed quota.
// Not wired to any endpoint. Cancellation/refund handling and tests required.
