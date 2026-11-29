sap.ui.define([
    "dealerrebate/controller/BaseController",
    "sap/ui/model/Filter",
    "sap/ui/model/FilterOperator"
], function (BaseController, Filter, FilterOperator) {
    "use strict";

    return BaseController.extend("dealerrebate.controller.RegionalManagerDashboard", {

        onInit: function () {
            this.getOwnerComponent().getModel("ui").setProperty("/rmRegion", "ALL");
            this._oDealers = this.byId("dealersTable");
            this._oApprovals = this.byId("approvalsTable");
            // only pending approvals
            this.filterWhenReady(this._oApprovals, [new Filter("decision", FilterOperator.EQ, "PENDING")]);
            this.getOwnerComponent().getRouter().getRoute("regionalDashboard").attachPatternMatched(this._load, this);
            this.wireKpiTiles();
            this._load();
        },

        _load: function () {
            var sRegion = this.getOwnerComponent().getModel("ui").getProperty("/rmRegion") || "ALL";
            this.loadKPI("REGIONAL", sRegion);
            if (sRegion && sRegion !== "ALL") {
                this.filterWhenReady(this._oDealers, [new Filter("region", FilterOperator.EQ, sRegion)]);
            } else {
                this.filterWhenReady(this._oDealers, []);
            }
        },

        onRegionChange: function () { this._load(); },
        onRefresh: function () { this._load(); this.getODataModel().refresh(); this.toast("Data refreshed."); },
        onDataChanged: function () { this._load(); },

        onDealerPress: function (oEvent) {
            var sId = oEvent.getSource().getBindingContext().getProperty("ID");
            this.getOwnerComponent().getRouter().navTo("dealerDetail", { dealerId: sId });
        },
        onApprovalPress: function (oEvent) {
            var sId = oEvent.getSource().getBindingContext().getProperty("claim_ID");
            this.getOwnerComponent().getRouter().navTo("claimDetail", { claimId: sId });
        }
    });
});
