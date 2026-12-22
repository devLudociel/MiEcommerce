// src/lib/stripe.ts
import { loadStripe } from '@stripe/stripe-js/pure';

export const stripePromise = import.meta.env.PUBLIC_STRIPE_PUBLISHABLE_KEY
  ? loadStripe(import.meta.env.PUBLIC_STRIPE_PUBLISHABLE_KEY)
  : null;
