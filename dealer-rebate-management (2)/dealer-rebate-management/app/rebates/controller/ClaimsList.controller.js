sap.ui.define([
    "dealerrebate/controller/BaseController",
    "sap/ui/model/Filter",
    "sap/ui/model/FilterOperator",
    "sap/m/MessageBox",
    "sap/m/Dialog",
    "sap/m/Select",
    "sap/m/Input",
    "sap/m/TextArea",
    "sap/m/Label",
    "sap/m/Button",
    "sap/ui/core/Item",
    "sap/ui/layout/form/SimpleForm"
], function (BaseController, Filter, FilterOperator, MessageBox, Dialog, Select, Input, TextArea, Label, Button, Item, SimpleForm) {
    "use strict";

    return BaseController.extend("dealerrebate.controller.ClaimsList", {

        onInit: function () {
            this._oTable = this.byId("claimsTable");
            this.getOwnerComponent().getModel("ui").setProperty("/claimSearch", "");
            this.getOwnerComponent().getModel("ui").setProperty("/claimStatusFilter", "");
            this.getOwnerComponent().getRouter().getRoute("claims").attachPatternMatched(this._onRouteMatched, this);
        },

        /** Apply a dashboard tile filter (if any) or reset to "all" on every navigation. */
        _onRouteMatched: function () {
            this.applyTileIntent("claims", this._oTable,
                ["/claimSearch", "/claimStatusFilter"],
                { status: "/claimStatusFilter" },
                this._applyFilters.bind(this));
        },

        onSearch: function (oEvent) {
            var sQ = (oEvent.getParameter("newValue") || "").trim();
            this.getOwnerComponent().getModel("ui").setProperty("/claimSearch", sQ);
            this._applyFilters();
        },
        onFilterChange: function () { this._applyFilters(); },

        _applyFilters: function () {
            var oUi = this.getOwnerComponent().getModel("ui");
            var sQ = (oUi.getProperty("/claimSearch") || "").trim();
            var sStatus = oUi.getProperty("/claimStatusFilter") || "";
            var aF = [];
            if (sQ) {
                aF.push(new Filter({ filters: [
                    new Filter("claimNo", FilterOperator.Contains, sQ),
                    new Filter("dealer/name", FilterOperator.Contains, sQ)
                ], and: false }));
            }
            if (sStatus) { aF.push(new Filter("status", FilterOperator.EQ, sStatus)); }
            this.filterWhenReady(this._oTable, aF);
        },

        onRefresh: function () { this.getODataModel().refresh(); this.toast("Data refreshed."); },

        onRowPress: function (oEvent) {
            var sId = oEvent.getSource().getBindingContext().getProperty("ID");
            this.getOwnerComponent().getRouter().navTo("claimDetail", { claimId: sId });
        },

        _ctxId: function (oEvent) { return oEvent.getSource().getBindingContext().getProperty("ID"); },

        onConfirm: function (oEvent) {
            var sId = this._ctxId(oEvent);
            this.callAction("Claims(" + sId + ")/RebateService.confirmClaim", {},
                { confirm: "Confirm this rebate claim? It will be routed for approval / settlement." });
        },

        onDispute: function (oEvent) {
            this._sDisputeId = this._ctxId(oEvent);
            this._openDisputeDialog();
        },

        _openDisputeDialog: function () {
            var that = this;
            var oUi = this.getOwnerComponent().getModel("ui");
            var fType = new Select({ width: "100%" });
            oUi.getProperty("/disputeTypes").forEach(function (t) {
                fType.addItem(new Item({ key: t, text: t.replace(/_/g, " ") }));
            });
            var fDesc = new TextArea({ rows: 3, growing: true, width: "100%" });
            var fAmt = new Input({ type: "Number", value: "0" });
            var fInv = new Input();
            var fComments = new TextArea({ rows: 2, growing: true, width: "100%" });

            var oForm = new SimpleForm({
                editable: true, layout: "ResponsiveGridLayout",
                content: [
                    new Label({ text: "Dispute Type", required: true }), fType,
                    new Label({ text: "Description", required: true }), fDesc,
                    new Label({ text: "Disputed Amount" }), fAmt,
                    new Label({ text: "Invoice Number" }), fInv,
                    new Label({ text: "Comments" }), fComments
                ]
            });

            var oDialog = new Dialog({
                title: "Raise Dispute",
                content: [oForm],
                beginButton: new Button({
                    text: "Submit Dispute", type: "Emphasized",
                    press: function () {
                        if (!fDesc.getValue()) { that.toast("Description is mandatory."); return; }
                        var oPayload = {
                            disputeType: fType.getSelectedKey() || "OTHER",
                            description: fDesc.getValue(),
                            disputedAmount: Number(fAmt.getValue()) || 0,
                            invoiceNo: fInv.getValue(),
                            comments: fComments.getValue()
                        };
                        oDialog.close();
                        that.callAction("Claims(" + that._sDisputeId + ")/RebateService.raiseDispute", oPayload);
                    }
                }),
                endButton: new Button({ text: "Cancel", press: function () { oDialog.close(); } }),
                afterClose: function () { oDialog.destroy(); }
            });
            this.getView().addDependent(oDialog);
            oDialog.open();
        }
    });
});
