sap.ui.define([
    "dealerrebate/controller/BaseController",
    "sap/ui/model/json/JSONModel",
    "dealerrebate/model/models",
    "sap/m/MessageToast",
    "sap/m/MessageBox"
], function (BaseController, JSONModel, models, MessageToast, MessageBox) {
    "use strict";

    return BaseController.extend("dealerrebate.controller.DealerPortal", {

        onInit: function () {
            this.getView().setModel(new JSONModel({ schemes: [] }), "portal");
            this.getView().setModel(new JSONModel({ dealers: [] }), "allDealers");
            this.getOwnerComponent().getRouter().getRoute("dealerPortal").attachPatternMatched(this._onMatched, this);
            this._loadAllDealers();
        },

        _loadAllDealers: function () {
            var that = this;
            fetch("/odata/v4/rebate/Dealers?$filter=isActive%20eq%20true&$select=ID,name,tier,region,dealerCode",
                { headers: { "Accept": "application/json" } })
                .then(function (r) { return r.json(); })
                .then(function (d) {
                    that.getView().getModel("allDealers").setData({ dealers: d.value || [] });
                    var oSel = that.byId("dealerSelect");
                    oSel.bindAggregation("items", "allDealers>/dealers", function (id, ctx) {
                        return new sap.ui.core.Item({ key: ctx.getProperty("ID"), text: ctx.getProperty("name") + " (" + ctx.getProperty("tier") + ")" });
                    });
                });
        },

        _onMatched: function () {
            var sId = this.getOwnerComponent().getModel("dealerCtx").getProperty("/dealerID");
            if (!sId) {
                // wait until Component loads the dealer context
                setTimeout(this._onMatched.bind(this), 500);
                return;
            }
            this.byId("dealerSelect").setSelectedKey(sId);
            this._loadPortal(sId);
        },

        onDealerChange: function (oEvent) {
            var sId = oEvent.getParameter("selectedItem").getKey();
            var oAll = this.getView().getModel("allDealers").getData().dealers;
            var oDealer = (oAll || []).find(function (d) { return d.ID === sId; }) || {};
            this.getOwnerComponent().getModel("dealerCtx").setData({
                dealerID: sId, name: oDealer.name, tier: oDealer.tier, region: oDealer.region
            });
            this._loadPortal(sId);
        },

        /** Load eligible schemes (via function import) + this dealer's enrollments + slabs. */
        _loadPortal: function (sDealerId) {
            var that = this;
            this._setBusy(true);
            models.callFunction("dealerPortalSchemes(dealerID=" + sDealerId + ")")
                .then(function (aSchemes) {
                    aSchemes = aSchemes || [];
                    if (!aSchemes.length) { that._renderSchemes([], sDealerId); return; }
                    // fetch dealer baseline + enrollments + slabs for these schemes
                    var pDealer = fetch("/odata/v4/rebate/Dealers(" + sDealerId + ")?$select=historicalSales", { headers: { "Accept": "application/json" } }).then(function (r) { return r.json(); });
                    var pEnr = fetch("/odata/v4/rebate/Enrollments?$filter=dealer_ID%20eq%20" + sDealerId + "&$select=scheme_ID,status", { headers: { "Accept": "application/json" } }).then(function (r) { return r.json(); });
                    var schemeIds = aSchemes.map(function (s) { return s.ID; });
                    var pSlabs = fetch("/odata/v4/rebate/SchemeSlabs?$filter=" + encodeURIComponent(schemeIds.map(function (id) { return "scheme_ID eq " + id; }).join(" or ")) + "&$select=scheme_ID,slabNo,minTarget,maxTarget,rebatePct,fixedBonus", { headers: { "Accept": "application/json" } }).then(function (r) { return r.json(); });
                    return Promise.all([pDealer, pEnr, pSlabs]).then(function (aRes) {
                        var oDealer = aRes[0];
                        var enrs = aRes[1].value || [];
                        var slabs = aRes[2].value || [];
                        var enrMap = {};
                        enrs.forEach(function (e) { enrMap[e.scheme_ID] = e.status; });
                        var slabMap = {};
                        slabs.forEach(function (s) {
                            if (!slabMap[s.scheme_ID] || slabMap[s.scheme_ID].slabNo < s.slabNo) { slabMap[s.scheme_ID] = s; }
                        });
                        var baseline = Number(oDealer.historicalSales) || 0;
                        var aCards = aSchemes.map(function (s) {
                            var top = slabMap[s.ID];
                            var maxInc = top ? (baseline * Number(top.rebatePct) / 100 + Number(top.fixedBonus)) : 0;
                            var sStatus = enrMap[s.ID] || "NOT_ENROLLED";
                            return {
                                ID: s.ID, name: s.name, type: s.type,
                                startDate: s.startDate, endDate: s.endDate,
                                applicableDealerTier: s.applicableDealerTier, region: s.region, productCategory: s.productCategory,
                                maxIncentive: maxInc,
                                enrolled: sStatus === "ENROLLED",
                                enrollmentStatus: sStatus === "ENROLLED" ? "Enrolled" : (sStatus === "TERMINATED" ? "Terminated" : "Available"),
                                enrollmentState: sStatus === "ENROLLED" ? "Success" : (sStatus === "TERMINATED" ? "Error" : "None")
                            };
                        });
                        that._renderSchemes(aCards, sDealerId);
                    });
                })
                .catch(function (e) { that._setBusy(false); that.error("Could not load eligible schemes: " + (e.message || e)); });
        },

        _renderSchemes: function (aCards, sDealerId) {
            this.getView().getModel("portal").setData({ schemes: aCards });
            this._setBusy(false);
        },

        onSchemePress: function (oEvent) {
            var sId = oEvent.getSource().getBindingContext("portal").getProperty("ID");
            this.getOwnerComponent().getRouter().navTo("schemeDetail", { schemeId: sId });
        },

        onSchemeAction: function (oEvent) {
            var sId = oEvent.getSource().getBindingContext("portal").getProperty("ID");
            var sDealerId = this.getOwnerComponent().getModel("dealerCtx").getProperty("/dealerID");
            var that = this;
            MessageBox.confirm("Enroll in this scheme? Your target will be locked based on historical sales.", {
                title: "Enroll",
                onClose: function (sAction) {
                    if (sAction !== MessageBox.Action.OK) return;
                    that.callAction("Schemes(" + sId + ")/RebateService.enrollDealer", { dealerID: sDealerId, consent: true });
                }
            });
        },

        onViewProgress: function (oEvent) {
            var sId = oEvent.getSource().getBindingContext("portal").getProperty("ID");
            this.getOwnerComponent().getRouter().navTo("schemeDetail", { schemeId: sId });
        },

        onRefresh: function () {
            var sId = this.getOwnerComponent().getModel("dealerCtx").getProperty("/dealerID");
            if (sId) { this._loadPortal(sId); }
        },

        onDataChanged: function () { this.onRefresh(); }
    });
});
