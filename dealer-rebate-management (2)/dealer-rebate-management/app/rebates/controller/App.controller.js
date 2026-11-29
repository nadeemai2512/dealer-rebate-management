sap.ui.define([
    "sap/ui/core/mvc/Controller",
    "sap/ui/core/UIComponent",
    "sap/ui/model/json/JSONModel",
    "sap/m/MessageToast",
    "sap/m/MessageBox"
], function (Controller, UIComponent, JSONModel, MessageToast, MessageBox) {
    "use strict";

    return Controller.extend("dealerrebate.controller.App", {

        onInit: function () {
            this._oRouter = UIComponent.getRouterFor(this);
            this._oRouter.attachRouteMatched(this._onRouteMatched, this);
        },

        /**
         * Highlight the active side-nav item whenever a route matches.
         */
        _onRouteMatched: function (oEvent) {
            var sName = oEvent.getParameter("name");
            this.getOwnerComponent().getModel("ui").setProperty("/selectedRoute", sName);
        },

        onToggleSideNav: function () {
            var oUi = this.getOwnerComponent().getModel("ui");
            oUi.setProperty("/sideNavExpanded", !oUi.getProperty("/sideNavExpanded"));
        },

        /**
         * Side-nav selection -> navigate to the item's route.
         * sap.tnt.NavigationListItem has no `press` event in UI5 1.120, so we
         * use the parent NavigationList's `itemSelect` event, which provides the
         * selected item. The menu model sets key = route name on every leaf item;
         * group items have an empty key and are skipped.
         * Dealer Dashboard needs a dealer context; default to dealerCtx.
         */
        onNavItemSelect: function (oEvent) {
            var oItem = oEvent.getParameter("item");
            var sRoute = oItem && oItem.getKey ? oItem.getKey() : "";
            if (!sRoute) { return; }
            if (sRoute === "dealerDashboard") {
                var sDealerId = this.getOwnerComponent().getModel("dealerCtx").getProperty("/dealerID");
                if (!sDealerId) {
                    MessageToast.show("No dealer context available. Open the Dealer Portal first.");
                    return;
                }
                this._oRouter.navTo("dealerDashboard", { dealerId: sDealerId });
                return;
            }
            this._oRouter.navTo(sRoute);
        },

        /** Kept for backward compatibility (legacy press binding, no longer used). */
        onSideNavItemPress: function (oEvent) {
            var oItem = oEvent.getSource();
            var sRoute = oItem.getKey();
            if (!sRoute) { return; }
            var oRouter = this._oRouter;
            if (sRoute === "dealerDashboard") {
                var sDealerId = this.getOwnerComponent().getModel("dealerCtx").getProperty("/dealerID");
                if (!sDealerId) {
                    MessageToast.show("No dealer context available. Open the Dealer Portal first.");
                    return;
                }
                oRouter.navTo("dealerDashboard", { dealerId: sDealerId });
                return;
            }
            oRouter.navTo(sRoute);
        },

        onNavNotifications: function () {
            this._oRouter.navTo("notifications");
        },

        /**
         * Refresh the OData V4 model (all list bindings) and reload KPI.
         */
        onRefreshAll: function () {
            var oModel = this.getOwnerComponent().getModel();
            oModel.refresh();
            MessageToast.show("Refreshing data…");
        },

        /**
         * Demo role switcher: shows which screens are scoped per role.
         */
        onSwitchRole: function () {
            MessageBox.information(
                "Demo roles (all screens are open in this local build):\n\n" +
                "• Scheme Manager — scheme configuration & publishing\n" +
                "• Regional Manager — regional dashboard & approvals\n" +
                "• Finance Controller — finance dashboard & settlement\n" +
                "• Dealer — dealer portal & dashboard\n\n" +
                "In production each role is enforced by SAP Cloud Identity Services (IAS) + CAP @requires scopes.",
                { title: "Switch Role" }
            );
        }
    });
});
