sap.ui.define([
    "dealerrebate/controller/BaseController",
    "sap/ui/model/Filter",
    "sap/ui/model/FilterOperator",
    "sap/m/MessageBox"
], function (BaseController, Filter, FilterOperator, MessageBox) {
    "use strict";

    return BaseController.extend("dealerrebate.controller.SchemesList", {

        onInit: function () {
            this._oTable = this.byId("schemesTable");
            this.getOwnerComponent().getRouter().getRoute("schemes").attachPatternMatched(this._onRouteMatched, this);
        },

        /** Apply a dashboard tile filter (if any) or reset to "all" on every navigation. */
        _onRouteMatched: function () {
            this.applyTileIntent("schemes", this._oTable,
                ["/search", "/statusFilter", "/regionFilter", "/typeFilter"],
                { status: "/statusFilter", region: "/regionFilter", type: "/typeFilter" },
                this._applyFilters.bind(this));
        },

        /* ---- Lifecycle action visibility (formatters bound in XML) ---- */
        canSubmit:   function (s) { return s === "DRAFT" || s === "REJECTED"; },
        canApprove:  function (s) { return s === "UNDER_APPROVAL"; },
        canPublish:  function (s) { return s === "APPROVED"; },
        canClose:    function (s) { return s === "ACTIVE"; },
        canCalculate:function (s) { return s === "ACTIVE" || s === "CLOSED"; },
        /* A scheme may only be deleted before it enters the live lifecycle
         * (DRAFT or REJECTED). Active/published/closed schemes are not
         * deletable to preserve rebate history and audit traceability. */
        canDelete:   function (s) { return s === "DRAFT" || s === "REJECTED"; },

        /* ---- Search + filters ---- */
        onSearch: function (oEvent) {
            var sQuery = oEvent.getParameter("newValue");
            this.getOwnerComponent().getModel("ui").setProperty("/search", sQuery);
            this._applyFilters();
        },

        onFilterChange: function () { this._applyFilters(); },

        _applyFilters: function () {
            var oUi = this.getOwnerComponent().getModel("ui");
            var sQuery = (oUi.getProperty("/search") || "").trim();
            var sStatus = oUi.getProperty("/statusFilter") || "";
            var sRegion = oUi.getProperty("/regionFilter") || "";
            var sType = oUi.getProperty("/typeFilter") || "";
            var aFilters = [];
            if (sQuery) {
                aFilters.push(new Filter({ filters: [
                    new Filter("name", FilterOperator.Contains, sQuery),
                    new Filter("schemeNo", FilterOperator.Contains, sQuery)
                ], and: false }));
            }
            if (sStatus) { aFilters.push(new Filter("status", FilterOperator.EQ, sStatus)); }
            if (sRegion) { aFilters.push(new Filter("region", FilterOperator.EQ, sRegion)); }
            if (sType)   { aFilters.push(new Filter("type", FilterOperator.EQ, sType)); }
            this.filterWhenReady(this._oTable, aFilters);
        },

        onRefresh: function () { this.getODataModel().refresh(); this.toast("Data refreshed."); },
        onCreate: function () { this.getOwnerComponent().getRouter().navTo("schemeCreate"); },
        onRowPress: function (oEvent) {
            var sId = oEvent.getSource().getBindingContext().getProperty("ID");
            this.getOwnerComponent().getRouter().navTo("schemeDetail", { schemeId: sId });
        },

        /* ---- Lifecycle action handlers ---- */
        _actionPath: function (oEvent, sAction) {
            var sId = oEvent.getSource().getBindingContext().getProperty("ID");
            return "Schemes(" + sId + ")/RebateService." + sAction;
        },

        onSubmit:    function (oEvent) { this.callAction(this._actionPath(oEvent, "submitScheme"), {}); },
        onApprove:   function (oEvent) { this.callAction(this._actionPath(oEvent, "approveScheme"), {}); },
        onPublish:   function (oEvent) { this.callAction(this._actionPath(oEvent, "publishScheme"), {}); },
        onClose:     function (oEvent) { this.callAction(this._actionPath(oEvent, "closeScheme"),
            {}, { confirm: "Close this scheme? Eligible sales will stop being accepted." }); },
        onCalculate: function (oEvent) { this.callAction(this._actionPath(oEvent, "calculateSchemeRebates"),
            {}, { confirm: "Run period-end rebate calculation for all enrollments? Claims will be generated." }); },

        /** Delete a DRAFT/REJECTED scheme after confirmation. Removes the row
         * only after the backend confirms, then refreshes the table + KPIs. */
        onDelete: function (oEvent) {
            var oCtx = oEvent.getSource().getBindingContext();
            var sId = oCtx.getProperty("ID");
            var sName = oCtx.getProperty("name");
            var that = this;
            MessageBox.confirm("Delete scheme '" + sName + "'? This cannot be undone.", {
                title: "Delete Scheme",
                onClose: function (sAction) {
                    if (sAction !== MessageBox.Action.OK) { return; }
                    that._setBusy(true);
                    fetch("/odata/v4/rebate/Schemes(" + sId + ")", { method: "DELETE" })
                        .then(function (r) {
                            if (r.ok || r.status === 204) { return null; }
                            // Surface the backend's specific rejection (e.g. the
                            // before-DELETE guard: "only DRAFT/REJECTED schemes are deletable").
                            return r.json().then(function (e) {
                                throw new Error((e && e.error && e.error.message) || ("Delete failed (HTTP " + r.status + ")"));
                            });
                        })
                        .then(function () {
                            that._setBusy(false);
                            that.toast("Scheme deleted.");
                            that.getODataModel().refresh();
                            if (typeof that.onDataChanged === "function") { that.onDataChanged(); }
                        })
                        .catch(function (e) {
                            that._setBusy(false);
                            that.error("Delete failed: " + (e.message || e));
                        });
                }
            });
        },

        onReject: function (oEvent) {
            var sPath = this._actionPath(oEvent, "rejectScheme");
            var that = this;
            MessageBox.prompt("Enter rejection reason:", {
                title: "Reject Scheme",
                onClose: function (sAction, sValue) {
                    if (sAction === MessageBox.Action.OK) {
                        that.callAction(sPath, { comment: sValue || "Rejected by approver" });
                    }
                }
            });
        }
    });
});
