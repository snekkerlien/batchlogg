/**
 * Lets paid plans be bought when "Payments" is also on in Feature rollout. It is separate, so
 * the switch can't start sales before checkout is ready. People who have a plan keep it.
 *
 * Before this is set to true:
 * - the business is registered, and it is decided which countries we sell to and how VAT is handled
 * - the seller's name, address, email and organisation number are easy to find on the site
 * - prices on /premium and on the business page include VAT, and match the prices in Stripe
 * - checkout shows the seller, renewal, cancellation and the 14-day right of withdrawal,
 *   and the buyer gets a confirmation with the withdrawal form
 * - subscribers are reminded at least every six months that the plan is running
 */
export const CHECKOUT_READY: boolean = false;
