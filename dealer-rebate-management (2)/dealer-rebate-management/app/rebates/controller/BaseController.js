sap.ui.define([
    "sap/ui/core/mvc/Controller",
    "sap/m/MessageToast",
    "sap/m/MessageBox",
    "sap/ui/model/json/JSONModel",
    "sap/ui/model/Filter",
    "sap/ui/model/FilterOperator",
    "dealerrebate/model/models",
    "dealerrebate/model/formatter"
], function (Controller, MessageToast, MessageBox, JSONModel, Filter, FilterOperator, models, formatter) {
    "use strict";

    return Controller.extend("dealerrebate.controller.BaseController", {

        formatter: formatter,

        /**
         * Convenience getter for the i18n resource bundle.
         */
        getResourceBundle: function () {
            return this.getOwnerComponent().getModel("i18n").getResourceBundle();
        },

        /** The main OData V4 model. */
        getODataModel: function () {
            return this.getOwnerComponent().getModel();
        },

        /**
         * Apply a filter to a table/list binding safely. OData V4 list bindings
         * are created asynchronously, so getBinding("items") may return undefined
         * during onInit / route-matched (before the view has rendered) — calling
         * .filter() then crashes the view's init and the route never displays.
         * Polls until the binding is ready (up to ~1s), then applies the filter.
         */
        filterWhenReady: function (oControl, aFilters, sAggregation) {
            var sAgg = sAggregation || "items";
            var apply = function () {
                var oBinding = oControl && oControl.getBinding && oControl.getBinding(sAgg);
                if (oBinding) {
                    oBinding.filter(aFilters);
                    return true;
                }
                return false;
            };
            if (apply()) { return; }
            var n = 0;
            var id = setInterval(function () {
                if (apply() || ++n > 20) { clearInterval(id); }
            }, 50);
        },

        /** Generic nav back. */
        onNavBack: function () {
            window.history.go(-1);
        },

        /* ===================================================================
         *  Dashboard KPI tile click -> navigate + auto-filter
         * ===================================================================
         * Tiles carry customData (navRoute / navField / navValues / navMode /
         * navLabel). The dashboard controller calls wireKpiTiles() in onInit;
         * VBox is not natively pressable, so we attach an onclick delegate.
         * The filter intent is carried in the shared "navIntent" model and
         * consumed by the target list's route-matched handler (applyTileIntent).
         */

        /** Make every KPI tile in rows kpiRow1..kpiRow4 clickable. */
        wireKpiTiles: function () {
            var that = this;
            ["kpiRow1", "kpiRow2", "kpiRow3", "kpiRow4"].forEach(function (sId) {
                var oRow = that.byId(sId);
                if (!oRow || !oRow.getItems) { return; }
                oRow.getItems().forEach(function (oTile) {
                    if (!oTile || !oTile.data || !oTile.data("navRoute")) { return; }
                    oTile.addStyleClass("drKpiClickable");
                    oTile.addEventDelegate({
                        onclick: function () { that._onKpiClick(oTile); }
                    });
                });
            });
        },

        /** Read a tile's customData and navigate with the resolved filter. */
        _onKpiClick: function (oTile) {
            var sRoute = oTile.data("navRoute");
            if (!sRoute) { return; }
            var sField = oTile.data("navField");
            var sValues = oTile.data("navValues");
            var sMode = oTile.data("navMode");
            var sLabel = oTile.data("navLabel") || "";
            var aFilters = [];
            if (sField && sValues) {
                aFilters.push({
                    field: sField,
                    values: sValues.split(",").map(function (v) { return v.trim(); }).filter(Boolean),
                    mode: (sMode === "nin") ? "nin" : "in"
                });
            }
            this.navWithFilter(sRoute, aFilters, sLabel);
        },

        /**
         * Store a filter intent on the shared navIntent model, then navigate.
         * aFilters: [{ field, values:[...], mode:"in"|"nin" }] (in = EQ any,
         * nin = NE all). Empty array => show all records.
         */
        navWithFilter: function (sRoute, aFilters, sLabel) {
            this.getOwnerComponent().getModel("navIntent").setData({
                active: true, route: sRoute,
                filters: aFilters || [], label: sLabel || ""
            });
            this.getOwnerComponent().getRouter().navTo(sRoute);
        },

        /** Pop and return the pending intent for a route, or null. */
        consumeNavIntent: function (sRoute) {
            var oM = this.getOwnerComponent().getModel("navIntent");
            var d = oM && oM.getData();
            if (d && d.active && d.route === sRoute) {
                oM.setData({ active: false, route: "", filters: [], label: "" });
                return { filters: d.filters, label: d.label };
            }
            return null;
        },

        /** Build OData V4 Filter[] from an intent's filter descriptors. */
        buildIntentFilters: function (oIntent) {
            if (!oIntent || !oIntent.filters) { return []; }
            var aOut = [];
            oIntent.filters.forEach(function (t) {
                if (!t.field || !t.values || !t.values.length) { return; }
                var bNin = (t.mode === "nin");
                var aVals = t.values.map(function (v) {
                    return new Filter(t.field, bNin ? FilterOperator.NE : FilterOperator.EQ, v);
                });
                aOut.push(aVals.length === 1 ? aVals[0] : new Filter({ filters: aVals, and: bNin }));
            });
            return aOut;
        },

        /**
         * Route-matched handler for list pages.
         * Resets the listed UI filter properties, then either:
         *  - applies a single-value tile filter through the UI model (+fnDefault
         *    so the filter Select reflects it), or
         *  - applies a multi-value / not-in tile filter directly to the binding,
         *    or
         *  - runs fnDefault (manual filters reset => "all", or the page default).
         * @param {string} sRoute       route name
         * @param {object} oTable       table control
         * @param {string[]} aResetProps UI model paths to clear on every match
         * @param {object} mFieldToProp  OData field -> UI property (single-value)
         * @param {function} fnDefault   called when no tile filter applies
         */
        applyTileIntent: function (sRoute, oTable, aResetProps, mFieldToProp, fnDefault) {
            var oIntent = this.consumeNavIntent(sRoute);
            var oUi = this.getOwnerComponent().getModel("ui");
            (aResetProps || []).forEach(function (p) { oUi.setProperty(p, ""); });
            if (oIntent && oIntent.filters && oIntent.filters.length) {
                var bAllSingle = oIntent.filters.every(function (t) {
                    return t.mode !== "nin" && t.values.length === 1 && mFieldToProp && mFieldToProp[t.field];
                });
                if (bAllSingle) {
                    oIntent.filters.forEach(function (t) {
                        if (mFieldToProp[t.field]) { oUi.setProperty(mFieldToProp[t.field], t.values[0]); }
                    });
                    if (fnDefault) { fnDefault.call(this); }
                } else {
                    this.filterWhenReady(oTable, this.buildIntentFilters(oIntent));
                }
            } else if (fnDefault) {
                fnDefault.call(this);
            } else {
                this.filterWhenReady(oTable, []);
            }
            if (oIntent && oIntent.label) { this.toast("Showing: " + oIntent.label); }
        },

        /**
         * Invoke an OData V4 bound/unbound action via the shared helper,
         * then refresh the model and surface a success/error message.
         *
         * @param {string} sOp  operation path, e.g. "Schemes(uuid)/RebateService.publishScheme"
         * @param {object} oPayload
         * @param {object} mOpts { success, error, confirm, refresh }
         */
        callAction: function (sOp, oPayload, mOpts) {
            var that = this;
            mOpts = mOpts || {};
            var fnRun = function () {
                that._setBusy(true);
                models.callAction(sOp, oPayload).then(function (oResult) {
                    that._setBusy(false);
                    if (mOpts.success) { mOpts.success(oResult); }
                    else { MessageToast.show("Action completed."); }
                    if (mOpts.refresh !== false) { that.getODataModel().refresh(); }
                    if (typeof that.onDataChanged === "function") { that.onDataChanged(); }
                }).catch(function (oErr) {
                    that._setBusy(false);
                    var sMsg = (oErr && oErr.message) || "Action failed.";
                    if (mOpts.error) { mOpts.error(oErr); }
                    else { MessageBox.error(sMsg); }
                });
            };
            if (mOpts.confirm) {
                MessageBox.confirm(mOpts.confirm, {
                    title: "Confirm",
                    onClose: function (sAction) {
                        if (sAction === MessageBox.Action.OK) { fnRun(); }
                    }
                });
            } else {
                fnRun();
            }
        },

        /**
         * Load a dashboard KPI from the backend into the kpi model.
         */
        loadKPI: function (sType, sScope) {
            var oComp = this.getOwnerComponent();
            var that = this;
            return oComp.loadDashboardKPI(sType, sScope).then(function (oKpi) {
                oComp.getModel("kpi").setData(oKpi);
                return oKpi;
            }).catch(function (oErr) {
                // keep zeros rather than crashing the dashboard
                oComp.getModel("kpi").setData(models.blankKPI());
                return models.blankKPI();
            });
        },

        /** Show a transient toast. */
        toast: function (sMsg) { MessageToast.show(sMsg); },

        /** Show an error dialog. */
        error: function (sMsg) { MessageBox.error(sMsg); },

        _setBusy: function (bBusy) {
            var oUi = this.getOwnerComponent().getModel("ui");
            if (oUi) { oUi.setProperty("/busy", bBusy); }
            var oView = this.getView();
            if (oView) { oView.setBusy(bBusy); }
        }
    });
});
