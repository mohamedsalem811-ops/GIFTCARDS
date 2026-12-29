# Leptis Card

Digital gift card store: API and background worker. TypeScript, NestJS, PostgreSQL.

    apps/api            HTTP API, worker, database migrations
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

Login codes are printed by the API instead of being sent.

## Tests

    pnpm test

Uses `TEST_DATABASE_URL`, or starts a temporary PostgreSQL when one is installed.

## Rules the code keeps

- Money is stored as whole numbers: LYD in thousandths, USD in cents.
- An order is paid only after we ask Ezone about our own link. Notifications and redirects are only hints.
- An unknown answer is never treated as a failure. We look up what happened before trying again.
- Every money movement is written once in a ledger that cannot be edited.
- Card codes are encrypted, and are never logged or sent in messages.
