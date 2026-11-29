sap.ui.define([
    "sap/ui/core/UIComponent",
    "sap/ui/model/json/JSONModel",
    "dealerrebate/model/models"
], function (UIComponent, JSONModel, models) {
    "use strict";

    return UIComponent.extend("dealerrebate.Component", {

        metadata: { manifest: "json" },

        /**
         * Component init: wire models, router, global helper properties.
         */
        init: function () {
            UIComponent.prototype.init.apply(this, arguments);

            // UI / layout state model
            this.setModel(models.createUIModel(), "ui");

            // Side navigation menu (kept here so every controller can read/highlight it)
            this.setModel(models.createMenuModel(), "menu");

            // Active dealer context (defaulted to the first GOLD dealer for the dealer portal demo)
            this.setModel(new JSONModel({ dealerID: null }), "dealerCtx");

            // KPI cache (populated by dashboard controllers, refreshed after mutations)
            this.setModel(new JSONModel(models.blankKPI()), "kpi");

            // Cross-page filter intent set by dashboard KPI tiles and consumed
            // by the target list's route-matched handler (see BaseController.applyTileIntent).
            this.setModel(new JSONModel({ active: false, route: "", filters: [], label: "" }), "navIntent");

            // Router
            this.getRouter().initialize();

            // Load the active dealer for the dealer-portal demo into dealerCtx
            this._initDealerContext();
        },

        /**
         * Default the dealer portal context to a known dealer (Patel Distributors).
         * In a real deployment this comes from the authenticated IAS principal.
         */
        _initDealerContext: function () {
            var oCtx = this.getModel("dealerCtx");
            // OData V4 has no .read() (that is a V2 API); use fetch so a backend
            // hiccup can never break Component initialization.
            fetch("/odata/v4/rebate/Dealers?$filter=dealerCode%20eq%20'DLR-002'&$select=ID,name,tier,region",
                { headers: { "Accept": "application/json" } })
                .then(function (r) { return r.json(); })
                .then(function (d) {
                    if (d && d.value && d.value.length) {
                        oCtx.setData({
                            dealerID: d.value[0].ID,
                            name: d.value[0].name,
                            tier: d.value[0].tier,
                            region: d.value[0].region
                        });
                    }
                })
                .catch(function () { /* non-fatal: dealer portal will show "no context" */ });
        },

        /**
         * Load a dashboard KPI from the backend into a plain object.
         * Uses the fetch-based callFunction helper (the same path the e2e test
         * exercises) rather than bindContext().requestObject(), which is fragile
         * across UI5 patch versions.
         * @param {string} sType SCHEME_MANAGER | DEALER | REGIONAL | FINANCE
         * @param {string} sScope dealerID / region / "ALL"
         * @returns {Promise} resolves with the KPI object
         */
        loadDashboardKPI: function (sType, sScope) {
            var sPath = "getDashboardKPI(dashboardType='" + encodeURIComponent(sType) +
                        "',scopeId='" + encodeURIComponent(sScope || "ALL") + "')";
            return models.callFunction(sPath).then(function (oRow) {
                var oPlain = {};
                ["dashboardType","scopeId","totalSchemes","draftSchemes","activeSchemes","pendingApproval",
                 "publishedSchemes","closedSchemes","totalEnrolledDealers","totalProjectedRebate",
                 "totalCalculatedRebate","totalSettledRebate","pendingClaims","disputedClaims",
                 "availableSchemes","enrolledSchemes","totalTarget","eligibleLifting","achievementPct",
                 "currentSlabNo","projectedRebate","pendingClaimsDealer","settledClaimsDealer",
                 "totalDealers","regionalSales","pendingApprovals","totalRebateLiability","approvedClaims",
                 "pendingSettlement","settledRebate","failedSettlement"].forEach(function (k) {
                    oPlain[k] = (oRow && oRow[k] != null) ? oRow[k] : 0;
                });
                return oPlain;
            });
        },

        /**
         * Display a transient toast / message.
         */
        notifyUser: function (sMsg, sType) {
            sap.m.require(["sap/m/MessageToast", "sap/m/MessageBox"], function (MessageToast, MessageBox) {
                if (sType === "error") {
                    MessageBox.error(sMsg);
                } else if (sType === "warning") {
                    MessageBox.warning(sMsg);
                } else if (sType === "info") {
                    MessageBox.information(sMsg);
                } else {
                    MessageToast.show(sMsg);
                }
            });
        },

        exit: function () {}
    });
});
