# Dealer Rebate Management System

A complete, backend-connected, data-driven enterprise application built on **SAP Fiori (SAPUI5)** + **SAP CAP (Node.js + CDS)** + **OData V4** + **SQLite**. It manages the full dealer-rebate lifecycle: scheme configuration → approval → publishing → dealer enrollment → sales lifting → slab/rebate calculation → claim/dispute → multi-level approval workflow → S/4HANA credit-memo settlement.

> The S/4HANA credit-memo integration is implemented as a deterministic mock (no live S/4 system is reachable from a local build). The integration point, payload and status flow match `API_CREDIT_MEMO_REQUEST_SRV`; swap the mock in `srv/service.js` (`initiateSettlementImpl`) for the real destination when deploying to BTP.

---

## 1. Prerequisites

- **Node.js 18+** (tested on Node 24)
- **npm 9+**
- A modern browser (loads SAPUI5 1.120 from the SAP CDN at runtime — internet access required on first load)

---

## 2. Install

```bash
cd dealer-rebate-management
npm install
```

This installs `@sap/cds`, `@sap/cds-dk` and `@cap-js/sqlite` (the native `better-sqlite3` module is built automatically).

> If `npm install` complains about `better-sqlite3` install scripts, run:
> ```bash
> npm install-scripts approve better-sqlite3
> npm rebuild better-sqlite3
> ```

---

## 3. Run

```bash
npm run watch      # or: npx cds watch --port 4004
```

Then open:

- **Fiori app**: http://localhost:4004/rebates/index.html
- **OData service**: http://localhost:4004/odata/v4/rebate/
- **Service metadata**: http://localhost:4004/odata/v4/rebate/$metadata

`cds watch` auto-deploys the SQLite database from `db/data/*.csv` on first start and live-reloads on any file change.

---

## 4. Reset / reseed the database

```bash
rm -f db/dealer-rebate.db
npm run deploy      # or: npx cds deploy
```

---

## 5. Project structure

```
dealer-rebate-management/
├── package.json                # CAP project + scripts
├── db/
│   ├── schema.cds              # CDS data model (Schemes, Slabs, Dealers, Enrollments,
│   │                           #   SalesTransactions, RebateCalculations, Claims, Disputes,
│   │                           #   Approvals, Settlements, Notifications, AuditLogs)
│   └── data/                   # CSV seed data (db-<Entity>.csv)
├── srv/
│   ├── service.cds             # OData V4 service projection + bound actions/functions
│   └── service.js              # Business logic (ApplicationService)
└── app/
    └── rebates/                # SAPUI5 freestyle Fiori app (served by CAP at /rebates)
        ├── index.html          # bootstraps SAPUI5 1.120 from CDN
        ├── manifest.json       # routing, models, data sources
        ├── Component.js        # component + KPI loader + dealer context
        ├── i18n/i18n.properties
        ├── css/style.css       # enterprise styling (Horizon-aligned)
        ├── model/
        │   ├── models.js       # menu, UI state, KPI blank, callAction/callFunction helpers
        │   └── formatter.js    # currency, percent, date, status→ValueState formatters
        ├── controller/
        │   ├── BaseController.js   # shared helpers (callAction, loadKPI, error handling)
        │   ├── App.controller.js   # shell + side nav + routing
        │   └── … (one per view)
        └── view/                  # 19 XML views
```

---

## 6. Backend business logic (`srv/service.js`)

All money math runs in the backend, never in the UI:

- **Lifting**: `netEligibleLifting = grossBilling − returns − tax − freight` (per dealer/scheme, from `SalesTransactions`)
- **Slab resolution**: picks the slab whose `[minTarget, maxTarget]` range contains the lifting (max 0 = open-ended top slab)
- **Projected rebate** (live, dealer dashboard): `baseRebate + fixedBonus`
- **Final rebate** (period-end):
  `base + fixedBonus + growthIncentive + earlyBirdBonus − penaltyDeduction`
  - growth incentive applies when lifting > target
  - early-bird bonus applies when achievement ≥ earlyBirdThresholdPct
  - penalty = `baseRebate × overduePenaltyPct` when the dealer has overdue invoices
- **Workflow**: claim confirm → auto-approval (payout ≤ ₹1,00,000) OR L1 Regional Manager → L2 Finance Controller (payout > ₹1,00,000) → settlement
- **Settlement**: creates a credit-memo request + credit memo, stores document numbers, transitions claim + scheme to `SETTLED`
- **Validations**: mandatory fields, date order, slab overlap, duplicate enrollment, duplicate prevention
- **Real-time refresh**: every `SalesTransactions` CREATE/UPDATE/DELETE re-runs `refreshEnrollmentProgress` so dealer dashboards update without a manual reload
- **KPIs**: `DashboardKPIs` read-only entity + `getDashboardKPI` function compute every tile from live data; dashboards show `0` when there is no data

---

## 7. SAPUI5 app modules

| Route | View | Purpose |
|---|---|---|
| `` (home) | `SchemeManagerDashboard` | KPI tiles + recent schemes + projected-rebate chart |
| `schemes` | `SchemesList` | Scheme table: search/filter/sort + Submit/Approve/Reject/Publish/Close/Calculate |
| `schemes/create` | `SchemeForm` | Create scheme + dynamic slab editor |
| `schemes/{id}/edit` | `SchemeForm` | Edit scheme + slabs (PATCH + slab sync) |
| `schemes/{id}` | `SchemeDetail` | Scheme header + slabs + enrollments + sales + lifecycle actions + enroll-dealer dialog |
| `dealers` | `DealersList` | Dealer table + create/edit dialog + delete |
| `dealers/{id}` | `DealerDetail` | Dealer profile + enrollments + claims + sales |
| `dealer-portal` | `DealerPortal` | Eligible-scheme cards (function import) + enroll |
| `dealer-dashboard/{id}` | `DealerDashboard` | Dealer KPI tiles + per-scheme progress bars + gap message |
| `sales` | `SalesList` | Sales/returns table + create/edit dialog (net eligible auto-computed) |
| `rebates` | `RebateCalculations` | Period-end calculation results table |
| `rebates/{id}` | `RebateStatement` | Full rebate statement + CSV download |
| `claims` | `ClaimsList` | Claims table + Confirm + Raise Dispute dialog |
| `claims/{id}` | `ClaimDetail` | Claim + calculation + disputes + approval workflow + settlement + Approve/Reject dialog |
| `approvals` | `ApprovalsList` | Approval workflow table (filter by decision) |
| `settlements` | `SettlementsList` | Credit-memo settlement tracking + retry |
| `regional-dashboard` | `RegionalManagerDashboard` | Regional KPIs + dealers + pending approvals |
| `finance-dashboard` | `FinanceDashboard` | Finance KPIs + claims awaiting action + settlements |
| `notifications` | `Notifications` | Notification feed + mark read / mark all read |

---

## 8. OData actions & functions

Bound to `Schemes`: `submitScheme`, `approveScheme`, `rejectScheme`, `publishScheme`, `closeScheme`, `calculateSchemeRebates`, `enrollDealer`, `unenrollDealer`
Bound to `Claims`: `confirmClaim`, `raiseDispute`, `approveClaim`, `rejectClaim`
Bound to `Settlements`: `retrySettlement`
Unbound: `refreshEnrollmentProgress`, `getDashboardKPI(dashboardType, scopeId)`, `dealerPortalSchemes(dealerID)`

---

## 9. End-to-end test

A scripted acceptance test (`scripts/e2e_test.py` outside this project) exercises the exact OData calls the UI makes and verifies: create scheme + slabs → submit → approve → publish → enroll → add sales (auto lifting refresh) → calculate → confirm → L1 → L2 → auto-settle → credit memo → SETTLED, with KPIs updating and persistence after re-read. All 12 tests pass against a fresh seed.

---

## 10. Notes & production hardening

- **Auth**: the service annotation `@(requires: 'authenticated-user')` is intentionally omitted so the local build runs without XSUAA. In production, re-enable it and bind SAP Cloud Identity Services (IAS); enforce per-role scopes (`SchemeManager`, `RegionalManager`, `Finance`, `Dealer`) and filter dealer-portal data by the authenticated principal.
- **Database**: SQLite is used for local dev. For BTP, switch `cds.requires.db` to HANA (`@cap-js/hana`).
- **S/4HANA settlement**: replace the mock in `initiateSettlementImpl` with a real call to the configured destination (`API_CREDIT_MEMO_REQUEST_SRV`); the field mapping and status flow are already in place.
- **Document upload**: dispute "supporting documents" are stored as references; wire SAP Document Management Service for binary storage.
