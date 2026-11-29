sap.ui.define([
    "sap/ui/model/json/JSONModel",
    "sap/base/Log"
], function (JSONModel, Log) {
    "use strict";

    return {

        /**
         * UI/layout state model.
         */
        createUIModel: function () {
            return new JSONModel({
                busy: false,
                sideNavExpanded: true,
                selectedRoute: "schemeManagerDashboard",
                search: "",
                regionFilter: "",
                statusFilter: "",
                schemeTypes: [
                    "VOLUME", "VALUE", "GROWTH", "EARLY_BIRD", "TARGET",
                    "PRODUCT", "LOYALTY", "SEASONAL", "COMBINATION", "SPECIAL"
                ],
                regions: ["NORTH", "SOUTH", "EAST", "WEST", "CENTRAL"],
                tiers: ["PLATINUM", "GOLD", "SILVER", "BRONZE"],
                dealerTypes: ["DISTRIBUTOR", "RETAILER", "WHOLESALER", "CHANNEL_PARTNER"],
                schemeStatuses: ["DRAFT", "UNDER_APPROVAL", "APPROVED", "ACTIVE", "CLOSED", "CALCULATED", "SETTLED", "REJECTED"],
                claimStatuses: ["PENDING_DEALER_CONFIRMATION", "CONFIRMED", "DISPUTED", "UNDER_REVIEW", "APPROVED", "REJECTED", "SETTLEMENT_PENDING", "SETTLED"],
                settlementStatuses: ["SETTLEMENT_PENDING", "REQUEST_CREATED", "PROCESSING", "POSTED", "SETTLED", "FAILED", "REPROCESSING"],
                transactionTypes: ["SALES", "RETURN"],
                disputeTypes: ["MISSING_INVOICE", "INCORRECT_SALES", "INCORRECT_RETURN", "INCORRECT_REBATE_PCT", "INCORRECT_TARGET", "INCORRECT_BONUS", "INCORRECT_DEDUCTION", "OTHER"]
            });
        },

        /**
         * Side navigation menu. Each item carries a route name so the
         * controller can call router.navTo(item.route).
         */
        createMenuModel: function () {
            return new JSONModel({
                groups: [
                    {
                        title: "Scheme Management",
                        items: [
                            { key: "schemeManagerDashboard", route: "schemeManagerDashboard", icon: "sap-icon://manager", text: "Scheme Manager Dashboard" },
                            { key: "schemes",               route: "schemes",                 icon: "sap-icon://campaign", text: "Schemes" },
                            { key: "dealers",               route: "dealers",                 icon: "sap-icon://contacts", text: "Dealers" },
                            { key: "sales",                 route: "sales",                   icon: "sap-icon://sales-order-item", text: "Sales Transactions" },
                            { key: "rebateCalculations",    route: "rebateCalculations",      icon: "sap-icon://money-bills", text: "Rebate Calculations" }
                        ]
                    },
                    {
                        title: "Claims & Settlement",
                        items: [
                            { key: "claims",     route: "claims",     icon: "sap-icon://request", text: "Claims" },
                            { key: "approvals",  route: "approvals",  icon: "sap-icon://approvals", text: "Approvals" },
                            { key: "settlements", route: "settlements", icon: "sap-icon://payment-approval", text: "Settlements" },
                            { key: "notifications", route: "notifications", icon: "sap-icon://alert", text: "Notifications" }
                        ]
                    },
                    {
                        title: "Dealer Portal",
                        items: [
                            { key: "dealerPortal",    route: "dealerPortal",    icon: "sap-icon://retail-store", text: "Dealer Portal" },
                            { key: "dealerDashboard", route: "dealerDashboard", icon: "sap-icon://browse-folder", text: "Dealer Dashboard" }
                        ]
                    },
                    {
                        title: "Executive Dashboards",
                        items: [
                            { key: "regionalDashboard", route: "regionalDashboard", icon: "sap-icon://globe", text: "Regional Manager Dashboard" },
                            { key: "financeDashboard",  route: "financeDashboard",  icon: "sap-icon://expense-report", text: "Finance Dashboard" }
                        ]
                    }
                ]
            });
        },

        /**
         * Blank KPI structure (used before the first backend load so tiles
         * show 0 instead of blank/undefined).
         */
        blankKPI: function () {
            return {
                dashboardType: "SCHEME_MANAGER", scopeId: "ALL",
                totalSchemes: 0, draftSchemes: 0, activeSchemes: 0, pendingApproval: 0,
                publishedSchemes: 0, closedSchemes: 0, totalEnrolledDealers: 0,
                totalProjectedRebate: 0, totalCalculatedRebate: 0, totalSettledRebate: 0,
                pendingClaims: 0, disputedClaims: 0,
                availableSchemes: 0, enrolledSchemes: 0, totalTarget: 0, eligibleLifting: 0,
                achievementPct: 0, currentSlabNo: 0, projectedRebate: 0,
                pendingClaimsDealer: 0, settledClaimsDealer: 0,
                totalDealers: 0, regionalSales: 0, pendingApprovals: 0,
                totalRebateLiability: 0, approvedClaims: 0, pendingSettlement: 0,
                settledRebate: 0, failedSettlement: 0
            };
        },

        /**
         * Invoke an OData V4 action/function via a direct HTTP POST.
         * This sidesteps the V4 binding-action API complexity while keeping
         * all list/form bindings on the real OData V4 model.
         *
         * @param {string} sOperationPath e.g. "Schemes(000...)/RebateService.publishScheme"
         * @param {object} oPayload action parameters ({} for void actions)
         * @returns {Promise} resolves with the decoded result (null for 204)
         */
        callAction: function (sOperationPath, oPayload) {
            var sUrl = "/odata/v4/rebate/" + sOperationPath;
            return fetch(sUrl, {
                method: "POST",
                headers: { "Content-Type": "application/json", "Accept": "application/json" },
                body: JSON.stringify(oPayload || {})
            }).then(function (oResp) {
                if (oResp.status === 204) { return null; }
                return oResp.json().then(function (oData) {
                    if (!oResp.ok) {
                        var sMsg = (oData && oData.error && oData.error.message) || ("HTTP " + oResp.status);
                        throw new Error(sMsg);
                    }
                    // function imports return the entity directly; action imports with return wrap in {value:...}
                    return (oData && Object.prototype.hasOwnProperty.call(oData, "value")) ? oData.value : oData;
                });
            }).catch(function (oErr) {
                Log.error("OData action failed: " + sOperationPath, oErr && oErr.message);
                throw oErr;
            });
        },

        /**
         * Invoke an unbound function import (GET) and resolve with the result.
         */
        callFunction: function (sOperationPath) {
            return fetch("/odata/v4/rebate/" + sOperationPath, {
                headers: { "Accept": "application/json" }
            }).then(function (oResp) {
                return oResp.json().then(function (oData) {
                    if (!oResp.ok) {
                        var sMsg = (oData && oData.error && oData.error.message) || ("HTTP " + oResp.status);
                        throw new Error(sMsg);
                    }
                    return (oData && Object.prototype.hasOwnProperty.call(oData, "value")) ? oData.value : oData;
                });
            });
        }
    };
});
