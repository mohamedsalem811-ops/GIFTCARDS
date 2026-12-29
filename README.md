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

`apps/mobile` is the phone and tablet app (Expo, React Native). One code base makes the Android app (phones,
tablets, foldables) and the iOS app (iPhone and iPad).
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

Notifications: the app can tell the customer "your card is ready", that an order is delayed, that money
is coming back, or that a gift arrived. It asks with its own card first, after a payment, and shows the
phone's question only when the customer says yes. The server keeps one address per installed app
(`push_devices`) and sends through Expo's push service. An order's news goes only to the phone that
bought it. A notification never carries a card code. The text message still goes out as before.

- On the server set `PUSH_PROVIDER=expo` to really send. The default, `console`, only prints.
- The app asks nothing until it is linked to its Expo project (`extra.eas.projectId` in `app.json`),
  and real delivery needs the Firebase file for Android and the Apple push key. Both are set up with
  the first store build.

Deleting an account: both stores ask for it, inside the app and at a web address. It is in the app's
account screen and on the website at `/account/delete`. The customer is told what is lost, gets a code
on the account's own number, and confirms. The number, sessions, cart and phone addresses are removed.
Orders and the books stay, with no account that can open them. A leftover balance moves to
`liability:balance:closed`, and the customer has to agree to its exact amount. Deleting waits while a
card is on its way or money is not yet returned.

Tablets: the same pages are used everywhere and only the window's width decides the layout
(`src/lib/screen.ts`). From 700 wide the tabs move to the side, the card grids take three to five
columns, and forms and reading pages stay in a middle column. A tablet that shares its screen with
another app is laid out like a phone. iPad and Android tablets turn freely; phones stay upright.

Builds: `eas.json` has three kinds. `simulator` is for an iPhone or iPad simulator and needs no Apple
account, `preview` makes an Android file to install by hand and a test build for iPhone, and
`production` makes the store files. Every build needs `EXPO_PUBLIC_SITE_URL` set to a real `https`
address. GitHub Actions compiles the Android app (`.github/workflows/android.yml`) each time the app changes, and
keeps the file for 14 days under the run's Artifacts. It reads the website's address from the repository
variable `APP_SITE_URL`. That file is signed with a test key: it installs by hand, and is not for Google
Play. The app is linked to its Expo project by `extra.eas.projectId` in `app.json`. Preview in Expo Go: `.github/workflows/preview.yml` publishes each change to the project's `expo-go`
branch, free of charge. It needs the repository secret `EXPO_TOKEN`. By hand:
`EXPO_GO=1 npx eas-cli update --branch expo-go --environment preview`. `EXPO_GO` makes `app.config.js`
name Expo's own version, which Expo Go asks for; real builds are matched by the app's version instead.
Notifications are off inside Expo Go.

To compile Android on your own machine: `npx expo prebuild --platform android`, then
`./gradlew assembleRelease` in `android/`. The `android/` and `ios/` folders are made by prebuild and
are not kept in the repository.

On iPhone the payment page opens as a sheet inside the app, and the app closes it by itself once the
payment has an answer.

Choices worth knowing:

- The season drawings use the animation library and vector shapes rather than a separate graphics
  engine, which keeps the app smaller. They stop when the phone is saving battery, when the customer
  asked the phone for less motion, or when the customer turns them off.
- The card, checkout, payment and order screens have no bottom bar, so their main button has the room.
- The app ID is `com.leptiscard.app` on both Android and iPhone. It cannot change after the first store release.

Checks: `pnpm --filter @leptis/mobile run typecheck`, and `npx expo export --platform android` (or `ios`)
to see that the bundle builds. The Android app has been compiled into a real release file this way. Not done
yet: an iOS compile (it needs a Mac or the Expo build service), a run on real devices, and the store releases.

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
