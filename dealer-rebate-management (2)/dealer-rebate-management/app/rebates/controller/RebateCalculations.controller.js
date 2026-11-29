sap.ui.define([
    "dealerrebate/controller/BaseController",
    "sap/ui/model/Filter",
    "sap/ui/model/FilterOperator"
], function (BaseController, Filter, FilterOperator) {
    "use strict";

    return BaseController.extend("dealerrebate.controller.RebateCalculations", {

        onInit: function () {
            this._oTable = this.byId("calcTable");
            this.getOwnerComponent().getModel("ui").setProperty("/calcSearch", "");
            this.getOwnerComponent().getRouter().getRoute("rebateCalculations").attachPatternMatched(this._onRouteMatched, this);
        },

        /** Apply a dashboard tile filter (if any) or reset to "all" on every navigation. */
        _onRouteMatched: function () {
            this.applyTileIntent("rebateCalculations", this._oTable,
                ["/calcSearch"], {}, this._applyFilters.bind(this));
        },

        _applyFilters: function () {
            var sQ = (this.getOwnerComponent().getModel("ui").getProperty("/calcSearch") || "").trim();
            if (!sQ) { this.filterWhenReady(this._oTable, []); return; }
            this.filterWhenReady(this._oTable, [new Filter({
                filters: [
                    new Filter("dealer/name", FilterOperator.Contains, sQ),
                    new Filter("scheme/name", FilterOperator.Contains, sQ)
                ], and: false
            })]);
        },

        onSearch: function (oEvent) {
            this.getOwnerComponent().getModel("ui").setProperty("/calcSearch", oEvent.getParameter("newValue"));
            this._applyFilters();
        },

        onRefresh: function () { this.getODataModel().refresh(); this.toast("Data refreshed."); },

        onRowPress: function (oEvent) {
            var sId = oEvent.getSource().getBindingContext().getProperty("ID");
            this.getOwnerComponent().getRouter().navTo("rebateStatement", { calcId: sId });
        }
    });
});
