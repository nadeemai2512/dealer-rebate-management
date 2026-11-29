sap.ui.define([
    "dealerrebate/controller/BaseController",
    "sap/ui/model/Filter",
    "sap/ui/model/FilterOperator",
    "sap/ui/model/json/JSONModel"
], function (BaseController, Filter, FilterOperator, JSONModel) {
    "use strict";

    return BaseController.extend("dealerrebate.controller.DealerDashboard", {

        onInit: function () {
            this._oPage = this.byId("page");
            this.getView().setModel(new JSONModel({ dealers: [] }), "allDealers");
            this.getOwnerComponent().getRouter().getRoute("dealerDashboard").attachPatternMatched(this._onMatched, this);
            this.wireKpiTiles();
            this._loadAllDealers();
        },

        _loadAllDealers: function () {
            var that = this;
            fetch("/odata/v4/rebate/Dealers?$filter=isActive%20eq%20true&$select=ID,name,tier", { headers: { "Accept": "application/json" } })
                .then(function (r) { return r.json(); })
                .then(function (d) {
                    that.getView().getModel("allDealers").setData({ dealers: d.value || [] });
                    var oSel = that.byId("dealerSelect");
                    oSel.bindAggregation("items", "allDealers>/dealers", function (id, ctx) {
                        return new sap.ui.core.Item({ key: ctx.getProperty("ID"), text: ctx.getProperty("name") + " (" + ctx.getProperty("tier") + ")" });
                    });
                });
        },

        _onMatched: function (oEvent) {
            this._sId = oEvent.getParameter("arguments").dealerId;
            this.byId("dealerSelect").setSelectedKey(this._sId);
            // filter enrollments for this dealer
            var oBox = this.byId("progressBox");
            this.filterWhenReady(oBox, [new Filter("dealer_ID", FilterOperator.EQ, this._sId)]);
            // also filter by enrolled status
            this.filterWhenReady(oBox, [new Filter({ filters: [
                new Filter("dealer_ID", FilterOperator.EQ, this._sId),
                new Filter("status", FilterOperator.EQ, "ENROLLED")
            ], and: true })]);
            this.loadKPI("DEALER", this._sId);
        },

        onDealerChange: function (oEvent) {
            var sId = oEvent.getParameter("selectedItem").getKey();
            this.getOwnerComponent().getRouter().navTo("dealerDashboard", { dealerId: sId });
        },

        onRefresh: function () { this.loadKPI("DEALER", this._sId); this.byId("progressBox").getBinding("items").refresh(); },
        onNavBack: function () { this.getOwnerComponent().getRouter().navTo("dealerPortal"); },

        onDataChanged: function () { this.loadKPI("DEALER", this._sId); }
    });
});
