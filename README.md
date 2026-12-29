# Leptis Card

Digital gift card store: website, API and background worker. TypeScript, Next.js, NestJS, PostgreSQL.

    apps/api            HTTP API, worker, database migrations
    apps/web            Arabic storefront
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

Login codes are printed by the API instead of being sent.

## Website settings

Put these in `apps/web/.env.local`. All are optional. `API_URL` is also read while building.

    API_URL=http://127.0.0.1:4000
    SUPPORT_URL=https://wa.me/...     # shows the help buttons
    SEASON=snow                       # snow or sea, to preview. Without it the date decides

## Before going live

- The API limits requests per address. The website's own server must be exempt, and visitors must arrive with their real address, or all of them share one limit.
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
