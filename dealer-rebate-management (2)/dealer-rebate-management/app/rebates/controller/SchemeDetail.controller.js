sap.ui.define([
    "dealerrebate/controller/BaseController",
    "sap/ui/model/Filter",
    "sap/ui/model/FilterOperator",
    "sap/ui/model/json/JSONModel",
    "sap/m/MessageBox",
    "sap/m/Dialog",
    "sap/m/Select",
    "sap/ui/core/Item",
    "sap/m/CheckBox",
    "sap/m/Text",
    "sap/m/Button"
], function (BaseController, Filter, FilterOperator, JSONModel, MessageBox, Dialog, Select, Item, CheckBox, Text, Button) {
    "use strict";

    return BaseController.extend("dealerrebate.controller.SchemeDetail", {

        onInit: function () {
            this._oPage = this.byId("page");
            this._oRouter = this.getOwnerComponent().getRouter();
            this._oRouter.getRoute("schemeDetail").attachPatternMatched(this._onMatched, this);
            // cache of dealers for the enroll dialog
            this.getView().setModel(new JSONModel({ dealers: [] }), "dealerList");
        },

        _onMatched: function (oEvent) {
            this._sId = oEvent.getParameter("arguments").schemeId;
            this._oPage.bindElement("/Schemes(" + this._sId + ")");
            // filter related tables by scheme
            var oEnr = this.byId("enrollmentsTable").getBinding("items");
            if (oEnr) { oEnr.filter([new Filter("scheme_ID", FilterOperator.EQ, this._sId)]); }
            var oSales = this.byId("salesTable").getBinding("items");
            if (oSales) { oSales.filter([new Filter("scheme_ID", FilterOperator.EQ, this._sId)]); }
        },

        /* ---- Lifecycle action visibility ---- */
        canSubmit:    function (s) { return s === "DRAFT" || s === "REJECTED"; },
        canApprove:   function (s) { return s === "UNDER_APPROVAL"; },
        canPublish:   function (s) { return s === "APPROVED"; },
        canClose:     function (s) { return s === "ACTIVE"; },
        canCalculate: function (s) { return s === "ACTIVE" || s === "CLOSED"; },

        _op: function (sAction) { return "Schemes(" + this._sId + ")/RebateService." + sAction; },

        onSubmit: function () { this.callAction(this._op("submitScheme"), {}); },
        onApprove: function () { this.callAction(this._op("approveScheme"), {}); },
        onPublish: function () { this.callAction(this._op("publishScheme"), {}); },
        onClose: function () { this.callAction(this._op("closeScheme"), {}, { confirm: "Close this scheme?" }); },
        onCalculate: function () { this.callAction(this._op("calculateSchemeRebates"), {},
            { confirm: "Run period-end rebate calculation? Claims will be generated for all enrollments." }); },

        onReject: function () {
            var that = this;
            MessageBox.prompt("Enter rejection reason:", {
                title: "Reject Scheme",
                onClose: function (sAction, sValue) {
                    if (sAction === MessageBox.Action.OK) {
                        that.callAction(that._op("rejectScheme"), { comment: sValue || "Rejected" });
                    }
                }
            });
        },

        onEdit: function () {
            this._oRouter.navTo("schemeEdit", { schemeId: this._sId });
        },

        onDelete: function () {
            var that = this;
            MessageBox.confirm("Delete this scheme and all its slabs? This cannot be undone.", {
                title: "Delete Scheme",
                onClose: function (sAction) {
                    if (sAction !== MessageBox.Action.OK) { return; }
                    that._setBusy(true);
                    fetch("/odata/v4/rebate/Schemes(" + that._sId + ")", { method: "DELETE" })
                        .then(function (r) {
                            if (!r.ok && r.status !== 204) throw new Error("Delete failed");
                            that._setBusy(false);
                            that.toast("Scheme deleted.");
                            that.getODataModel().refresh();
                            that._oRouter.navTo("schemes");
                        }).catch(function (oErr) {
                            that._setBusy(false);
                            that.error("Delete failed: " + (oErr.message || oErr));
                        });
                }
            });
        },

        onEnrollmentPress: function (oEvent) {
            var sDealer = oEvent.getSource().getBindingContext().getProperty("dealer_ID");
            this.getOwnerComponent().getRouter().navTo("dealerDetail", { dealerId: sDealer });
        },

        onNavSales: function () { this.getOwnerComponent().getRouter().navTo("sales"); },
        onNavBack: function () { this.getOwnerComponent().getRouter().navTo("schemes"); },

        /* ---- Enroll dealer dialog ---- */
        onEnrollDealer: function () {
            var that = this;
            var oListModel = this.getView().getModel("dealerList");
            this._setBusy(true);
            fetch("/odata/v4/rebate/Dealers?$filter=isActive%20eq%20true&$select=ID,name,tier,region,dealerCode,historicalSales",
                { headers: { "Accept": "application/json" } })
                .then(function (r) { return r.json(); })
                .then(function (d) {
                    oListModel.setData({ dealers: d.value || [] });
                    that._setBusy(false);
                    that._openEnrollDialog();
                }).catch(function () { that._setBusy(false); that.error("Could not load dealers."); });
        },

        _openEnrollDialog: function () {
            var that = this;
            var oSelect = new Select({ width: "100%" });
            oSelect.bindAggregation("items", "dealerList>/dealers", function (sId, oCtx) {
                return new Item({ key: "{dealerList>ID}", text: "{dealerList>name} ({dealerList>tier}, {dealerList>region})" });
            });
            var oConsent = new CheckBox({ text: "Dealer consents to scheme terms and target lock", selected: true });
            var oDialog = new Dialog({
                title: "Enroll Dealer",
                content: [
                    new Text({ text: "Select an eligible dealer:" }).addStyleClass("sapUiSmallMarginBottom"),
                    oSelect,
                    new Text({ text: " " }),
                    oConsent
                ],
                beginButton: new Button({
                    text: "Enroll", type: "Emphasized",
                    press: function () {
                        var sDealerID = oSelect.getSelectedKey();
                        if (!sDealerID) { that.toast("Select a dealer first."); return; }
                        oDialog.close();
                        that.callAction("Schemes(" + that._sId + ")/RebateService.enrollDealer",
                            { dealerID: sDealerID, consent: oConsent.getSelected() });
                    }
                }),
                endButton: new Button({ text: "Cancel", press: function () { oDialog.close(); } })
            });
            this.getView().addDependent(oDialog);
            oDialog.open();
        }
    });
});
