sap.ui.define([
    "dealerrebate/controller/BaseController",
    "sap/ui/model/Filter",
    "sap/ui/model/FilterOperator",
    "sap/ui/model/json/JSONModel",
    "sap/m/MessageBox",
    "sap/m/Dialog",
    "sap/m/VBox",
    "sap/m/Input",
    "sap/m/Select",
    "sap/m/Label",
    "sap/m/Button",
    "sap/ui/layout/form/SimpleForm"
], function (BaseController, Filter, FilterOperator, JSONModel, MessageBox, Dialog, VBox, Input, Select, Label, Button, SimpleForm) {
    "use strict";

    return BaseController.extend("dealerrebate.controller.DealersList", {

        onInit: function () {
            this._oTable = this.byId("dealersTable");
            var oUi = this.getOwnerComponent().getModel("ui");
            oUi.setProperty("/dealerSearch", "");
            oUi.setProperty("/dealerTierFilter", "");
            oUi.setProperty("/dealerRegionFilter", "");
            this.getOwnerComponent().getRouter().getRoute("dealers").attachPatternMatched(this._onRouteMatched, this);
        },

        /** Apply a dashboard tile filter (if any) or reset to "all" on every navigation. */
        _onRouteMatched: function () {
            this.applyTileIntent("dealers", this._oTable,
                ["/dealerSearch", "/dealerTierFilter", "/dealerRegionFilter"],
                { tier: "/dealerTierFilter", region: "/dealerRegionFilter" },
                this._applyFilters.bind(this));
        },

        onSearch: function (oEvent) {
            this.getOwnerComponent().getModel("ui").setProperty("/dealerSearch", oEvent.getParameter("newValue"));
            this._applyFilters();
        },
        onFilterChange: function () { this._applyFilters(); },

        _applyFilters: function () {
            var oUi = this.getOwnerComponent().getModel("ui");
            var sQ = (oUi.getProperty("/dealerSearch") || "").trim();
            var sTier = oUi.getProperty("/dealerTierFilter") || "";
            var sRegion = oUi.getProperty("/dealerRegionFilter") || "";
            var aF = [];
            if (sQ) {
                aF.push(new Filter({ filters: [
                    new Filter("name", FilterOperator.Contains, sQ),
                    new Filter("dealerCode", FilterOperator.Contains, sQ),
                    new Filter("customerNo", FilterOperator.Contains, sQ)
                ], and: false }));
            }
            if (sTier) { aF.push(new Filter("tier", FilterOperator.EQ, sTier)); }
            if (sRegion) { aF.push(new Filter("region", FilterOperator.EQ, sRegion)); }
            this.filterWhenReady(this._oTable, aF);
        },

        onRefresh: function () { this.getODataModel().refresh(); this.toast("Data refreshed."); },
        onRowPress: function (oEvent) {
            var sId = oEvent.getSource().getBindingContext().getProperty("ID");
            this.getOwnerComponent().getRouter().navTo("dealerDetail", { dealerId: sId });
        },

        onCreate: function () { this._openDialog(null); },
        onEdit: function (oEvent) {
            var sId = oEvent.getSource().getBindingContext().getProperty("ID");
            this._openDialog(sId);
        },

        onDelete: function (oEvent) {
            var sId = oEvent.getSource().getBindingContext().getProperty("ID");
            var sName = oEvent.getSource().getBindingContext().getProperty("name");
            var that = this;
            MessageBox.confirm("Delete dealer '" + sName + "'?", {
                title: "Delete Dealer",
                onClose: function (sAction) {
                    if (sAction !== MessageBox.Action.OK) return;
                    that._setBusy(true);
                    fetch("/odata/v4/rebate/Dealers(" + sId + ")", { method: "DELETE" })
                        .then(function (r) {
                            if (!r.ok && r.status !== 204) throw new Error("Delete failed");
                            that._setBusy(false);
                            that.toast("Dealer deleted.");
                            that.getODataModel().refresh();
                        }).catch(function (e) { that._setBusy(false); that.error("Delete failed: " + (e.message || e)); });
                }
            });
        },

        /* ---- Create / edit dialog (dynamically built) ---- */
        _openDialog: function (sId) {
            var that = this;
            var bEdit = !!sId;
            var oFields = this._buildFields();
            var oDialog = new Dialog({
                title: bEdit ? "Edit Dealer" : "New Dealer",
                content: [oFields.form],
                beginButton: new Button({
                    text: "Save", type: "Emphasized",
                    press: function () {
                        var oData = that._readFields(oFields);
                        if (!oData.name) { that.toast("Dealer name is mandatory."); return; }
                        oDialog.setBusy(true);
                        var sUrl = "/odata/v4/rebate/Dealers" + (bEdit ? "(" + sId + ")" : "");
                        fetch(sUrl, {
                            method: bEdit ? "PATCH" : "POST",
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify(oData)
                        }).then(function (r) {
                            return r.json().then(function (d) {
                                if (!r.ok) throw new Error((d.error && d.error.message) || "Save failed");
                                return d;
                            });
                        }).then(function () {
                            oDialog.setBusy(false);
                            oDialog.close();
                            that.toast(bEdit ? "Dealer updated." : "Dealer created.");
                            that.getODataModel().refresh();
                        }).catch(function (e) {
                            oDialog.setBusy(false);
                            that.error("Save failed: " + (e.message || e));
                        });
                    }
                }),
                endButton: new Button({ text: "Cancel", press: function () { oDialog.close(); } }),
                afterClose: function () { oDialog.destroy(); }
            });
            this.getView().addDependent(oDialog);
            if (bEdit) {
                oDialog.setBusy(true);
                fetch("/odata/v4/rebate/Dealers(" + sId + ")", { headers: { "Accept": "application/json" } })
                    .then(function (r) { return r.json(); })
                    .then(function (d) { that._populateFields(oFields, d); oDialog.setBusy(false); })
                    .catch(function () { oDialog.setBusy(false); oDialog.close(); that.error("Could not load dealer."); });
            }
            oDialog.open();
        },

        _buildFields: function () {
            var that = this;
            var oUi = this.getOwnerComponent().getModel("ui");
            function sel(sKey, sItemsPath) {
                var oS = new Select({ selectedKey: "" });
                oS.addItem(new sap.ui.core.Item({ key: "", text: "Select…" }));
                oS.bindAggregation("items", sItemsPath, function (id, ctx) {
                    return new sap.ui.core.Item({ key: ctx.getProperty(""), text: ctx.getProperty("") });
                });
                return oS;
            }
            var f = {
                name: new Input(),
                dealerCode: new Input(),
                customerNo: new Input(),
                tier: this._selectBox("tier", oUi.getProperty("/tiers")),
                region: this._selectBox("region", oUi.getProperty("/regions")),
                dealerType: this._selectBox("dealerType", oUi.getProperty("/dealerTypes")),
                creditStatus: this._selectBox("creditStatus", ["GOOD", "WATCH", "BLOCKED"]),
                contactEmail: new Input(),
                contactPhone: new Input(),
                historicalSales: new Input({ type: "Number" }),
                overdueInvoices: new Input({ type: "Number", value: "0" })
            };
            var oForm = new SimpleForm({
                editable: true,
                layout: "ResponsiveGridLayout",
                content: [
                    new Label({ text: "Name", required: true }), f.name,
                    new Label({ text: "Dealer Code" }), f.dealerCode,
                    new Label({ text: "Customer No (S/4)" }), f.customerNo,
                    new Label({ text: "Tier" }), f.tier,
                    new Label({ text: "Region" }), f.region,
                    new Label({ text: "Dealer Type" }), f.dealerType,
                    new Label({ text: "Credit Status" }), f.creditStatus,
                    new Label({ text: "Email" }), f.contactEmail,
                    new Label({ text: "Phone" }), f.contactPhone,
                    new Label({ text: "Historical Sales" }), f.historicalSales,
                    new Label({ text: "Overdue Invoices" }), f.overdueInvoices
                ]
            });
            return { form: oForm, fields: f };
        },

        _selectBox: function (sKey, aValues) {
            var oS = new Select();
            aValues.forEach(function (v) {
                oS.addItem(new sap.ui.core.Item({ key: v, text: v }));
            });
            return oS;
        },

        _readFields: function (oF) {
            var f = oF.fields;
            return {
                name: f.name.getValue(),
                dealerCode: f.dealerCode.getValue() || ("DLR-" + Date.now().toString().slice(-6)),
                customerNo: f.customerNo.getValue() || "100000",
                tier: f.tier.getSelectedKey(),
                region: f.region.getSelectedKey(),
                dealerType: f.dealerType.getSelectedKey() || "DISTRIBUTOR",
                creditStatus: f.creditStatus.getSelectedKey() || "GOOD",
                contactEmail: f.contactEmail.getValue(),
                contactPhone: f.contactPhone.getValue(),
                historicalSales: Number(f.historicalSales.getValue()) || 0,
                overdueInvoices: Number(f.overdueInvoices.getValue()) || 0,
                isActive: true,
                salesOrg: "1000", distributionChannel: "10", division: "00"
            };
        },

        _populateFields: function (oF, oData) {
            var f = oF.fields;
            f.name.setValue(oData.name || "");
            f.dealerCode.setValue(oData.dealerCode || "");
            f.customerNo.setValue(oData.customerNo || "");
            f.tier.setSelectedKey(oData.tier || "");
            f.region.setSelectedKey(oData.region || "");
            f.dealerType.setSelectedKey(oData.dealerType || "");
            f.creditStatus.setSelectedKey(oData.creditStatus || "");
            f.contactEmail.setValue(oData.contactEmail || "");
            f.contactPhone.setValue(oData.contactPhone || "");
            f.historicalSales.setValue(String(oData.historicalSales || 0));
            f.overdueInvoices.setValue(String(oData.overdueInvoices || 0));
        }
    });
});
