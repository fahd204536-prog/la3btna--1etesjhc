// Venue plans / subscriptions / negotiation are switched off for now (backend flag SUBSCRIPTIONS_ENABLED mirrors this).
export const SUBSCRIPTIONS_ENABLED = process.env.EXPO_PUBLIC_SUBSCRIPTIONS_ENABLED === "true";

// Card purchases of digital in-app items (venue featured packages, academy announcement featuring).
// Apple and Google require their own billing for digital goods, so store builds keep this off;
// partners get featuring arranged outside the app. Physical goods, venue bookings and booking fees are unaffected.
export const DIGITAL_PURCHASES_ENABLED = process.env.EXPO_PUBLIC_DIGITAL_PURCHASES_ENABLED === "true";
