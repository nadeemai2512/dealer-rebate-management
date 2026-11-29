/****************************************************************************
 * Bootstrap module - executed by SAPUI5 after sap-ui-core.js has loaded.
 *
 * `data-sap-ui-oninit="module:dealerrebate/bootstrap"` triggers this. At that
 * point `sap` is defined, so we can safely create the Shell + ComponentContainer
 * that hosts the UIComponent. (The previous inline <script> ran before the
 * async core was available, throwing "sap is not defined" and leaving the
 * loader on screen forever.)
 ****************************************************************************/
sap.ui.require([
    "sap/m/Shell",
    "sap/ui/core/ComponentContainer"
], function (Shell, ComponentContainer) {
    "use strict";

    function hideLoader() {
        var oLoader = document.getElementById("initLoader");
        if (oLoader) { oLoader.style.display = "none"; }
    }

    function showFatal(sMsg) {
        var oErr = document.getElementById("fatalError");
        if (oErr) {
            var oPre = oErr.querySelector("pre");
            if (oPre) { oPre.textContent = (oPre.textContent ? oPre.textContent + "\n" : "") + sMsg; }
            oErr.style.display = "flex";
        }
        hideLoader();
    }

    try {
        new Shell({
            appWidthLimited: false,
            app: new ComponentContainer({
                name: "dealerrebate",
                height: "100%",
                async: true
            })
        }).placeAt("content");
        hideLoader();
    } catch (e) {
        showFatal((e && e.stack) || String(e));
    }

    // Surface any later UI5 errors so the user never sees a silent blank page.
    sap.ui.getCore().attachEvent("error", function (oEvent) {
        var sMsg = (oEvent.getParameter && oEvent.getParameter("message")) || JSON.stringify(oEvent);
        showFatal(sMsg);
    });
});
