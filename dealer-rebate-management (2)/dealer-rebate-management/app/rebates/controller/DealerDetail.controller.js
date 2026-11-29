sap.ui.define([
    "dealerrebate/controller/BaseController",
    "sap/ui/model/Filter",
    "sap/ui/model/FilterOperator"
], function (BaseController, Filter, FilterOperator) {
    "use strict";

    return BaseController.extend("dealerrebate.controller.DealerDetail", {

        onInit: function () {
            this._oPage = this.byId("page");
            this.getOwnerComponent().getRouter().getRoute("dealerDetail").attachPatternMatched(this._onMatched, this);
        },

        _onMatched: function (oEvent) {
            this._sId = oEvent.getParameter("arguments").dealerId;
            this._oPage.bindElement("/Dealers(" + this._sId + ")");
            this.byId(this.filterWhenReady("enrollTable"), [new Filter("dealer_ID", FilterOperator.EQ, this._sId)]);
            this.byId(this.filterWhenReady("claimsTable"), [new Filter("dealer_ID", FilterOperator.EQ, this._sId)]);
            this.byId(this.filterWhenReady("salesTable"), [new Filter("dealer_ID", FilterOperator.EQ, this._sId)]);
        },

        onEnrollmentPress: function (oEvent) {
            var sScheme = oEvent.getSource().getBindingContext().getProperty("scheme_ID");
            this.getOwnerComponent().getRouter().navTo("schemeDetail", { schemeId: sScheme });
        },

        onClaimPress: function (oEvent) {
            var sId = oEvent.getSource().getBindingContext().getProperty("ID");
            this.getOwnerComponent().getRouter().navTo("claimDetail", { claimId: sId });
        },

        onOpenDashboard: function () {
            this.getOwnerComponent().getRouter().navTo("dealerDashboard", { dealerId: this._sId });
        },

        onNavBack: function () { this.getOwnerComponent().getRouter().navTo("dealers"); }
    });
});
