sap.ui.define([
    "dealerrebate/controller/BaseController",
    "sap/ui/model/json/JSONModel"
], function (BaseController, JSONModel) {
    "use strict";

    return BaseController.extend("dealerrebate.controller.SchemeManagerDashboard", {

        onInit: function () {
            this.getView().setModel(new JSONModel({ rows: [] }), "chart");
            // Configure the VizFrame in JS (literal-object bindings are not valid
            // in XML attributes and can crash view rendering).
            var oViz = this.byId("rebateChart");
            if (oViz) {
                oViz.setVizProperties({
                    title: { visible: false },
                    legend: { visible: false },
                    plotArea: { dataLabel: { visible: true } }
                });
                oViz.setUiConfig({ applicationSet: { colorSet: "Fiori" } });
            }
            this._load();
            // Make the KPI tiles clickable (navigation + auto-filter).
            this.wireKpiTiles();
            // refresh KPI when the user returns to this dashboard
            this.getOwnerComponent().getRouter().getRoute("schemeManagerDashboard").attachPatternMatched(this._load, this);
        },

        _load: function () {
            this.loadKPI("SCHEME_MANAGER", "ALL");
            this._loadChart();
        },

        /** Build the projected-rebate chart from the Schemes set. */
        _loadChart: function () {
            var oChart = this.getView().getModel("chart");
            // OData V4 has no .read(); use fetch with $orderby/$top/$select.
            fetch("/odata/v4/rebate/Schemes?$orderby=totalProjectedRebate%20desc&$top=8&$select=name,totalProjectedRebate",
                { headers: { "Accept": "application/json" } })
                .then(function (r) { return r.json(); })
                .then(function (d) {
                    var aRows = (d && d.value || []).map(function (s) {
                        return { name: s.name, projectedRebate: Number(s.totalProjectedRebate) || 0 };
                    });
                    oChart.setData({ rows: aRows });
                })
                .catch(function () { oChart.setData({ rows: [] }); });
        },

        onDataChanged: function () { this._load(); },

        onRefresh: function () { this._load(); this.getODataModel().refresh(); this.toast("Data refreshed."); },

        onNewScheme: function () { this.getOwnerComponent().getRouter().navTo("schemeCreate"); },
        onNavSchemes: function () { this.getOwnerComponent().getRouter().navTo("schemes"); },
        onSchemePress: function (oEvent) {
            var sId = this._getRowId(oEvent);
            if (sId) { this.getOwnerComponent().getRouter().navTo("schemeDetail", { schemeId: sId }); }
        },

        _getRowId: function (oEvent) {
            var oItem = oEvent.getSource();
            var oCtx = oItem.getBindingContext();
            return oCtx ? oCtx.getProperty("ID") : null;
        }
    });
});
