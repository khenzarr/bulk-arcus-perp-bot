export function renderDashboardPage(): string {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta
    name="viewport"
    content="width=device-width, initial-scale=1"
  >
  <title>BulkTrade Local Dashboard</title>
  <style>
    :root {
      color-scheme: dark;
      font-family:
        Inter,
        ui-sans-serif,
        system-ui,
        -apple-system,
        BlinkMacSystemFont,
        "Segoe UI",
        sans-serif;
      background: #071017;
      color: #e9f6ff;
    }

    * {
      box-sizing: border-box;
    }

    body {
      margin: 0;
      min-height: 100vh;
      background:
        radial-gradient(
          circle at top left,
          rgba(23, 140, 155, 0.18),
          transparent 32rem
        ),
        radial-gradient(
          circle at top right,
          rgba(74, 92, 255, 0.16),
          transparent 30rem
        ),
        #071017;
    }

    main {
      width: min(1440px, calc(100% - 32px));
      margin: 0 auto;
      padding: 28px 0 48px;
    }

    header {
      display: flex;
      gap: 20px;
      align-items: flex-start;
      justify-content: space-between;
      margin-bottom: 22px;
    }

    h1,
    h2,
    p {
      margin-top: 0;
    }

    h1 {
      margin-bottom: 8px;
      font-size: clamp(25px, 4vw, 42px);
      letter-spacing: -0.035em;
    }

    h2 {
      margin-bottom: 18px;
      font-size: 15px;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      color: #94afbf;
    }

    .subtitle {
      color: #92a9b7;
      max-width: 760px;
      line-height: 1.6;
    }

    .refresh {
      font-size: 12px;
      color: #78909e;
      white-space: nowrap;
    }

    .grid {
      display: grid;
      grid-template-columns:
        repeat(
          12,
          minmax(0, 1fr)
        );
      gap: 16px;
    }

    .card {
      grid-column: span 4;
      border: 1px solid rgba(142, 190, 210, 0.15);
      border-radius: 18px;
      padding: 20px;
      background: rgba(9, 24, 33, 0.86);
      box-shadow:
        0 18px 50px
        rgba(0, 0, 0, 0.18);
      backdrop-filter: blur(16px);
    }

    .wide {
      grid-column: span 8;
    }

    .full {
      grid-column: 1 / -1;
    }

    .rows {
      display: grid;
      gap: 12px;
    }

    .row {
      display: flex;
      gap: 20px;
      align-items: center;
      justify-content: space-between;
      padding-bottom: 10px;
      border-bottom: 1px solid rgba(255, 255, 255, 0.06);
    }

    .row:last-child {
      padding-bottom: 0;
      border-bottom: 0;
    }

    .label {
      color: #78909e;
      font-size: 13px;
    }

    .value {
      text-align: right;
      font-variant-numeric: tabular-nums;
      overflow-wrap: anywhere;
    }

    .badge {
      display: inline-flex;
      align-items: center;
      min-height: 28px;
      padding: 5px 10px;
      border-radius: 999px;
      background: rgba(112, 128, 144, 0.18);
      font-size: 12px;
      font-weight: 700;
      letter-spacing: 0.04em;
    }

    .good {
      color: #7ef0bc;
      background: rgba(49, 205, 143, 0.13);
    }

    .bad {
      color: #ff8e97;
      background: rgba(255, 90, 103, 0.13);
    }

    .warn {
      color: #ffd27a;
      background: rgba(255, 188, 72, 0.13);
    }

    .notice {
      margin-top: 16px;
      padding: 14px 16px;
      border-radius: 14px;
      background: rgba(255, 188, 72, 0.08);
      color: #ffd99a;
      line-height: 1.55;
      font-size: 13px;
    }

    .error {
      color: #ff9ba3;
      white-space: pre-wrap;
    }

    @media (
      max-width: 980px
    ) {
      .card,
      .wide {
        grid-column: span 6;
      }
    }

    @media (
      max-width: 680px
    ) {
      main {
        width: min(100% - 20px, 1440px);
        padding-top: 18px;
      }

      header {
        display: block;
      }

      .refresh {
        margin-top: 12px;
      }

      .card,
      .wide {
        grid-column: 1 / -1;
      }
    }
  </style>
</head>
<body>
  <main>
    <header>
      <div>
        <h1>BulkTrade Local Dashboard</h1>
        <p class="subtitle">
          Read-only evidence dashboard. It refreshes the local shadow,
          preflight and soak files. It has no order, cancellation,
          signing or wallet-secret controls.
        </p>
      </div>
      <div
        class="refresh"
        id="refreshStatus"
      >
        Loading...
      </div>
    </header>

    <section class="grid">
      <article class="card">
        <h2>Safety</h2>
        <div class="rows">
          <div class="row">
            <span class="label">Kill switch</span>
            <span
              class="badge"
              id="killSwitch"
            >—</span>
          </div>
          <div class="row">
            <span class="label">Bot mode</span>
            <span
              class="value"
              id="botMode"
            >—</span>
          </div>
          <div class="row">
            <span class="label">Trading enabled</span>
            <span
              class="badge"
              id="tradingEnabled"
            >—</span>
          </div>
          <div class="row">
            <span class="label">Network submission observed</span>
            <span
              class="badge"
              id="networkSubmission"
            >—</span>
          </div>
          <div class="row">
            <span class="label">Execution allowed</span>
            <span
              class="badge bad"
            >FALSE</span>
          </div>
        </div>
      </article>

      <article class="card">
        <h2>Account</h2>
        <div class="rows">
          <div class="row">
            <span class="label">Master account</span>
            <span
              class="value"
              id="masterAccount"
            >—</span>
          </div>
          <div class="row">
            <span class="label">Signer agent</span>
            <span
              class="value"
              id="signerAgent"
            >—</span>
          </div>
          <div class="row">
            <span class="label">Agent authorized</span>
            <span
              class="badge"
              id="agentAuthorized"
            >—</span>
          </div>
          <div class="row">
            <span class="label">Evidence updated</span>
            <span
              class="value"
              id="evidenceUpdatedAt"
            >—</span>
          </div>
        </div>
      </article>

      <article class="card">
        <h2>Balance</h2>
        <div class="rows">
          <div class="row">
            <span class="label">Total balance</span>
            <span
              class="value"
              id="totalBalance"
            >—</span>
          </div>
          <div class="row">
            <span class="label">Available balance</span>
            <span
              class="value"
              id="availableBalance"
            >—</span>
          </div>
          <div class="row">
            <span class="label">Margin used</span>
            <span
              class="value"
              id="marginUsed"
            >—</span>
          </div>
          <div class="row">
            <span class="label">Positions</span>
            <span
              class="value"
              id="positions"
            >—</span>
          </div>
          <div class="row">
            <span class="label">Open orders</span>
            <span
              class="value"
              id="openOrders"
            >—</span>
          </div>
        </div>
      </article>

      <article class="card wide">
        <h2>Latest shadow candidate</h2>
        <div class="rows">
          <div class="row">
            <span class="label">Market / side</span>
            <span
              class="value"
              id="marketSide"
            >—</span>
          </div>
          <div class="row">
            <span class="label">Price</span>
            <span
              class="value"
              id="price"
            >—</span>
          </div>
          <div class="row">
            <span class="label">Size / notional</span>
            <span
              class="value"
              id="sizeNotional"
            >—</span>
          </div>
          <div class="row">
            <span class="label">Fresh best bid / ask</span>
            <span
              class="value"
              id="bestBidAsk"
            >—</span>
          </div>
          <div class="row">
            <span class="label">Passive distance</span>
            <span
              class="value"
              id="distance"
            >—</span>
          </div>
          <div class="row">
            <span class="label">Preflight ready</span>
            <span
              class="badge"
              id="preflightReady"
            >—</span>
          </div>
        </div>
      </article>

      <article class="card">
        <h2>Conservative risk draft</h2>
        <div class="rows">
          <div class="row">
            <span class="label">Risk status</span>
            <span
              class="badge bad"
              id="riskStatus"
            >BLOCKED</span>
          </div>
          <div class="row">
            <span class="label">Allowed leverage</span>
            <span class="value">2x, 3x</span>
          </div>
          <div class="row">
            <span class="label">Current leverage</span>
            <span
              class="value"
              id="currentLeverage"
            >—</span>
          </div>
          <div class="row">
            <span class="label">Long min. liq distance</span>
            <span class="value">30%</span>
          </div>
          <div class="row">
            <span class="label">Short min. liq distance</span>
            <span class="value">50%</span>
          </div>
        </div>
        <div class="notice">
          Observation only. Leverage and liquidation-distance rules
          are displayed but not yet enforced by the execution engine.
        </div>
      </article>

      <article class="card full">
        <h2>50-cycle soak evidence</h2>
        <div class="rows">
          <div class="row">
            <span class="label">Completed cycles</span>
            <span
              class="value"
              id="soakCycles"
            >—</span>
          </div>
          <div class="row">
            <span class="label">Order POST count</span>
            <span
              class="value"
              id="orderPosts"
            >—</span>
          </div>
          <div class="row">
            <span class="label">Cancel POST count</span>
            <span
              class="value"
              id="cancelPosts"
            >—</span>
          </div>
          <div class="row">
            <span class="label">Evidence unchanged</span>
            <span
              class="badge"
              id="evidenceUnchanged"
            >—</span>
          </div>
          <div class="row">
            <span class="label">Succeeded</span>
            <span
              class="badge"
              id="soakSucceeded"
            >—</span>
          </div>
        </div>
      </article>

      <article class="card full">
        <h2>Risk blocks and source errors</h2>
        <div
          class="error"
          id="violations"
        >—</div>
      </article>
    </section>
  </main>

  <script>
    const byId =
      (id) =>
        document.getElementById(id);

    const text =
      (value) =>
        value === null ||
        value === undefined ||
        value === ""
          ? "—"
          : String(value);

    const setText =
      (id, value) => {
        byId(id).textContent =
          text(value);
      };

    const setBooleanBadge =
      (
        id,
        value,
        trueLabel,
        falseLabel,
        trueIsGood
      ) => {
        const element =
          byId(id);

        if (
          value === null ||
          value === undefined
        ) {
          element.textContent =
            "UNKNOWN";

          element.className =
            "badge warn";

          return;
        }

        element.textContent =
          value
            ? trueLabel
            : falseLabel;

        const good =
          value === trueIsGood;

        element.className =
          good
            ? "badge good"
            : "badge bad";
      };

    async function refresh() {
      try {
        const response =
          await fetch(
            "/api/status",
            {
              method:
                "GET",

              cache:
                "no-store",
            }
          );

        if (
          !response.ok
        ) {
          throw new Error(
            "Dashboard API returned HTTP " +
            response.status
          );
        }

        const snapshot =
          await response.json();

        setBooleanBadge(
          "killSwitch",
          snapshot.safety.killSwitchActive,
          "ACTIVE",
          "INACTIVE",
          true
        );

        setText(
          "botMode",
          snapshot.safety.botMode
        );

        setBooleanBadge(
          "tradingEnabled",
          snapshot.safety.tradingEnabled,
          "TRUE",
          "FALSE",
          false
        );

        setBooleanBadge(
          "networkSubmission",
          snapshot.safety.observedNetworkSubmission,
          "TRUE",
          "FALSE",
          false
        );

        setText(
          "masterAccount",
          snapshot.account.masterAccount
        );

        setText(
          "signerAgent",
          snapshot.account.signerAgent
        );

        setBooleanBadge(
          "agentAuthorized",
          snapshot.account.agentAuthorized,
          "AUTHORIZED",
          "NOT AUTHORIZED",
          true
        );

        setText(
          "evidenceUpdatedAt",
          snapshot.account.evidenceUpdatedAt
        );

        setText(
          "totalBalance",
          snapshot.account.totalBalance
        );

        setText(
          "availableBalance",
          snapshot.account.availableBalance
        );

        setText(
          "marginUsed",
          snapshot.account.marginUsed
        );

        setText(
          "positions",
          snapshot.account.positions
        );

        setText(
          "openOrders",
          snapshot.account.openOrders
        );

        setText(
          "marketSide",
          [
            snapshot.market.symbol,
            snapshot.market.side,
            snapshot.market.timeInForce,
          ].filter(Boolean).join(" · ")
        );

        setText(
          "price",
          snapshot.market.price
        );

        setText(
          "sizeNotional",
          text(snapshot.market.size) +
          " / " +
          text(snapshot.market.notional)
        );

        setText(
          "bestBidAsk",
          text(snapshot.market.bestBid) +
          " / " +
          text(snapshot.market.bestAsk)
        );

        setText(
          "distance",
          text(snapshot.market.distanceBps) +
          " bps from " +
          text(snapshot.market.distanceReference)
        );

        setBooleanBadge(
          "preflightReady",
          snapshot.shadow.readyForTestnetSubmit,
          "TRUE",
          "FALSE",
          true
        );

        setText(
          "currentLeverage",
          snapshot.risk.currentLeverage === null
            ? null
            : snapshot.risk.currentLeverage +
              "x"
        );

        setText(
          "soakCycles",
          text(snapshot.shadow.completedCycles) +
          " / " +
          text(snapshot.shadow.configuredCycles)
        );

        setText(
          "orderPosts",
          snapshot.shadow.orderPostCount
        );

        setText(
          "cancelPosts",
          snapshot.shadow.cancelPostCount
        );

        setBooleanBadge(
          "evidenceUnchanged",
          snapshot.shadow.lifecycleEvidenceUnchanged,
          "TRUE",
          "FALSE",
          true
        );

        setBooleanBadge(
          "soakSucceeded",
          snapshot.shadow.succeeded,
          "TRUE",
          "FALSE",
          true
        );

        const issues =
          [
            ...snapshot.risk.violations,
            ...snapshot.sources.errors,
          ];

        setText(
          "violations",
          issues.length === 0
            ? "No dashboard warnings."
            : issues.join("\\n")
        );

        setText(
          "refreshStatus",
          "Last refresh: " +
          new Date(
            snapshot.generatedAt
          ).toLocaleString()
        );
      } catch (
        error
      ) {
        setText(
          "refreshStatus",
          "Refresh failed"
        );

        setText(
          "violations",
          error instanceof Error
            ? error.message
            : "Unknown dashboard error"
        );
      }
    }

    void refresh();

    window.setInterval(
      refresh,
      2000
    );
  </script>
</body>
</html>`;
}