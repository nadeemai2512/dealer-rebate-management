sap.ui.define([
    "dealerrebate/controller/BaseController",
    "sap/ui/model/Filter",
    "sap/ui/model/FilterOperator",
    "sap/ui/model/json/JSONModel",
    "sap/m/MessageBox",
    "sap/m/Dialog",
    "sap/m/Input",
    "sap/m/Select",
    "sap/m/DatePicker",
    "sap/m/CheckBox",
    "sap/m/Label",
    "sap/m/Button",
    "sap/ui/core/Item",
    "sap/ui/layout/form/SimpleForm"
], function (BaseController, Filter, FilterOperator, JSONModel, MessageBox, Dialog, Input, Select, DatePicker, CheckBox, Label, Button, Item, SimpleForm) {
    "use strict";

    return BaseController.extend("dealerrebate.controller.SalesList", {

        onInit: function () {
            this._oTable = this.byId("salesTable");
            var oUi = this.getOwnerComponent().getModel("ui");
            oUi.setProperty("/salesSearch", "");
            oUi.setProperty("/salesTypeFilter", "");
            oUi.setProperty("/salesEligibleFilter", "");
            this.getView().setModel(new JSONModel({ dealers: [], schemes: [] }), "lookup");
            this._loadLookups();
            this.getOwnerComponent().getRouter().getRoute("sales").attachPatternMatched(this._onRouteMatched, this);
        },

        /** Apply a dashboard tile filter (if any) or reset to "all" on every navigation. */
        _onRouteMatched: function () {
            this.applyTileIntent("sales", this._oTable,
                ["/salesSearch", "/salesTypeFilter", "/salesEligibleFilter"],
                { transactionType: "/salesTypeFilter", isEligible: "/salesEligibleFilter" },
                this._applyFilters.bind(this));
        },

        _loadLookups: function () {
            var that = this;
            var oLookup = this.getView().getModel("lookup");
            fetch("/odata/v4/rebate/Dealers?$select=ID,name,dealerCode&$orderby=name", { headers: { "Accept": "application/json" } })
                .then(function (r) { return r.json(); })
                .then(function (d) { oLookup.setProperty("/dealers", d.value || []); });
            fetch("/odata/v4/rebate/Schemes?$select=ID,name,schemeNo&$orderby=name", { headers: { "Accept": "application/json" } })
                .then(function (r) { return r.json(); })
                .then(function (d) { oLookup.setProperty("/schemes", d.value || []); });
        },

        onSearch: function (oEvent) {
            this.getOwnerComponent().getModel("ui").setProperty("/salesSearch", oEvent.getParameter("newValue"));
            this._applyFilters();
        },
        onFilterChange: function () { this._applyFilters(); },

        _applyFilters: function () {
            var oUi = this.getOwnerComponent().getModel("ui");
            var sQ = (oUi.getProperty("/salesSearch") || "").trim();
            var sType = oUi.getProperty("/salesTypeFilter") || "";
            var sElig = oUi.getProperty("/salesEligibleFilter") || "";
            var aF = [];
            if (sQ) {
                aF.push(new Filter({ filters: [
                    new Filter("invoiceNo", FilterOperator.Contains, sQ),
                    new Filter("dealer/name", FilterOperator.Contains, sQ)
                ], and: false }));
            }
            if (sType) { aF.push(new Filter("transactionType", FilterOperator.EQ, sType)); }
            if (sElig === "true") { aF.push(new Filter("isEligible", FilterOperator.EQ, true)); }
            if (sElig === "false") { aF.push(new Filter("isEligible", FilterOperator.EQ, false)); }
            this.filterWhenReady(this._oTable, aF);
        },

        onRefresh: function () { this.getODataModel().refresh(); this._loadLookups(); this.toast("Data refreshed."); },

        onCreate: function () { this._openDialog(null); },
        onEdit: function (oEvent) {
            var sId = oEvent.getSource().getBindingContext().getProperty("ID");
            this._openDialog(sId);
        },

        onDelete: function (oEvent) {
            var oCtx = oEvent.getSource().getBindingContext();
            var sId = oCtx.getProperty("ID");
            var sInv = oCtx.getProperty("invoiceNo");
            var that = this;
            MessageBox.confirm("Delete transaction '" + sInv + "'?", {
                title: "Delete",
                onClose: function (sAction) {
                    if (sAction !== MessageBox.Action.OK) return;
                    that._setBusy(true);
                    fetch("/odata/v4/rebate/SalesTransactions(" + sId + ")", { method: "DELETE" })
                        .then(function (r) {
                            if (!r.ok && r.status !== 204) throw new Error("Delete failed");
                            that._setBusy(false);
                            that.toast("Transaction deleted.");
                            that.getODataModel().refresh();
                        }).catch(function (e) { that._setBusy(false); that.error("Delete failed: " + (e.message || e)); });
                }
            });
        },

        /* ---- Create / edit dialog ---- */
        _openDialog: function (sId) {
            var that = this;
            var bEdit = !!sId;
            var f = {
                dealer: new Select({ width: "100%", selectedKey: "" }),
                scheme: new Select({ width: "100%", selectedKey: "" }),
                invoiceNo: new Input(),
                type: new Select({ width: "100%" }).addItem(new Item({ key: "SALES", text: "SALES" })).addItem(new Item({ key: "RETURN", text: "RETURN" })),
                billingDate: new DatePicker({ displayFormat: "dd MMM yyyy", valueFormat: "yyyy-MM-dd" }),
                grossAmount: new Input({ type: "Number", value: "0" }),
                taxAmount: new Input({ type: "Number", value: "0" }),
                freightAmount: new Input({ type: "Number", value: "0" }),
                returnAmount: new Input({ type: "Number", value: "0" }),
                productCategory: new Input({ value: "FMCG" }),
                isEligible: new CheckBox({ selected: true, text: "Eligible for rebate" })
            };
            f.dealer.bindAggregation("items", "lookup>/dealers", function (id, ctx) {
                return new Item({ key: ctx.getProperty("ID"), text: ctx.getProperty("name") + " (" + ctx.getProperty("dealerCode") + ")" });
            });
            f.scheme.bindAggregation("items", "lookup>/schemes", function (id, ctx) {
                return new Item({ key: ctx.getProperty("ID"), text: ctx.getProperty("name") });
            });

            var oForm = new SimpleForm({
                editable: true, layout: "ResponsiveGridLayout",
                content: [
                    new Label({ text: "Dealer", required: true }), f.dealer,
                    new Label({ text: "Scheme", required: true }), f.scheme,
                    new Label({ text: "Invoice No", required: true }), f.invoiceNo,
                    new Label({ text: "Type" }), f.type,
                    new Label({ text: "Billing Date", required: true }), f.billingDate,
                    new Label({ text: "Gross Amount" }), f.grossAmount,
                    new Label({ text: "Tax Amount" }), f.taxAmount,
                    new Label({ text: "Freight Amount" }), f.freightAmount,
                    new Label({ text: "Return Amount" }), f.returnAmount,
                    new Label({ text: "Product Category" }), f.productCategory,
                    new Label({ text: "" }), f.isEligible
                ]
            });

            var oDialog = new Dialog({
                title: bEdit ? "Edit Transaction" : "New Sales Transaction",
                content: [oForm],
                beginButton: new Button({
                    text: "Save", type: "Emphasized",
                    press: function () {
                        if (!f.dealer.getSelectedKey() || !f.scheme.getSelectedKey() || !f.invoiceNo.getValue() || !f.billingDate.getValue()) {
                            that.toast("Dealer, scheme, invoice and date are mandatory."); return;
                        }
                        var oData = {
                            dealer_ID: f.dealer.getSelectedKey(),
                            scheme_ID: f.scheme.getSelectedKey(),
                            invoiceNo: f.invoiceNo.getValue(),
                            transactionType: f.type.getSelectedKey(),
                            billingDate: f.billingDate.getValue(),
                            grossAmount: Number(f.grossAmount.getValue()) || 0,
                            taxAmount: Number(f.taxAmount.getValue()) || 0,
                            freightAmount: Number(f.freightAmount.getValue()) || 0,
                            returnAmount: Number(f.returnAmount.getValue()) || 0,
                            productCategory: f.productCategory.getValue(),
                            productSKU: "ALL",
                            isEligible: f.isEligible.getSelected(),
                            cancelled: false
                        };
                        oDialog.setBusy(true);
                        var sUrl = "/odata/v4/rebate/SalesTransactions" + (bEdit ? "(" + sId + ")" : "");
                        fetch(sUrl, { method: bEdit ? "PATCH" : "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(oData) })
                            .then(function (r) {
                                return r.json().then(function (d) {
                                    if (!r.ok) throw new Error((d.error && d.error.message) || "Save failed");
                                    return d;
                                });
                            }).then(function () {
                                oDialog.setBusy(false); oDialog.close();
                                that.toast(bEdit ? "Transaction updated. Lifting recalculated." : "Transaction created. Lifting recalculated.");
                                that.getODataModel().refresh();
                            }).catch(function (e) { oDialog.setBusy(false); that.error("Save failed: " + (e.message || e)); });
                    }
                }),
                endButton: new Button({ text: "Cancel", press: function () { oDialog.close(); } }),
                afterClose: function () { oDialog.destroy(); }
            });
            this.getView().addDependent(oDialog);
            if (bEdit) {
                oDialog.setBusy(true);
                fetch("/odata/v4/rebate/SalesTransactions(" + sId + ")?$select=dealer_ID,scheme_ID,invoiceNo,transactionType,billingDate,grossAmount,taxAmount,freightAmount,returnAmount,productCategory,isEligible",
                    { headers: { "Accept": "application/json" } })
                    .then(function (r) { return r.json(); })
                    .then(function (d) {
                        f.dealer.setSelectedKey(d.dealer_ID);
                        f.scheme.setSelectedKey(d.scheme_ID);
                        f.invoiceNo.setValue(d.invoiceNo);
                        f.type.setSelectedKey(d.transactionType);
                        f.billingDate.setValue(d.billingDate);
                        f.grossAmount.setValue(String(d.grossAmount));
                        f.taxAmount.setValue(String(d.taxAmount));
                        f.freightAmount.setValue(String(d.freightAmount));
                        f.returnAmount.setValue(String(d.returnAmount));
                        f.productCategory.setValue(d.productCategory);
                        f.isEligible.setSelected(d.isEligible);
                        oDialog.setBusy(false);
                    }).catch(function () { oDialog.setBusy(false); oDialog.close(); that.error("Could not load transaction."); });
            }
            oDialog.open();
        }
    });
});
