using db from '../db/schema';

/****************************************************************************
 *  Dealer Rebate Management - OData V4 service
 ****************************************************************************/
service RebateService {

    /* ---- Scheme configuration ---- */
    @cds.redirection.target
    entity Schemes as projection on db.Schemes actions {
        action submitScheme();
        action approveScheme();
        action rejectScheme(comment : String);
        action publishScheme();
        action closeScheme();
        action calculateSchemeRebates();
        action enrollDealer(dealerID : UUID, consent : Boolean);
        action unenrollDealer();
    };
    entity SchemeSlabs        as projection on db.SchemeSlabs;
    entity Regions            as projection on db.Regions;
    entity DealerTiers        as projection on db.DealerTiers;

    /* ---- Master / participation ---- */
    @cds.redirection.target
    entity Dealers            as projection on db.Dealers;
    entity Enrollments        as projection on db.Enrollments;

    /* ---- Sales ---- */
    entity SalesTransactions  as projection on db.SalesTransactions;

    /* ---- Calculation -> claim -> workflow -> settlement ---- */
    entity RebateCalculations as projection on db.RebateCalculations;
    @cds.redirection.target
    entity Claims as projection on db.Claims actions {
        action confirmClaim();
        action raiseDispute(disputeType : String, description : String,
                            disputedAmount : Decimal(15,2), invoiceNo : String, comments : String);
        action approveClaim(approverRole : String, approverName : String, comments : String);
        action rejectClaim(approverRole : String, approverName : String, comments : String);
    };
    entity Disputes           as projection on db.Disputes;
    entity Approvals          as projection on db.Approvals;
    entity Settlements as projection on db.Settlements actions {
        action retrySettlement();
    };

    /* ---- Support ---- */
    entity Notifications      as projection on db.Notifications;
    entity AuditLogs          as projection on db.AuditLogs;

    /* ---- Aggregated dashboard KPI (read-only, computed in handler) ----
       One row per dashboard; the entire entity is served by a custom READ
       handler, so there is no backing table and no persistence ambiguity.
    */
    entity DashboardKPIs @readonly {
        key dashboardType : String(20);   // SCHEME_MANAGER / DEALER / REGIONAL / FINANCE
        key scopeId       : String(40);   // dealerID / region / 'ALL'

        // scheme-manager block
        totalSchemes        : Integer;
        draftSchemes        : Integer;
        activeSchemes       : Integer;
        pendingApproval     : Integer;
        publishedSchemes    : Integer;
        closedSchemes       : Integer;
        totalEnrolledDealers: Integer;
        totalProjectedRebate: Decimal(15,2);
        totalCalculatedRebate: Decimal(15,2);
        totalSettledRebate  : Decimal(15,2);
        pendingClaims       : Integer;
        disputedClaims      : Integer;

        // dealer block
        availableSchemes    : Integer;
        enrolledSchemes     : Integer;
        totalTarget         : Decimal(15,2);
        eligibleLifting     : Decimal(15,2);
        achievementPct      : Decimal(7,4);
        currentSlabNo       : Integer;
        projectedRebate     : Decimal(15,2);
        pendingClaimsDealer : Integer;
        settledClaimsDealer : Integer;

        // regional block
        totalDealers        : Integer;
        regionalSales       : Decimal(15,2);
        pendingApprovals    : Integer;

        // finance block
        totalRebateLiability: Decimal(15,2);
        approvedClaims      : Integer;
        pendingSettlement   : Integer;
        settledRebate       : Decimal(15,2);
        failedSettlement    : Integer;
    }

    /* ---- Unbound actions / functions ---- */
    action refreshEnrollmentProgress(schemeID : UUID, dealerID : UUID) returns Enrollments;
    function getDashboardKPI(dashboardType : String, scopeId : String) returns DashboardKPIs;
    function dealerPortalSchemes(dealerID : UUID) returns Schemes;
}
