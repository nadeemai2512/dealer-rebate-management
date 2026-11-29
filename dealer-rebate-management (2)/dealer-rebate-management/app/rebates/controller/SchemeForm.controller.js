sap.ui.define([
    "dealerrebate/controller/BaseController",
    "sap/ui/model/json/JSONModel",
    "sap/m/MessageBox"
], function (BaseController, JSONModel, MessageBox) {
    "use strict";

    var DEFAULT_FORM = {
        mode: "create", title: "Create Scheme", subtitle: "Configure scheme parameters and rebate slabs",
        schemeId: null,
        name: "", description: "", type: "VOLUME", objective: "",
        region: "NORTH", applicableDealerTier: "GOLD", applicableDealerType: "DISTRIBUTOR",
        productCategory: "FMCG", productSKU: "ALL",
        startDate: null, endDate: null, claimDeadline: null,
        currency: "INR", calculationBasis: "VALUE", enrollmentType: "MANUAL",
        growthTargetPct: 110, earlyBirdThresholdPct: 50, earlyBirdBonusAmt: 0, overduePenaltyPct: 0.5,
        slabs: []
    };

    return BaseController.extend("dealerrebate.controller.SchemeForm", {

        onInit: function () {
            this.getView().setModel(new JSONModel(JSON.parse(JSON.stringify(DEFAULT_FORM))), "form");
            var oRouter = this.getOwnerComponent().getRouter();
            oRouter.getRoute("schemeCreate").attachPatternMatched(this._onCreateMatched, this);
            oRouter.getRoute("schemeEdit").attachPatternMatched(this._onEditMatched, this);
        },

        _onCreateMatched: function () {
            var oForm = this.getView().getModel("form");
            oForm.setData(JSON.parse(JSON.stringify(DEFAULT_FORM)));
            oForm.setProperty("/title", "Create Scheme");
            oForm.setProperty("/subtitle", "Configure scheme parameters and rebate slabs");
        },

        _onEditMatched: function (oEvent) {
            var sId = oEvent.getParameter("arguments").schemeId;
            var oForm = this.getView().getModel("form");
            var data = JSON.parse(JSON.stringify(DEFAULT_FORM));
            data.mode = "edit";
            data.schemeId = sId;
            data.title = "Edit Scheme";
            data.subtitle = "Update scheme parameters and slabs";
            oForm.setData(data);
            this._loadScheme(sId);
        },

        /** Load existing scheme + slabs into the form for editing. */
        _loadScheme: function (sId) {
            var that = this;
            this._setBusy(true);
            // OData V4 has no .read(); use fetch.
            fetch("/odata/v4/rebate/Schemes(" + sId + ")", { headers: { "Accept": "application/json" } })
                .then(function (r) { return r.json(); })
                .then(function (oScheme) {
                    var oForm = that.getView().getModel("form");
                    Object.keys(oScheme).forEach(function (k) {
                        if (oForm.getProperty("/" + k) !== undefined || ["name","description","type","objective",
                            "region","applicableDealerTier","applicableDealerType","productCategory","productSKU",
                            "startDate","endDate","claimDeadline","currency","calculationBasis","enrollmentType",
                            "growthTargetPct","earlyBirdThresholdPct","earlyBirdBonusAmt","overduePenaltyPct"].indexOf(k) > -1) {
                            oForm.setProperty("/" + k, oScheme[k]);
                        }
                    });
                    return fetch("/odata/v4/rebate/SchemeSlabs?$filter=scheme_ID%20eq%20" + sId + "&$orderby=slabNo",
                        { headers: { "Accept": "application/json" } }).then(function (r2) { return r2.json(); });
                })
                .then(function (oSlabs) {
                    var aSlabs = (oSlabs.value || []).map(function (s) {
                        return {
                            ID: s.ID, slabNo: s.slabNo, description: s.description || "",
                            minTarget: String(s.minTarget), maxTarget: String(s.maxTarget),
                            rebatePct: String(s.rebatePct), fixedBonus: String(s.fixedBonus)
                        };
                    });
                    that.getView().getModel("form").setProperty("/slabs", aSlabs);
                    that._setBusy(false);
                })
                .catch(function (oErr) {
                    that._setBusy(false);
                    that.error("Could not load scheme: " + (oErr && oErr.message));
                });
        },

        /* ---- Slab editor ---- */
        onAddSlab: function () {
            var oForm = this.getView().getModel("form");
            var aSlabs = oForm.getProperty("/slabs") || [];
            aSlabs.push({
                slabNo: aSlabs.length + 1, description: "",
                minTarget: "0", maxTarget: "0", rebatePct: "0", fixedBonus: "0"
            });
            oForm.setProperty("/slabs", aSlabs);
        },

        onDeleteSlab: function (oEvent) {
            var oForm = this.getView().getModel("form");
            var sPath = oEvent.getSource().getBindingContext("form").getPath();
            var idx = parseInt(sPath.split("/").pop(), 10);
            var aSlabs = oForm.getProperty("/slabs");
            aSlabs.splice(idx, 1);
            aSlabs.forEach(function (s, i) { s.slabNo = i + 1; });
            oForm.setProperty("/slabs", aSlabs);
        },

        /* ---- Validation ---- */
        _validate: function () {
            var oForm = this.getView().getModel("form");
            var d = oForm.getData();
            if (!d.name || !d.name.trim()) { this.error("Scheme name is mandatory."); return false; }
            if (!d.startDate || !d.endDate) { this.error("Start and end dates are mandatory."); return false; }
            if (new Date(d.endDate) <= new Date(d.startDate)) { this.error("End date must be after start date."); return false; }
            if (!d.region && !d.applicableDealerTier) { this.error("At least one eligibility dimension (region or tier) is required."); return false; }
            if (!d.slabs || !d.slabs.length) { this.error("At least one rebate slab is required."); return false; }
            // overlap check
            var sorted = d.slabs.slice().sort(function (a, b) { return Number(a.minTarget) - Number(b.minTarget); });
            for (var i = 0; i < sorted.length - 1; i++) {
                var a = sorted[i], b = sorted[i + 1];
                if (Number(a.maxTarget) > 0 && Number(a.maxTarget) >= Number(b.minTarget)) {
                    this.error("Slab overlap detected between " + a.slabNo + " and " + b.slabNo); return false;
                }
            }
            return true;
        },

        _toISODate: function (v) {
            if (!v) return null;
            if (v instanceof Date) return v.toISOString().slice(0, 10);
            // accept yyyy-mm-dd or display string
            var d = new Date(v);
            return isNaN(d.getTime()) ? v : d.toISOString().slice(0, 10);
        },

        /* ---- Save (create or update) ---- */
        onSave: function () {
            if (!this._validate()) { return; }
            var oForm = this.getView().getModel("form");
            var d = oForm.getData();
            var that = this;

            var oScheme = {
                name: d.name, description: d.description, type: d.type, objective: d.objective,
                region: d.region, salesOrg: "1000", distributionChannel: "10", division: "00",
                applicableDealerTier: d.applicableDealerTier, applicableDealerType: d.applicableDealerType,
                productCategory: d.productCategory, productSKU: d.productSKU || "ALL",
                startDate: this._toISODate(d.startDate), endDate: this._toISODate(d.endDate),
                claimDeadline: this._toISODate(d.claimDeadline), returnBufferDays: 7,
                currency: d.currency || "INR", enrollmentType: d.enrollmentType, calculationBasis: d.calculationBasis,
                growthTargetPct: Number(d.growthTargetPct), earlyBirdThresholdPct: Number(d.earlyBirdThresholdPct),
                earlyBirdBonusAmt: Number(d.earlyBirdBonusAmt), overduePenaltyPct: Number(d.overduePenaltyPct)
            };

            this._setBusy(true);
            if (d.mode === "create") {
                this._createScheme(oScheme, d.slabs);
            } else {
                this._updateScheme(d.schemeId, oScheme, d.slabs);
            }
        },

        _createScheme: function (oScheme, aSlabs) {
            var that = this;
            fetch("/odata/v4/rebate/Schemes", {
                method: "POST",
                headers: { "Content-Type": "application/json", "Accept": "application/json" },
                body: JSON.stringify(oScheme)
            }).then(function (r) {
                return r.json().then(function (data) {
                    if (!r.ok) throw new Error((data.error && data.error.message) || "Create failed");
                    return data.ID;
                });
            }).then(function (sNewId) {
                return that._syncSlabs(sNewId, aSlabs, []);
            }).then(function (sId) {
                that._setBusy(false);
                that.toast("Scheme created successfully.");
                that.getODataModel().refresh();
                that.getOwnerComponent().getRouter().navTo("schemeDetail", { schemeId: sId });
            }).catch(function (oErr) {
                that._setBusy(false);
                that.error("Create failed: " + (oErr.message || oErr));
            });
        },

        _updateScheme: function (sId, oScheme, aSlabs) {
            var that = this;
            fetch("/odata/v4/rebate/Schemes(" + sId + ")", {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(oScheme)
            }).then(function (r) {
                if (!r.ok) return r.json().then(function (d) { throw new Error((d.error && d.error.message) || "Update failed"); });
                // fetch existing slab IDs to delete
                return fetch("/odata/v4/rebate/SchemeSlabs?$filter=scheme_ID%20eq%20" + sId + "&$select=ID", { headers: { "Accept": "application/json" } })
                    .then(function (r2) { return r2.json(); });
            }).then(function (oExisting) {
                return that._syncSlabs(sId, aSlabs, (oExisting.value || []).map(function (s) { return s.ID; }));
            }).then(function () {
                that._setBusy(false);
                that.toast("Scheme updated successfully.");
                that.getODataModel().refresh();
                that.getOwnerComponent().getRouter().navTo("schemeDetail", { schemeId: sId });
            }).catch(function (oErr) {
                that._setBusy(false);
                that.error("Update failed: " + (oErr.message || oErr));
            });
        },

        /** Delete old slabs (by ID), then POST all current slabs for the scheme. */
        _syncSlabs: function (sSchemeId, aSlabs, aExistingIds) {
            var deleteChain = Promise.resolve();
            aExistingIds.forEach(function (sSlabId) {
                deleteChain = deleteChain.then(function () {
                    return fetch("/odata/v4/rebate/SchemeSlabs(" + sSlabId + ")", { method: "DELETE" })
                        .then(function (r) { if (!r.ok && r.status !== 204) throw new Error("Slab delete failed"); });
                });
            });
            return deleteChain.then(function () {
                var postChain = Promise.resolve();
                aSlabs.forEach(function (s, i) {
                    var oSlab = {
                        scheme_ID: sSchemeId, slabNo: i + 1,
                        description: s.description || ("Slab " + (i + 1)),
                        minTarget: Number(s.minTarget), maxTarget: Number(s.maxTarget),
                        rebatePct: Number(s.rebatePct), fixedBonus: Number(s.fixedBonus),
                        bonusType: Number(s.fixedBonus) > 0 ? "FLAT" : "NONE",
                        isTopSlab: i === aSlabs.length - 1
                    };
                    postChain = postChain.then(function () {
                        return fetch("/odata/v4/rebate/SchemeSlabs", {
                            method: "POST",
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify(oSlab)
                        }).then(function (r) {
                            if (!r.ok) return r.json().then(function (d) { throw new Error((d.error && d.error.message) || "Slab create failed"); });
                        });
                    });
                });
                return postChain.then(function () { return sSchemeId; });
            });
        },

        onCancel: function () {
            this.getOwnerComponent().getRouter().navTo("schemes");
        }
    });
});
