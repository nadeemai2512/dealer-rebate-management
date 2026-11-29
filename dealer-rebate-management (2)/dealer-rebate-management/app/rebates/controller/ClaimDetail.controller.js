sap.ui.define([
    "dealerrebate/controller/BaseController",
    "sap/ui/model/Filter",
    "sap/ui/model/FilterOperator",
    "sap/m/Dialog",
    "sap/m/Input",
    "sap/m/TextArea",
    "sap/m/Label",
    "sap/m/Button",
    "sap/ui/layout/form/SimpleForm"
], function (BaseController, Filter, FilterOperator, Dialog, Input, TextArea, Label, Button, SimpleForm) {
    "use strict";

    return BaseController.extend("dealerrebate.controller.ClaimDetail", {

        onInit: function () {
            this._oPage = this.byId("page");
            this.getOwnerComponent().getRouter().getRoute("claimDetail").attachPatternMatched(this._onMatched, this);
        },

        _onMatched: function (oEvent) {
            this._sId = oEvent.getParameter("arguments").claimId;
            this._oPage.bindElement("/Claims(" + this._sId + ")?$expand=calculation,dealer,scheme,disputes,approvals&$select=ID,claimNo,status,claimAmount,approvedAmount,disputeFlag,dealerConfirmedOn,dealer/name,scheme/name,scheme/schemeNo,calculation/netEligibleLifting,calculation/achievedSlabNo,calculation/achievedRebatePct,calculation/baseRebate,calculation/fixedBonus,calculation/growthIncentive,calculation/earlyBirdBonus,calculation/penaltyDeduction,calculation/finalRebate,calculation/ID,disputes,approvals");
            var oSetTable = this.byId("settlementTable");
            this.filterWhenReady(oSetTable, [new Filter("claim_ID", FilterOperator.EQ, this._sId)]);
            this._checkSettlement();
        },

        _checkSettlement: function () {
            var that = this;
            fetch("/odata/v4/rebate/Settlements?$filter=claim_ID%20eq%20" + this._sId + "&$count=true&$select=ID",
                { headers: { "Accept": "application/json" } })
                .then(function (r) { return r.json(); })
                .then(function (d) {
                    that.getOwnerComponent().getModel("ui").setProperty("/noSettlement", !d.value || !d.value.length);
                });
        },

        onConfirm: function () {
            this.callAction("Claims(" + this._sId + ")/RebateService.confirmClaim", {},
                { confirm: "Confirm this rebate claim?" });
        },

        onDispute: function () {
            this.callAction("Claims(" + this._sId + ")/RebateService.raiseDispute",
                { disputeType: "OTHER", description: "Dispute raised from claim detail", disputedAmount: 0, invoiceNo: "", comments: "" });
            // For a richer dispute dialog, the ClaimsList controller has the full dialog.
            this.toast("Dispute submitted with default values. Use the Claims list for detailed dispute entry.");
        },

        onOpenStatement: function () {
            var sCalcId = this._oPage.getBindingContext().getProperty("calculation/ID");
            if (sCalcId) { this.getOwnerComponent().getRouter().navTo("rebateStatement", { calcId: sCalcId }); }
        },

        onApprove: function () { this._openApprovalDialog(true); },
        onReject: function () { this._openApprovalDialog(false); },

        _openApprovalDialog: function (bApprove) {
            var that = this;
            var fRole = new Input({ value: "Regional Sales Manager" });
            var fName = new Input({ placeholder: "Your name", value: "" });
            var fComments = new TextArea({ rows: 2, growing: true, width: "100%" });
            var oForm = new SimpleForm({
                editable: true, layout: "ResponsiveGridLayout",
                content: [
                    new Label({ text: "Approver Role" }), fRole,
                    new Label({ text: "Approver Name", required: true }), fName,
                    new Label({ text: "Comments" }), fComments
                ]
            });
            var oDialog = new Dialog({
                title: bApprove ? "Approve Claim" : "Reject Claim",
                content: [oForm],
                beginButton: new Button({
                    text: bApprove ? "Approve" : "Reject", type: bApprove ? "Accept" : "Reject",
                    press: function () {
                        if (!fName.getValue()) { that.toast("Approver name is mandatory."); return; }
                        var oPayload = {
                            approverRole: fRole.getValue(),
                            approverName: fName.getValue(),
                            comments: fComments.getValue()
                        };
                        oDialog.close();
                        that.callAction("Claims(" + that._sId + ")/RebateService." + (bApprove ? "approveClaim" : "rejectClaim"), oPayload);
                    }
                }),
                endButton: new Button({ text: "Cancel", press: function () { oDialog.close(); } }),
                afterClose: function () { oDialog.destroy(); }
            });
            this.getView().addDependent(oDialog);
            oDialog.open();
        },

        onRetrySettlement: function (oEvent) {
            var sId = oEvent.getSource().getBindingContext().getProperty("ID");
            this.callAction("Settlements(" + sId + ")/RebateService.retrySettlement", {},
                { success: function () { /* toast handled by default */ } });
        },

        onNavBack: function () { this.getOwnerComponent().getRouter().navTo("claims"); }
    });
});
