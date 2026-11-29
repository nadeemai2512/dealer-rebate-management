sap.ui.define([
    "dealerrebate/controller/BaseController",
    "sap/ui/model/Filter",
    "sap/ui/model/FilterOperator"
], function (BaseController, Filter, FilterOperator) {
    "use strict";

    return BaseController.extend("dealerrebate.controller.SettlementsList", {

        onInit: function () {
            this._oTable = this.byId("settlementsTable");
            this.getOwnerComponent().getModel("ui").setProperty("/settlementFilter", "");
            this.getOwnerComponent().getRouter().getRoute("settlements").attachPatternMatched(this._onRouteMatched, this);
        },

        /** Apply a dashboard tile filter (if any) or reset to "all" on every navigation. */
        _onRouteMatched: function () {
            this.applyTileIntent("settlements", this._oTable,
                ["/settlementFilter"],
                { status: "/settlementFilter" },
                this._applyFilters.bind(this));
        },

        _applyFilters: function () {
            var sStatus = this.getOwnerComponent().getModel("ui").getProperty("/settlementFilter") || "";
            this.filterWhenReady(this._oTable, sStatus ? [new Filter("status", FilterOperator.EQ, sStatus)] : []);
        },

        onFilterChange: function () { this._applyFilters(); },

        onRefresh: function () { this.getODataModel().refresh(); this.toast("Data refreshed."); },

        onRowPress: function (oEvent) {
            var sClaimId = oEvent.getSource().getBindingContext().getProperty("claim_ID");
            this.getOwnerComponent().getRouter().navTo("claimDetail", { claimId: sClaimId });
        },

        onRetry: function (oEvent) {
            var sId = oEvent.getSource().getBindingContext().getProperty("ID");
            this.callAction("Settlements(" + sId + ")/RebateService.retrySettlement", {});
        }
    });
});
