sap.ui.define([
    "sap/ui/core/library",
    "sap/ui/model/odata/type/DateTime"
], function (coreLib) {
    "use strict";

    var ValueState = coreLib.ValueState;

    return {

        /**
         * Format a number as Indian currency (no symbol clutter, lakh-friendly).
         */
        currency: function (vValue, sCurrency) {
            if (vValue === null || vValue === undefined || vValue === "" || isNaN(Number(vValue))) {
                return "0";
            }
            var n = Number(vValue);
            var s = n.toLocaleString("en-IN", { maximumFractionDigits: 2, minimumFractionDigits: 0 });
            return sCurrency ? (sCurrency + " " + s) : s;
        },

        /** Plain number with thousands separators. */
        number: function (vValue) {
            if (vValue === null || vValue === undefined || vValue === "" || isNaN(Number(vValue))) return "0";
            return Number(vValue).toLocaleString("en-IN", { maximumFractionDigits: 2 });
        },

        /** Percentage value already in 0-100 (or 0-1 if ratio). */
        percent: function (vValue, bRatio) {
            if (vValue === null || vValue === undefined || vValue === "" || isNaN(Number(vValue))) return "0%";
            var n = Number(vValue);
            if (bRatio) n = n * 100;
            return n.toFixed(n % 1 === 0 ? 0 : 2) + "%";
        },

        /** ISO date / datetime -> dd MMM yyyy. */
        date: function (vValue) {
            if (!vValue) return "";
            var d = new Date(vValue);
            if (isNaN(d.getTime())) return String(vValue);
            return d.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
        },

        /** ISO datetime -> dd MMM yyyy, HH:mm. */
        dateTime: function (vValue) {
            if (!vValue) return "";
            var d = new Date(vValue);
            if (isNaN(d.getTime())) return String(vValue);
            return d.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }) +
                   ", " + d.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" });
        },

        /** Scheme status -> Fiori ValueState for chips/objects. */
        schemeStatusState: function (sStatus) {
            switch (sStatus) {
                case "ACTIVE": return ValueState.Success;
                case "DRAFT": return ValueState.None;
                case "UNDER_APPROVAL": return ValueState.Warning;
                case "APPROVED": return ValueState.Information;
                case "CLOSED": return ValueState.None;
                case "CALCULATED": return ValueState.Information;
                case "SETTLED": return ValueState.Success;
                case "REJECTED": return ValueState.Error;
                case "SUSPENDED":
                case "CANCELLED":
                case "EXPIRED": return ValueState.Error;
                default: return ValueState.None;
            }
        },

        /** Claim status -> ValueState. */
        claimStatusState: function (sStatus) {
            switch (sStatus) {
                case "SETTLED": return ValueState.Success;
                case "APPROVED": return ValueState.Success;
                case "REJECTED": return ValueState.Error;
                case "DISPUTED": return ValueState.Error;
                case "UNDER_REVIEW": return ValueState.Warning;
                case "SETTLEMENT_PENDING": return ValueState.Warning;
                case "CONFIRMED": return ValueState.Information;
                case "PENDING_DEALER_CONFIRMATION": return ValueState.None;
                default: return ValueState.None;
            }
        },

        /** Settlement status -> ValueState. */
        settlementStatusState: function (sStatus) {
            switch (sStatus) {
                case "SETTLED":
                case "POSTED": return ValueState.Success;
                case "FAILED": return ValueState.Error;
                case "REPROCESSING":
                case "PROCESSING":
                case "REQUEST_CREATED":
                case "SETTLEMENT_PENDING": return ValueState.Warning;
                default: return ValueState.None;
            }
        },

        /** Approval decision -> ValueState. */
        approvalState: function (sDecision) {
            switch (sDecision) {
                case "APPROVED": return ValueState.Success;
                case "REJECTED": return ValueState.Error;
                case "SENT_BACK": return ValueState.Warning;
                default: return ValueState.None; // PENDING
            }
        },

        /** Turn a snake-case status into Title Case text. */
        titleCase: function (sValue) {
            if (!sValue) return "";
            return String(sValue).replace(/_/g, " ").toLowerCase()
                .replace(/\b\w/g, function (c) { return c.toUpperCase(); });
        },

        /** Eligible-lifting slab label, e.g. "Slab 2 (4%)". */
        slabLabel: function (iSlabNo, vRebatePct) {
            if (!iSlabNo) return "—";
            return "Slab " + iSlabNo + (vRebatePct ? " (" + Number(vRebatePct) + "%)" : "");
        },

        /** Boolean -> Yes/No. */
        yesNo: function (vValue) {
            return (vValue === true || vValue === "true") ? "Yes" : "No";
        },

        /** Progress percentage clamped 0..100 for progress indicators. */
        progressClamped: function (vValue, bRatio) {
            if (vValue === null || vValue === undefined || vValue === "" || isNaN(Number(vValue))) return 0;
            var n = Number(vValue);
            if (bRatio) n = n * 100;
            return Math.max(0, Math.min(100, n));
        },

        /** Remaining-target gap message. */
        gapMessage: function (vRemaining, sEndDate) {
            var n = Number(vRemaining);
            if (!isNaN(n) && n <= 0) return "Target achieved.";
            var s = isNaN(n) ? "" : "₹ " + n.toLocaleString("en-IN", { maximumFractionDigits: 0 });
            var d = sEndDate ? new Date(sEndDate).toLocaleDateString("en-IN", { day: "2-digit", month: "short" }) : "";
            return "You need " + s + " more eligible purchases" + (d ? " before " + d : "") + " to unlock the next rebate slab.";
        },

        /* ---- Scheme lifecycle action visibility ----
         * Controller-method formatters are not resolved for `visible` bindings
         * inside OData V4 list items, so these live on the formatter model
         * (the same model that drives the status text/state bindings, which
         * DO evaluate correctly per row). */
        canSubmit:    function (s) { return s === "DRAFT" || s === "REJECTED"; },
        canApprove:   function (s) { return s === "UNDER_APPROVAL"; },
        canPublish:   function (s) { return s === "APPROVED"; },
        canClose:     function (s) { return s === "ACTIVE"; },
        canCalculate: function (s) { return s === "ACTIVE" || s === "CLOSED"; },
        canDelete:    function (s) { return s === "DRAFT" || s === "REJECTED"; }
    };
});
