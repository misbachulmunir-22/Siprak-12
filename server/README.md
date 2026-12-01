# SIPRAK Express API

API server for Duitku payments and late-fee processing. Duitku credentials and Firebase Admin credentials stay on this server, never in the mobile app.

## Local setup

1. Copy `.env.example` to `.env`.
2. Create a Firebase service-account key for project `siprak-95f6f`, store it outside the repository, and set `GOOGLE_APPLICATION_CREDENTIALS` to its absolute path.
3. Fill in the Duitku merchant code and API key from the Duitku sandbox.
4. Set `PUBLIC_BACKEND_URL` to an HTTPS tunnel URL that reaches this server. Duitku needs this public URL for its callback and return routes.
5. Run `npm install`, then `npm start`.

The API listens on port 3000 and exposes `/health`, `/duitkuPaymentMethods`, `/duitkuCreatePayment`, `/duitkuCallback`, and `/duitkuPaymentReturn`.

## Point the app at the API

Set `EXPO_PUBLIC_SIPRAK_API_URL` in the app's existing `.env.local` (preserve any existing variables), then restart Expo:

- Android emulator: `http://10.0.2.2:3000`
- Physical Android phone on the same Wi-Fi: `http://<Mac-LAN-IP>:3000`
- If testing away from the local network, use the HTTPS tunnel URL.

Only the API URL is public configuration. Never add `DUITKU_API_KEY` or the Firebase service-account JSON to the app.

The attendance listener runs while this Express process is running. Keep the server running during sessions when automatic late-fee processing is needed.
