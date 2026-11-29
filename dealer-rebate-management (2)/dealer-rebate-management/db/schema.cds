namespace db;

using { cuid, managed } from '@sap/cds/common';

/****************************************************************************
 *  Dealer Rebate Management System - Core Data Model
 *
 *  Domains: Schemes, Slabs, Dealers, Enrollments, Sales Transactions,
 *  Rebate Calculations, Claims, Disputes, Approvals, Settlements,
 *  Notifications and Audit Logs.
 *
 *  Money values are Decimal(15,2); percentages are Decimal(7,4).
 ****************************************************************************/

/**************************************************************************
 *  Reference / master data
 **************************************************************************/
entity Regions : cuid {
  code        : String(10);  // NORTH / SOUTH / EAST / WEST / CENTRAL
  name        : String(50);
}

entity DealerTiers : cuid {
  code        : String(10);  // PLATINUM / GOLD / SILVER / BRONZE
  rank        : Integer;
}

/**************************************************************************
 *  Scheme configuration
 **************************************************************************/
entity Schemes : managed {
  key ID            : UUID;

  schemeNo          : String(20);            // human friendly business key
  name              : String(120);
  description       : String(500);
  type              : String(30);            // VOLUME / VALUE / GROWTH / EARLY_BIRD / TARGET / PRODUCT / LOYALTY / SEASONAL / COMBINATION / SPECIAL
  objective         : String(255);

  // Sales-area eligibility
  region            : String(10);            // NORTH / SOUTH / EAST / WEST / CENTRAL
  salesOrg          : String(10);
  distributionChannel : String(10);
  division          : String(10);

  // Dealer eligibility
  applicableDealerType  : String(20);
  applicableDealerTier  : String(10);

  // Product scope
  productCategory   : String(40);
  productSKU        : String(40);

  // Dates
  startDate         : Date;
  endDate           : Date;
  claimDeadline     : Date;
  returnBufferDays  : Integer default 7;

  // Currency + configuration
  currency          : String(3)  default 'INR';
  enrollmentType    : String(10) default 'MANUAL';   // AUTO / MANUAL
  calculationBasis  : String(10) default 'VALUE';     // VALUE / QUANTITY / TONNAGE

  // Growth + early-bird + compliance rules
  growthTargetPct        : Decimal(7,4) default 110;  // e.g. 110 -> +10% over baseline
  earlyBirdThresholdPct  : Decimal(7,4) default 50;   // % of target to hit in month 1
  earlyBirdBonusAmt      : Decimal(15,2) default 0;
  overdueDaysThreshold   : Integer default 30;
  overduePenaltyPct      : Decimal(7,4) default 0.5;  // 0.5% deduction
  taxExclusionPct        : Decimal(7,4) default 0;
  freightExclusionPct    : Decimal(7,4) default 0;

  // Lifecycle
  status            : String(20) default 'DRAFT';
  approvalStatus    : String(20) default 'PENDING';  // PENDING / APPROVED / REJECTED

  // Composition: slabs belong to a scheme
  slabs             : Composition of SchemeSlabs on slabs.scheme = $self;

  // Aggregations exposed for dashboards (read-only, computed in handlers)
  totalEnrolledDealers : Integer;            // filled by custom handler
  totalProjectedRebate : Decimal(15,2);
}

entity SchemeSlabs : cuid {
  key ID            : UUID;
  scheme            : Association to Schemes;
  slabNo            : Integer;
  description       : String(120);
  minTarget         : Decimal(15,2);
  maxTarget         : Decimal(15,2);         // 0 means unbounded (above)
  rebatePct         : Decimal(7,4);          // e.g. 2.0000
  fixedBonus        : Decimal(15,2) default 0;
  bonusType         : String(20) default 'NONE';   // NONE / FLAT / PCT_OF_LIFTING
  isTopSlab         : Boolean default false;
}

/**************************************************************************
 *  Dealers
 **************************************************************************/
entity Dealers : managed {
  key ID            : UUID;
  dealerCode        : String(20);
  name              : String(120);
  tier              : String(10);            // PLATINUM / GOLD / SILVER / BRONZE
  region            : String(10);
  salesOrg          : String(10);
  distributionChannel : String(10);
  division          : String(10);
  dealerType        : String(20);
  customerNo        : String(10);            // S/4HANA customer number
  creditStatus      : String(20) default 'GOOD';  // GOOD / BLOCKED / WATCH
  contactEmail      : String(120);
  contactPhone      : String(30);
  isActive          : Boolean default true;
  historicalSales   : Decimal(15,2) default 0;     // same quarter previous year
  overdueInvoices   : Decimal(15,2) default 0;     // outstanding overdue amount
}

/**************************************************************************
 *  Enrollment: dealer participation in a scheme
 **************************************************************************/
entity Enrollments : managed {
  key ID            : UUID;
  scheme            : Association to Schemes;
  dealer            : Association to Dealers;
  status            : String(20) default 'ENROLLED';  // INVITED / ENROLLED / OPTED_OUT / TERMINATED

  consentGiven      : Boolean default false;
  consentDate       : Date;
  consentText       : String(500);

  baselineSales     : Decimal(15,2);   // snapshot of historical sales at enrollment
  target            : Decimal(15,2);   // baseline * growthTargetPct
  targetLocked      : Boolean default true;

  enrolledBy        : String(60);
  enrolledOn        : DateTime;

  // Live progress (computed from sales transactions in handlers)
  eligibleLifting   : Decimal(15,2);
  achievementPct    : Decimal(7,4);
  currentSlabNo     : Integer;
  currentRebatePct  : Decimal(7,4);
  projectedRebate   : Decimal(15,2);
  remainingTarget   : Decimal(15,2);

  // uniqueness: a dealer may enroll once per scheme
  uniqueEnrollment  : String;            // schemeID|dealerID - enforced in handler
}

/**************************************************************************
 *  Sales transactions (invoices + returns)
 **************************************************************************/
entity SalesTransactions : managed {
  key ID            : UUID;
  dealer            : Association to Dealers;
  scheme            : Association to Schemes;   // null when generic sales
  invoiceNo         : String(30);
  transactionType   : String(10);               // SALES / RETURN
  billingDate       : Date;
  productCategory   : String(40);
  productSKU        : String(40);
  quantity          : Decimal(15,3) default 0;
  grossAmount       : Decimal(15,2);            // gross billing value
  taxAmount         : Decimal(15,2) default 0;
  freightAmount     : Decimal(15,2) default 0;
  returnAmount      : Decimal(15,2) default 0;
  cancelled         : Boolean default false;
  isEligible        : Boolean default true;
  netEligibleAmount : Decimal(15,2);            // computed & stored by handler
  postedBy          : String(60);
  postedOn          : DateTime;
}

/**************************************************************************
 *  Rebate calculation (period-end result per enrollment)
 **************************************************************************/
entity RebateCalculations : managed {
  key ID            : UUID;
  enrollment        : Association to Enrollments;
  scheme            : Association to Schemes;
  dealer            : Association to Dealers;

  // Inputs / lifting breakdown
  grossEligibleBilling : Decimal(15,2);
  salesReturns         : Decimal(15,2);
  taxExclusion         : Decimal(15,2);
  freightExclusion     : Decimal(15,2);
  netEligibleLifting   : Decimal(15,2);

  // Slab resolution
  achievedSlabNo       : Integer;
  achievedRebatePct    : Decimal(7,4);

  // Components
  baseRebate           : Decimal(15,2);   // netEligibleLifting * rebatePct
  fixedBonus           : Decimal(15,2);
  growthIncentive      : Decimal(15,2);
  earlyBirdBonus       : Decimal(15,2);
  penaltyDeduction     : Decimal(15,2);
  otherDeductions      : Decimal(15,2) default 0;

  finalRebate          : Decimal(15,2);   // base + bonus + growth + earlybird - penalty - other
  currency             : String(3)  default 'INR';

  status               : String(20) default 'DRAFT';   // DRAFT / CALCULATED
  version              : Integer default 1;
  calculatedBy         : String(60);
  calculatedOn         : DateTime;
}

/**************************************************************************
 *  Claims (dealer rebate claim) -> workflow -> settlement
 **************************************************************************/
entity Claims : managed {
  key ID            : UUID;
  claimNo           : String(20);
  calculation       : Association to RebateCalculations;
  scheme            : Association to Schemes;
  dealer            : Association to Dealers;

  claimAmount       : Decimal(15,2);          // = calculation.finalRebate
  approvedAmount    : Decimal(15,2);
  status            : String(25) default 'PENDING_DEALER_CONFIRMATION';
        // PENDING_DEALER_CONFIRMATION / CONFIRMED / DISPUTED / UNDER_REVIEW
        // / APPROVED / REJECTED / SETTLEMENT_PENDING / SETTLED

  dealerConfirmedOn : DateTime;
  disputeFlag       : Boolean default false;

  disputes          : Composition of Disputes   on disputes.claim   = $self;
  approvals         : Composition of Approvals  on approvals.claim  = $self;
  settlement        : Association to Settlements;
}

entity Disputes : managed {
  key ID            : UUID;
  claim             : Association to Claims;
  disputeType       : String(30);
        // MISSING_INVOICE / INCORRECT_SALES / INCORRECT_RETURN
        // / INCORRECT_REBATE_PCT / INCORRECT_TARGET / INCORRECT_BONUS
        // / INCORRECT_DEDUCTION / OTHER
  description       : String(500);
  disputedAmount    : Decimal(15,2);
  invoiceNo         : String(30);
  comments          : String(500);
  status            : String(20) default 'OPEN';   // OPEN / UNDER_REVIEW / RESOLVED / REJECTED
  raisedBy          : String(60);
  raisedOn          : DateTime;
  supportingDoc     : String(255);               // uploaded file name / ref
}

entity Approvals : managed {
  key ID            : UUID;
  claim             : Association to Claims;
  level             : String(10);                // AUTO / L1 / L2
  approverRole      : String(40);                // Regional Sales Manager / Finance Controller
  approverName      : String(80);
  decision          : String(15) default 'PENDING';  // PENDING / APPROVED / REJECTED / SENT_BACK
  comments          : String(500);
  decidedOn         : DateTime;
}

/**************************************************************************
 *  Settlement (S/4HANA credit memo) - mock integration
 **************************************************************************/
entity Settlements : managed {
  key ID            : UUID;
  claim             : Association to Claims;
  scheme            : Association to Schemes;
  dealer            : Association to Dealers;
  settlementAmount  : Decimal(15,2);
  currency          : String(3)  default 'INR';
  status            : String(25) default 'SETTLEMENT_PENDING';
        // APPROVED / SETTLEMENT_PENDING / REQUEST_CREATED / PROCESSING
        // / POSTED / SETTLED / FAILED / REPROCESSING
  creditMemoRequestNo : String(20);
  creditMemoNo        : String(20);
  financeRef          : String(40);
  settlementDate      : Date;
  integrationMessage  : String(500);
  initiatedBy         : String(60);
  initiatedOn         : DateTime;
}

/**************************************************************************
 *  Notifications + audit
 **************************************************************************/
entity Notifications : managed {
  key ID            : UUID;
  recipientRole     : String(20);   // DEALER / SCHEME_MANAGER / REGIONAL_MANAGER / FINANCE
  recipientId       : String(40);   // dealer ID or user name
  category          : String(30);   // SCHEME / ENROLLMENT / REBATE / CLAIM / APPROVAL / SETTLEMENT
  title             : String(120);
  message           : String(500);
  relatedEntity     : String(40);
  relatedId         : String(40);
  isRead            : Boolean default false;
}

entity AuditLogs : managed {
  key ID            : UUID;
  entity            : String(40);
  entityId          : String(40);
  action            : String(30);   // CREATE / UPDATE / DELETE / SUBMIT / APPROVE / REJECT ...
  details           : String(500);
  performedBy       : String(60);
  performedOn       : DateTime;
}

