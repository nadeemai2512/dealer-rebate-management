sap.ui.define([
    "dealerrebate/controller/BaseController",
    "sap/ui/model/Filter",
    "sap/ui/model/FilterOperator"
], function (BaseController, Filter, FilterOperator) {
    "use strict";

    return BaseController.extend("dealerrebate.controller.FinanceDashboard", {

        onInit: function () {
            this._oClaims = this.byId("financeClaimsTable");
            this._oSettle = this.byId("settlementsTable");
            // claims awaiting finance action: under review or settlement pending
            this.filterWhenReady(this._oClaims, [new Filter({
                filters: [
                    new Filter("status", FilterOperator.EQ, "UNDER_REVIEW"),
                    new Filter("status", FilterOperator.EQ, "SETTLEMENT_PENDING"),
                    new Filter("status", FilterOperator.EQ, "APPROVED")
                ], and: false
            })]);
            this.getOwnerComponent().getRouter().getRoute("financeDashboard").attachPatternMatched(this._load, this);
            this.wireKpiTiles();
            this._load();
        },

        _load: function () { this.loadKPI("FINANCE", "ALL"); },
        onRefresh: function () { this._load(); this.getODataModel().refresh(); this.toast("Data refreshed."); },
        onDataChanged: function () { this._load(); },

        onClaimPress: function (oEvent) {
            var sId = oEvent.getSource().getBindingContext().getProperty("ID");
            this.getOwnerComponent().getRouter().navTo("claimDetail", { claimId: sId });
        },
        onSettlementPress: function (oEvent) {
            var sId = oEvent.getSource().getBindingContext().getProperty("claim_ID");
            this.getOwnerComponent().getRouter().navTo("claimDetail", { claimId: sId });
        }
    });
});
