sap.ui.define([
    "dealerrebate/controller/BaseController",
    "sap/ui/model/Filter",
    "sap/ui/model/FilterOperator"
], function (BaseController, Filter, FilterOperator) {
    "use strict";

    return BaseController.extend("dealerrebate.controller.ApprovalsList", {

        onInit: function () {
            this._oTable = this.byId("approvalsTable");
            this.getOwnerComponent().getModel("ui").setProperty("/approvalFilter", "PENDING");
            this._applyFilters();
            this.getOwnerComponent().getRouter().getRoute("approvals").attachPatternMatched(this._onRouteMatched, this);
        },

        /**
         * Apply a dashboard tile filter, or fall back to the page default
         * (PENDING). The default is preserved across navigation so the
         * approvals view does not silently switch to "all".
         */
        _onRouteMatched: function () {
            var oUi = this.getOwnerComponent().getModel("ui");
            var oIntent = this.consumeNavIntent("approvals");
            if (oIntent && oIntent.filters && oIntent.filters.length) {
                var f = oIntent.filters[0];
                if (f && f.field === "decision" && f.values && f.values.length === 1) {
                    oUi.setProperty("/approvalFilter", f.values[0]);
                }
                this.filterWhenReady(this._oTable, this.buildIntentFilters(oIntent));
                if (oIntent.label) { this.toast("Showing: " + oIntent.label); }
            } else {
                if (!oUi.getProperty("/approvalFilter")) { oUi.setProperty("/approvalFilter", "PENDING"); }
                this._applyFilters();
            }
        },

        onFilterChange: function () { this._applyFilters(); },

        _applyFilters: function () {
            var sDecision = this.getOwnerComponent().getModel("ui").getProperty("/approvalFilter") || "";
            if (sDecision) {
                this.filterWhenReady(this._oTable, [new Filter("decision", FilterOperator.EQ, sDecision)]);
            } else {
                this.filterWhenReady(this._oTable, []);
            }
        },

        onRefresh: function () { this.getODataModel().refresh(); this.toast("Data refreshed."); },

        onRowPress: function (oEvent) {
            var sClaimId = oEvent.getSource().getBindingContext().getProperty("claim_ID");
            this.getOwnerComponent().getRouter().navTo("claimDetail", { claimId: sClaimId });
        }
    });
});
