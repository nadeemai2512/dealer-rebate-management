sap.ui.define([
    "dealerrebate/controller/BaseController",
    "sap/ui/model/Filter",
    "sap/ui/model/FilterOperator",
    "sap/m/MessageBox"
], function (BaseController, Filter, FilterOperator, MessageBox) {
    "use strict";

    return BaseController.extend("dealerrebate.controller.Notifications", {

        onInit: function () {
            this._oList = this.byId("notifList");
            this.getOwnerComponent().getModel("ui").setProperty("/notifCategoryFilter", "");
            this.getOwnerComponent().getModel("ui").setProperty("/notifReadFilter", "");
        },

        onFilterChange: function () {
            var oUi = this.getOwnerComponent().getModel("ui");
            var sCat = oUi.getProperty("/notifCategoryFilter") || "";
            var sRead = oUi.getProperty("/notifReadFilter") || "";
            var aF = [];
            if (sCat) { aF.push(new Filter("category", FilterOperator.EQ, sCat)); }
            if (sRead === "true") { aF.push(new Filter("isRead", FilterOperator.EQ, true)); }
            if (sRead === "false") { aF.push(new Filter("isRead", FilterOperator.EQ, false)); }
            this.filterWhenReady(this._oList, aF);
        },

        onRefresh: function () { this.getODataModel().refresh(); this.toast("Data refreshed."); },

        onItemPress: function (oEvent) {
            var oCtx = oEvent.getSource().getBindingContext();
            var sId = oCtx.getProperty("ID");
            var sEntity = oCtx.getProperty("relatedEntity");
            // mark as read
            fetch("/odata/v4/rebate/Notifications(" + sId + ")", {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ isRead: true })
            }).then(function () { /* refresh handled below */ });
            this.getODataModel().refresh();
            // navigate to related entity
            var sRelatedId = oCtx.getProperty("relatedId");
            var oRouter = this.getOwnerComponent().getRouter();
            if (sEntity === "Scheme") { oRouter.navTo("schemeDetail", { schemeId: sRelatedId }); }
            else if (sEntity === "Claim") { oRouter.navTo("claimDetail", { claimId: sRelatedId }); }
            else if (sEntity === "Settlement" || sEntity === "Enrollment") {
                oRouter.navTo("claims");
            }
        },

        onMarkAllRead: function () {
            var that = this;
            MessageBox.confirm("Mark all notifications as read?", {
                title: "Mark All Read",
                onClose: function (sAction) {
                    if (sAction !== MessageBox.Action.OK) return;
                    that._setBusy(true);
                    fetch("/odata/v4/rebate/Notifications?$filter=isRead%20eq%20false&$select=ID", { headers: { "Accept": "application/json" } })
                        .then(function (r) { return r.json(); })
                        .then(function (d) {
                            var aPromises = (d.value || []).map(function (n) {
                                return fetch("/odata/v4/rebate/Notifications(" + n.ID + ")", {
                                    method: "PATCH", headers: { "Content-Type": "application/json" },
                                    body: JSON.stringify({ isRead: true })
                                });
                            });
                            return Promise.all(aPromises);
                        })
                        .then(function () {
                            that._setBusy(false);
                            that.toast("All notifications marked as read.");
                            that.getODataModel().refresh();
                        })
                        .catch(function (e) { that._setBusy(false); that.error("Failed: " + (e.message || e)); });
                }
            });
        }
    });
});
