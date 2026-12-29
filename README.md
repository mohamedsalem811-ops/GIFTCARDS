# Leptis Card

Digital gift card store: website, admin panel, API and background worker. TypeScript, Next.js, NestJS, PostgreSQL.

    apps/api            HTTP API, worker, database migrations
    apps/web            Arabic storefront
    apps/admin          Arabic admin panel for staff
    packages/payments   Ezone Pay client, and a local simulator of it
    packages/suppliers  Supplier interface, and a simulated supplier with fake codes
    packages/contracts  Request rules and response types shared with the web and the apps

## Run it locally

Needs Node 22 and pnpm. No real money, cards or messages are used.

    pnpm install
    pnpm env:local          # writes .env with random keys
    docker compose up -d    # PostgreSQL
    pnpm build
    pnpm db:migrate
    pnpm db:seed            # demo products, rate and margin

Then, each in its own terminal:

    pnpm dev:gateway        # simulated payment page
    pnpm start:api
    pnpm start:worker
    pnpm start:web          # http://localhost:3000
    pnpm start:admin        # http://localhost:3001

Login codes are printed by the API instead of being sent.

## Admin panel

    pnpm admin:owner <login> "<name>"

Prints a link that works once, for 48 hours. It sets a password and an authenticator app, and both are needed at every sign-in. Owners invite everyone else from the panel.

- Support sees orders and customers. Managers run the shop. Owners also manage staff and open the shop.
- Margins, fees, limits, large rate changes and refunds need two people: one asks, another approves.
- The panel shows what a price change does before it is sent.
- The shop sells only to the test phone numbers until every item on the launch page is done and an owner opens it. The demo data opens it.
- `API_URL` says where the API is, for running and for building. `PUBLIC_ADMIN_URL` in `.env` must be the panel's exact address, or the API refuses its changes.
- Refunds to the original payment method are sent by hand in Ezone's own panel. Its reference is then written here.

## Phone app

`apps/mobile` is the Android app (Expo, React Native). The iPhone app will come from the same code.
It is Arabic only, has the same look as the website with the snow and summer sea, and does the whole
purchase: cards, cart, payment, orders and card codes.

The app talks to one address, the website. It reaches the API through `/api/v1` there and takes the
card pictures from it, so there is nothing else to point it at.

```
cd apps/mobile
EXPO_PUBLIC_SITE_URL=http://<your computer's address>:3000 npx expo start
```

- `EXPO_PUBLIC_SITE_URL`: the website's address. Required. Must be `https` in a release.
- `EXPO_PUBLIC_SUPPORT_URL`: where "contact us" goes, for example a WhatsApp link. Optional.

How payment works: the app opens the Ezone page in the phone's browser tab. After paying, Ezone sends
the customer to `/pay/<id>?app=1` on the website, which hands them back to the app
(`leptiscard://pay/<id>`). The app then asks the server itself whether the money arrived, so it also
works when the customer just closes the browser tab. The app's session token is kept in the phone's
secure storage.

Choices worth knowing:

- The season drawings use the animation library and vector shapes rather than a separate graphics
  engine, which keeps the app smaller. They stop when the phone is saving battery, when the customer
  asked the phone for less motion, or when the customer turns them off.
- The card, checkout, payment and order screens have no bottom bar, so their main button has the room.
- The Android package name is `com.leptiscard.app`. It cannot change after the first store release.

Checks: `pnpm --filter @leptis/mobile run typecheck`, and `npx expo export --platform android` to see
that the Android bundle builds. Not built yet: push notifications, and the store release itself.

## Website settings

Put these in `apps/web/.env.local`. All are optional. `API_URL` is also read while building.

    API_URL=http://127.0.0.1:4000
    SUPPORT_URL=https://wa.me/...     # shows the help buttons
    SEASON=snow                       # snow or sea, to preview. Without it the admin panel decides

## Before going live

- The API limits requests per address. The website's own server and the admin panel's server must be exempt, and visitors must arrive with their real address, or all of them share one limit.
- Work through the launch page in the admin panel. It checks what it can by itself, every five minutes.
- Keep the admin panel on its own address, separate from the website.
- Alerts after launch are sent by SMS, so they need a real SMS provider.
- Set `SUPPORT_URL`. The help texts send customers to those buttons.

## Tests

    pnpm test

Uses `TEST_DATABASE_URL`, or starts a temporary PostgreSQL when one is installed.

## Rules the code keeps

- Money is stored as whole numbers: LYD in thousandths, USD in cents.
- An order is paid only after we ask Ezone about our own link. Notifications and redirects are only hints.
- An unknown answer is never treated as a failure. We look up what happened before trying again.
- Every money movement is written once in a ledger that cannot be edited.
- Card codes are encrypted, and are never logged or sent in messages.
