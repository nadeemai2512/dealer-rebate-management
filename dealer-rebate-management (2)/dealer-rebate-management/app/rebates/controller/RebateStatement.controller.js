sap.ui.define([
    "dealerrebate/controller/BaseController"
], function (BaseController) {
    "use strict";

    return BaseController.extend("dealerrebate.controller.RebateStatement", {

        onInit: function () {
            this._oPage = this.byId("page");
            this.getOwnerComponent().getRouter().getRoute("rebateStatement").attachPatternMatched(this._onMatched, this);
        },

        _onMatched: function (oEvent) {
            this._sId = oEvent.getParameter("arguments").calcId;
            this._oPage.bindElement("/RebateCalculations(" + this._sId + ")?$expand=dealer,scheme,enrollment&$select=version,calculatedOn,currency,grossEligibleBilling,salesReturns,taxExclusion,freightExclusion,netEligibleLifting,achievedSlabNo,achievedRebatePct,baseRebate,fixedBonus,growthIncentive,earlyBirdBonus,penaltyDeduction,otherDeductions,finalRebate,dealer/name,scheme/name,scheme/schemeNo,enrollment/target,enrollment/baselineSales");
        },

        onNavBack: function () { this.getOwnerComponent().getRouter().navTo("rebateCalculations"); },

        /** Generate a CSV rebate statement and trigger a browser download. */
        onDownload: function () {
            var oCtx = this._oPage.getBindingContext();
            if (!oCtx) { return; }
            var d = oCtx.getObject();
            if (!d) { this.toast("Statement still loading…"); return; }
            var rows = [
                ["Field", "Value"],
                ["Dealer", d["dealer/name"]],
                ["Scheme", d["scheme/name"]],
                ["Scheme No", d["scheme/schemeNo"]],
                ["Version", d.version],
                ["Calculated On", d.calculatedOn],
                ["Baseline Sales", d["enrollment/baselineSales"]],
                ["Target", d["enrollment/target"]],
                ["Gross Eligible Billing", d.grossEligibleBilling],
                ["Sales Returns", d.salesReturns],
                ["Tax Exclusion", d.taxExclusion],
                ["Freight Exclusion", d.freightExclusion],
                ["Net Eligible Lifting", d.netEligibleLifting],
                ["Achieved Slab", d.achievedSlabNo],
                ["Rebate %", d.achievedRebatePct],
                ["Base Rebate", d.baseRebate],
                ["Fixed Bonus", d.fixedBonus],
                ["Growth Incentive", d.growthIncentive],
                ["Early-Bird Bonus", d.earlyBirdBonus],
                ["Penalty Deduction", d.penaltyDeduction],
                ["Other Deductions", d.otherDeductions],
                ["Final Rebate", d.finalRebate],
                ["Currency", d.currency]
            ];
            var csv = rows.map(function (r) { return r.map(function (c) { return '"' + String(c == null ? "" : c).replace(/"/g, '""') + '"'; }).join(","); }).join("\n");
            var blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
            var url = URL.createObjectURL(blob);
            var a = document.createElement("a");
            a.href = url;
            a.download = "rebate-statement-" + (d["scheme/schemeNo"] || this._sId.slice(0, 8)) + ".csv";
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            URL.revokeObjectURL(url);
            this.toast("Statement downloaded.");
        }
    });
});
