# Bulk Arcus Perp Bot

Safety-first TypeScript foundation for validating perpetual order flows on Bulk and Arcus.

## Safety defaults

    BOT_MODE=read-only
    ENABLE_TRADING=false
    BULK_TESTNET_PREVIEW_SIDE=BUY

Preview and shadow commands do not submit orders or cancellation requests.

The real `.env` file, `.state/`, private keys and secret files are ignored by Git.

## Quality checks

    npm.cmd run check

This runs typecheck, all tests and the TypeScript build.

## Read-only BUY preview

BUY is the default side:

    Remove-Item Env:BULK_TESTNET_PREVIEW_SIDE -ErrorAction SilentlyContinue
    npm.cmd run order:testnet:preview

BUY uses best bid as its reference, rounds down to a valid tick and keeps `networkSubmission` false.

## Read-only SELL preview

Use a temporary PowerShell override:

    $env:BULK_TESTNET_PREVIEW_SIDE = "SELL"
    npm.cmd run order:testnet:preview
    Remove-Item Env:BULK_TESTNET_PREVIEW_SIDE -ErrorAction SilentlyContinue

SELL uses best ask as its reference, rounds up to a valid tick and keeps `networkSubmission` false.

Accepted values are `BUY` and `SELL`. Any other value fails environment validation.

## Read-only shadow workflow

    npm.cmd run bot:testnet:shadow

The shadow chain runs:

    order:testnet:preview
    order:testnet:cancel-preview
    order:testnet:preflight

It validates and signs payloads locally without submitting an order or cancellation request.

## Testnet execution warning

The following commands are not read-only:

    npm.cmd run order:testnet:lifecycle
    npm.cmd run bot:testnet:canary

They can submit and cancel a real order on Bulk testnet after explicit confirmation gates pass.

Do not run them during ordinary development, tests or shadow observation.

## Kill switch

Canary execution stops when this file exists:

    .state/BULK_KILL_SWITCH

## Side-aware flow

    BULK_TESTNET_PREVIEW_SIDE
              |
              v
    OrderIntent.side
              |
              v
    preparePassiveOrder
              |
              +-- BUY  -> best bid -> round down
              +-- SELL -> best ask -> round up
              |
              v
    Preflight -> Lifecycle -> Canary side parity

## Repository hygiene

Before every commit:

    git status --short
    git diff --check
    npm.cmd run check

Never stage `.env`, secrets, private keys, signed payloads or `.state` evidence.
## Local read-only dashboard

Start the local evidence dashboard:

```powershell
$env:BOT_MODE = "read-only"
$env:ENABLE_TRADING = "false"
$env:BULK_DASHBOARD_PORT = "4310"

npm.cmd run dashboard:local
```

Open:

```text
http://127.0.0.1:4310
```

Dashboard V1 reads only the local preview, preflight and soak evidence under `.state/`. It has no order, cancellation, signing or private-key controls.

The conservative risk profile is observation-only in Dashboard V1:

- Allowed leverage: 2x and 3x.
- Long minimum liquidation distance: 30%.
- Short minimum liquidation distance: 50%.
- Execution remains blocked until those rules are enforced by the central risk engine.

## Live read-only dashboard polling

Dashboard V1.1 polls current Bulk testnet account and order-book data using unsigned read-only queries.

```powershell
$env:BOT_MODE = "read-only"
$env:ENABLE_TRADING = "false"
$env:BULK_DASHBOARD_PORT = "4310"
$env:BULK_DASHBOARD_POLL_INTERVAL_MS = "5000"

npm.cmd run dashboard:local
```

The server binds only to `127.0.0.1`. It reads the saved public account identity and performs:

- Unsigned `fullAccount` and `openOrders` account queries.
- Public exchange-info and L2 order-book queries.
- No private-key loading.
- No signature creation.
- No order, cancellation, leverage or execution action.

`BULK_KILL_SWITCH` must remain active. Live polling stops producing fresh data if the kill switch is removed. The central execution risk engine remains locked.

## Conservative risk engine V2

The central order risk decision now fails closed unless every required risk signal is present and valid.

Risk Engine V2 enforces:

- Leverage allowlist: 2x or 3x only.
- Maximum proposed order margin: 2% of available balance.
- Maximum projected total margin: 10% of available balance.
- Maximum open positions before new exposure: 2.
- Required directionally valid stop-loss evidence.
- Required self-trade-prevention evidence.
- Minimum long liquidation distance: 30%.
- Minimum short liquidation distance: 50%.
- Maximum daily realized loss: 2% of available balance.
- Lock after 3 consecutive losses.

The existing testnet lifecycle does not yet produce stop-loss, liquidation-distance, self-trade-prevention or performance evidence. It therefore remains blocked at the central risk decision before any order submission. The current Bulk BTC leverage setting is also rejected while it remains outside the 2x/3x allowlist.
