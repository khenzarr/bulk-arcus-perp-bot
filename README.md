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

## Risk Evidence V2

Generate an explicit, versioned risk-evidence envelope after the read-only shadow pipeline:

```powershell
npm.cmd run bot:testnet:shadow
npm.cmd run risk:testnet:evidence
```

Risk Evidence V2 reads only local `.state` preview and preflight files. It performs zero network requests, does not read a private key, does not sign, and does not submit an order.

Current evidence classification:

- Exchange-sourced and available: current market leverage, account balance, margin, positions and open-order counts.
- Strategy-sourced and unavailable: candidate-specific stop-loss plan.
- Exchange-risk sourced and unavailable: verified liquidation price.
- Exchange-capability sourced and unavailable: self-trade-prevention guarantee.
- Fills or ledger sourced and unavailable: daily realized PnL and consecutive-loss count.

The lifecycle requires a fresh matching Risk Evidence V2 file and reevaluates the central risk decision. Missing evidence remains fail-closed. With the current 40x leverage and unavailable evidence sources, execution remains blocked before any private-key loading or order submission.

## Stop-Loss Plan V1

The strategy now produces a versioned, candidate-bound stop-loss plan before Risk Evidence V2 is generated.

```powershell
npm.cmd run risk:testnet:prepare
```

The preparation pipeline runs:

1. Shadow preview, cancel-preview and read-only preflight.
2. Stop-Loss Plan V1.
3. Risk Evidence V2.

Stop-Loss Plan V1 uses the immutable policy `fixed-entry-distance-150bps-v1`:

- BUY candidate: stop price is 150 bps below entry.
- SELL candidate: stop price is 150 bps above entry.
- Price precision is preserved from the candidate entry price.
- The plan expires after 60 seconds.
- Candidate order ID, side, entry, size and notional must match exactly.

The stop-loss planner performs zero network requests and never loads a private key, signs or submits a trading action. Risk Evidence V2 rejects missing, stale, mismatched or manually altered plans.

Execution remains fail-closed because leverage, liquidation, self-trade-prevention and performance evidence are evaluated independently.

## Leverage Settings Preview V1

Create a declarative, unsigned BTC-USD leverage-change intent:

```powershell
npm.cmd run leverage:testnet:preview
```

The preview is fixed to a conservative 2x target. It reads the latest local preflight and writes:

```text
.state/bulk-testnet-leverage-settings-intent-v1.json
```

The preview records the verified `bulk-keychain@0.1.21` signer contract:

```typescript
signUserSettings([
  {
    symbol: "BTC-USD",
    leverage: 2,
  },
])
```

The package is backed by a native N-API binary, so the JavaScript-visible audit does not expose canonical action bytes. The preview therefore remains declarative and intentionally does not load a private key, create a signature or submit a user-settings update.

A later submit tool must require the exact phrase:

```text
SET BTC-USD LEVERAGE TO 2X
```

No submit command is implemented by this phase.

## Leverage Settings Execution Gate V1

This phase adds three separate commands:

```powershell
npm.cmd run leverage:testnet:signed-preview
npm.cmd run leverage:testnet:submit
npm.cmd run leverage:testnet:verify
```

The signed preview decrypts the DPAPI-protected account key locally and calls the verified owner method:

```typescript
signUserSettings(
  [
    {
      symbol: "BTC-USD",
      leverage: 2,
    },
  ],
  nonce
)
```

It persists only action metadata and SHA-256 digests. It never persists the signature, canonical actions, signed request, or private key and performs zero network requests.

The submit command is a dedicated Bulk testnet account-settings operation, not a trading-engine action. It keeps `BOT_MODE` non-execute and `ENABLE_TRADING=false`, requires the kill switch, a fresh intent, a fresh signed preview, a flat account, four exact confirmations, and a matching canonical action digest. It creates an exclusive one-shot lock before one POST to the pinned Bulk `/order` endpoint. Automatic retry is disabled.

The verify command is read-only. After any accepted, unknown, or delayed response, rerun only verification; never delete the one-shot lock and never resubmit.

Required submit environment confirmations:

```text
BULK_TESTNET_LEVERAGE_CONFIRM=SET BTC-USD LEVERAGE TO 2X
BULK_TESTNET_LEVERAGE_ACCOUNT_CONFIRM=<exact saved account public key>
BULK_TESTNET_LEVERAGE_TARGET_CONFIRM=2
BULK_TESTNET_LEVERAGE_ACTION_DIGEST_CONFIRM=<exact signed-preview action digest>
```

General live trading, lifecycle, canary, and real-money execution remain disabled.

## Native Risk Evidence V3

The standard preparation command now produces Risk Evidence V3:

```powershell
npm.cmd run risk:testnet:prepare
```

The pipeline remains testnet-only and runs:

1. Local agent-signed order preview and cancel preview with no network submission.
2. Unsigned read-only account preflight.
3. Candidate-bound Stop-Loss Plan V1.
4. Four unsigned account queries: `fullAccount`, `fills`, closed `positions`, and `orderHistory`.
5. Risk Evidence V3.

Risk Evidence V3 uses the current BTC-USD leverage setting, candidate stop plan, Bulk same-account native self-trade prevention, closed-position performance history, and a strict first-entry liquidation policy.

The liquidation policy never invents a liquidation price. An actual exchange liquidation price is required whenever a position already exists. Before the first entry only, missing liquidation price is accepted when the fresh account state proves all of the following:

- zero positions;
- zero open orders;
- zero gross notional;
- zero margin used;
- allowed 2x or 3x leverage;
- candidate and projected margin remain within the conservative V2 limits.

The matching-engine STP evidence is scoped to the same Bulk master account. The documented aggressive self-crossing result is `cancelledSelfCrossing`.

Daily performance is derived from closed positions in UTC order:

```text
net result = realizedPnl - fees + funding
```

Empty but successfully queried closed-position history is valid evidence of daily result `0` and consecutive losses `0`.

The tool loads no private key, creates no signature, persists no raw API response, and submits no user setting, order, cancellation, or trading action. General execution, lifecycle, canary, and real-money trading remain disabled.
