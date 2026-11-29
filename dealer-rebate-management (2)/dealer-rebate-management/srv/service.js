/****************************************************************************
 *  Dealer Rebate Management - Service handlers (CAP cds 10, ApplicationService)
 *
 *  Implements the full business lifecycle:
 *    scheme config -> approval -> publish -> dealer enrollment ->
 *    sales lifting -> slab resolution -> rebate calculation ->
 *    claim confirm/dispute -> approval workflow -> S/4HANA settlement
 *
 *  All money math is done here (not in the UI). Settlement to S/4HANA is
 *  mocked because no real backend is reachable; the mock returns
 *  deterministic credit-memo document numbers.
 ****************************************************************************/
const cds = require('@sap/cds');

const LOGGED_IN_USER = 'scheme.manager@demo';   // demo principal (no real auth in sandbox)

class RebateService extends cds.ApplicationService {
  async init() {
    const {
      Schemes, SchemeSlabs, Dealers, Enrollments, SalesTransactions,
      RebateCalculations, Claims, Disputes, Approvals, Settlements,
      Notifications, AuditLogs, DashboardKPIs,
    } = this.entities;

    /* ===================================================================
     *  Small helpers
     * =================================================================== */
    const now = () => new Date().toISOString();
    const num = v => (v === null || v === undefined || v === '' || isNaN(Number(v))) ? 0 : Number(v);
    const round2 = v => Math.round((num(v) + Number.EPSILON) * 100) / 100;

    const notify = async (role, recipientId, category, title, message, relatedEntity, relatedId) =>
      INSERT.into(Notifications).entries({
        recipientRole: role, recipientId, category, title, message,
        relatedEntity: relatedEntity || '', relatedId: relatedId || '', isRead: false,
      });

    const audit = async (entity, entityId, action, details, performedBy) =>
      INSERT.into(AuditLogs).entries({
        entity, entityId, action, details, performedBy: performedBy || LOGGED_IN_USER, performedOn: now(),
      });

    class BusinessError extends Error {
      constructor(message, code = 400) { super(message); this.code = code; }
    }

    /* ===================================================================
     *  Lifting + slab math
     * =================================================================== */

    /** Net eligible lifting for one dealer under one scheme, from sales txns. */
    const computeLifting = async (schemeID, dealerID) => {
      const txns = await SELECT.columns(
        'transactionType', 'grossAmount', 'taxAmount', 'freightAmount',
        'returnAmount', 'cancelled', 'isEligible'
      ).from(SalesTransactions)
       .where({ scheme_ID: schemeID, dealer_ID: dealerID });

      let grossEligible = 0, returns = 0, tax = 0, freight = 0;
      for (const t of txns) {
        if (t.cancelled || !t.isEligible) continue;
        if (t.transactionType === 'RETURN') {
          returns += num(t.returnAmount || t.grossAmount);
          continue;
        }
        grossEligible += num(t.grossAmount);
        tax += num(t.taxAmount);
        freight += num(t.freightAmount);
      }
      return {
        grossEligibleBilling: round2(grossEligible),
        salesReturns: round2(returns),
        taxExclusion: round2(tax),
        freightExclusion: round2(freight),
        netEligibleLifting: round2(grossEligible - returns - tax - freight),
      };
    };

    /** Resolve which slab a given lifting falls into. */
    const resolveSlab = async (schemeID, lifting) => {
      const slabs = await SELECT.from(SchemeSlabs)
        .where({ scheme_ID: schemeID }).orderBy('slabNo asc');
      if (!slabs.length) return { achievedSlabNo: 0, achievedRebatePct: 0, fixedBonus: 0, slabs };
      let hit = { achievedSlabNo: 0, achievedRebatePct: 0, fixedBonus: 0, slabs };
      for (const s of slabs) {
        const min = num(s.minTarget), max = num(s.maxTarget);
        const upper = max > 0 ? max : Infinity;
        if (lifting >= min && lifting <= upper) {
          hit = { achievedSlabNo: s.slabNo, achievedRebatePct: num(s.rebatePct),
                  fixedBonus: num(s.fixedBonus), slabs };
        }
      }
      return hit;
    };

    /* ===================================================================
     *  Enrollment progress (live KPI for dealer dashboard)
     * =================================================================== */
    const refreshEnrollmentProgressImpl = async (schemeID, dealerID) => {
      const enr = await SELECT.one.from(Enrollments)
        .where({ scheme_ID: schemeID, dealer_ID: dealerID });
      if (!enr) throw new BusinessError('Enrollment not found', 404);

      const lift = await computeLifting(schemeID, dealerID);
      const slab = await resolveSlab(schemeID, lift.netEligibleLifting);
      const target = num(enr.target);
      const achievementPct = target > 0 ? round2((lift.netEligibleLifting / target) * 10000) / 100 : 0;
      const baseRebate = round2(lift.netEligibleLifting * slab.achievedRebatePct / 100);
      const projectedRebate = round2(baseRebate + slab.fixedBonus);
      const remainingTarget = round2(Math.max(0, target - lift.netEligibleLifting));

      await UPDATE(Enrollments).set({
        eligibleLifting: lift.netEligibleLifting, achievementPct,
        currentSlabNo: slab.achievedSlabNo, currentRebatePct: slab.achievedRebatePct,
        projectedRebate, remainingTarget,
      }).where({ ID: enr.ID });

      return { ...enr, eligibleLifting: lift.netEligibleLifting,
        grossEligibleBilling: lift.grossEligibleBilling, salesReturns: lift.salesReturns,
        taxExclusion: lift.taxExclusion, freightExclusion: lift.freightExclusion,
        netEligibleLifting: lift.netEligibleLifting, achievementPct,
        currentSlabNo: slab.achievedSlabNo, currentRebatePct: slab.achievedRebatePct,
        projectedRebate, remainingTarget };
    };

    /* ===================================================================
     *  Full rebate calculation (period-end)
     * =================================================================== */
    const calculateRebateForEnrollment = async (enrollmentID, performedBy) => {
      const enr = await SELECT.one.from(Enrollments).where({ ID: enrollmentID });
      if (!enr) throw new BusinessError('Enrollment not found', 404);
      const scheme = await SELECT.one.from(Schemes).where({ ID: enr.scheme_ID });
      if (!scheme) throw new BusinessError('Scheme not found', 404);

      const lift = await computeLifting(enr.scheme_ID, enr.dealer_ID);
      const slab = await resolveSlab(enr.scheme_ID, lift.netEligibleLifting);
      const baseRebate = round2(lift.netEligibleLifting * slab.achievedRebatePct / 100);

      const growthTarget = num(scheme.growthTargetPct) || 110;
      const growthIncentive = (lift.netEligibleLifting > num(enr.target))
        ? round2((lift.netEligibleLifting - num(enr.target)) * (growthTarget - 100) / 100 / 100) : 0;

      const ebThreshold = num(scheme.earlyBirdThresholdPct) || 50;
      const earlyBirdBonus = (num(enr.achievementPct) >= ebThreshold && num(scheme.earlyBirdBonusAmt) > 0)
        ? round2(scheme.earlyBirdBonusAmt) : 0;

      const dealer = await SELECT.one.from(Dealers).where({ ID: enr.dealer_ID });
      const overdue = num(dealer && dealer.overdueInvoices);
      const penaltyDeduction = (overdue > 0)
        ? round2(baseRebate * num(scheme.overduePenaltyPct) / 100) : 0;

      const finalRebate = round2(baseRebate + slab.fixedBonus + growthIncentive
        + earlyBirdBonus - penaltyDeduction);

      // upsert calculation
      const existing = await SELECT.one.from(RebateCalculations).where({ enrollment_ID: enrollmentID });
      const payload = {
        enrollment_ID: enrollmentID, scheme_ID: enr.scheme_ID, dealer_ID: enr.dealer_ID,
        grossEligibleBilling: lift.grossEligibleBilling, salesReturns: lift.salesReturns,
        taxExclusion: lift.taxExclusion, freightExclusion: lift.freightExclusion,
        netEligibleLifting: lift.netEligibleLifting,
        achievedSlabNo: slab.achievedSlabNo, achievedRebatePct: slab.achievedRebatePct,
        baseRebate, fixedBonus: slab.fixedBonus, growthIncentive, earlyBirdBonus,
        penaltyDeduction, otherDeductions: 0, finalRebate, currency: scheme.currency,
        status: 'CALCULATED', version: existing ? (existing.version + 1) : 1,
        calculatedBy: performedBy, calculatedOn: now(),
      };
      let calcID;
      if (existing) {
        await UPDATE(RebateCalculations).set(payload).where({ ID: existing.ID });
        calcID = existing.ID;
      } else {
        calcID = cds.utils.uuid();
        await INSERT.into(RebateCalculations).entries({ ID: calcID, ...payload });
      }

      // refresh / create claim
      const claimNo = `CLM-${enr.dealer_ID.slice(0, 8).toUpperCase()}-${scheme.schemeNo}`;
      const claimExisting = await SELECT.one.from(Claims).where({ calculation_ID: calcID });
      let claimID;
      if (claimExisting) {
        if (!['CONFIRMED', 'DISPUTED', 'UNDER_REVIEW', 'APPROVED', 'REJECTED',
              'SETTLEMENT_PENDING', 'SETTLED'].includes(claimExisting.status)) {
          await UPDATE(Claims).set({ claimAmount: finalRebate,
            status: 'PENDING_DEALER_CONFIRMATION' }).where({ ID: claimExisting.ID });
        } else {
          await UPDATE(Claims).set({ claimAmount: finalRebate }).where({ ID: claimExisting.ID });
        }
        claimID = claimExisting.ID;
      } else {
        claimID = cds.utils.uuid();
        await INSERT.into(Claims).entries({
          ID: claimID, calculation_ID: calcID, scheme_ID: enr.scheme_ID, dealer_ID: enr.dealer_ID,
          claimNo, claimAmount: finalRebate, approvedAmount: 0,
          status: 'PENDING_DEALER_CONFIRMATION', disputeFlag: false,
        });
      }

      await notify('DEALER', enr.dealer_ID, 'REBATE', 'Rebate calculated',
        `Your rebate for scheme ${scheme.name} has been calculated. Final amount: ${scheme.currency} ${finalRebate}. Please confirm or raise a dispute.`,
        'Claim', claimID);

      return { calcID, claimID, finalRebate };
    };

    /* ===================================================================
     *  Eligibility helpers
     * =================================================================== */
    const isDealerEligible = (dealer, scheme) => {
      if (scheme.applicableDealerTier && scheme.applicableDealerTier !== dealer.tier)
        return { ok: false, reason: `tier ${dealer.tier} not in ${scheme.applicableDealerTier}` };
      if (scheme.region && scheme.region !== dealer.region)
        return { ok: false, reason: `region ${dealer.region} not in ${scheme.region}` };
      if (scheme.applicableDealerType && scheme.applicableDealerType !== dealer.dealerType)
        return { ok: false, reason: 'dealer type mismatch' };
      if (dealer.creditStatus === 'BLOCKED')
        return { ok: false, reason: 'dealer credit blocked' };
      if (!dealer.isActive)
        return { ok: false, reason: 'dealer inactive' };
      return { ok: true };
    };

    const eligibleDealersForScheme = async (scheme) => {
      const dealers = await SELECT.from(Dealers).where({ isActive: true });
      return dealers.filter(d => isDealerEligible(d, scheme).ok);
    };

    /* ===================================================================
     *  Settlement (mock S/4HANA credit memo)
     * =================================================================== */
    const initiateSettlementImpl = async (claimID, performedBy) => {
      const c = await SELECT.one.from(Claims).where({ ID: claimID });
      if (!c) throw new BusinessError('Claim not found', 404);
      const scheme = await SELECT.one.from(Schemes).where({ ID: c.scheme_ID });
      const dealer = await SELECT.one.from(Dealers).where({ ID: c.dealer_ID });

      const creditMemoRequestNo = `8000${Math.floor(1000 + Math.random() * 8999)}`;
      const creditMemoNo = `9000${Math.floor(1000 + Math.random() * 8999)}`;

      const existing = await SELECT.one.from(Settlements).where({ claim_ID: claimID });
      const amount = num(c.approvedAmount) || num(c.claimAmount);
      const payload = {
        claim_ID: claimID, scheme_ID: c.scheme_ID, dealer_ID: c.dealer_ID,
        settlementAmount: amount, currency: scheme ? scheme.currency : 'INR',
        status: 'SETTLED', creditMemoRequestNo, creditMemoNo,
        financeRef: `S4-CM-${creditMemoNo}`,
        settlementDate: new Date().toISOString().slice(0, 10),
        integrationMessage: 'Credit memo request created and posted via S/4HANA API_CREDIT_MEMO_REQUEST_SRV (mock).',
        initiatedBy: performedBy || LOGGED_IN_USER, initiatedOn: now(),
      };
      let settlementID;
      if (existing) {
        await UPDATE(Settlements).set(payload).where({ ID: existing.ID });
        settlementID = existing.ID;
      } else {
        settlementID = cds.utils.uuid();
        await INSERT.into(Settlements).entries({ ID: settlementID, ...payload });
      }

      await UPDATE(Claims).set({ status: 'SETTLED' }).where({ ID: claimID });
      await UPDATE(Schemes).set({ status: 'SETTLED' })
        .where({ ID: c.scheme_ID, status: 'CALCULATED' });

      await notify('DEALER', c.dealer_ID, 'SETTLEMENT', 'Rebate settled',
        `Your rebate claim ${c.claimNo} has been settled. Credit memo ${creditMemoNo} posted. Amount ${payload.currency} ${payload.settlementAmount}.`,
        'Settlement', settlementID);
      await notify('FINANCE', 'ALL', 'SETTLEMENT', 'Credit memo posted',
        `Credit memo ${creditMemoNo} posted for claim ${c.claimNo} (dealer ${dealer ? dealer.name : ''}).`,
        'Settlement', settlementID);
      await audit('Settlements', settlementID, 'SETTLE', `Credit memo ${creditMemoNo} posted`, performedBy);
      return settlementID;
    };

    /* ===================================================================
     *  Validate scheme before publish / submit
     * =================================================================== */
    const validateSchemeForPublish = async (schemeID, { requireApproval }) => {
      const s = await SELECT.one.from(Schemes).where({ ID: schemeID });
      if (!s) throw new BusinessError('Scheme not found', 404);
      if (requireApproval && s.approvalStatus !== 'APPROVED')
        throw new BusinessError('Scheme must be approved before publishing');
      const slabs = await SELECT.from(SchemeSlabs).where({ scheme_ID: schemeID }).orderBy('slabNo asc');
      if (!slabs.length) throw new BusinessError('Scheme has no slabs configured');
      for (let i = 0; i < slabs.length - 1; i++) {
        const a = slabs[i], b = slabs[i + 1];
        if (num(a.maxTarget) > num(b.minTarget))
          throw new BusinessError(`Slab ${a.slabNo} and ${b.slabNo} overlap`);
      }
      if (!s.region && !s.applicableDealerTier)
        throw new BusinessError('At least one eligibility dimension must be set');
      return true;
    };

    /* ===================================================================
     *  Scheme lifecycle actions (bound to Schemes)
     * =================================================================== */
    this.on('submitScheme', async (req) => {
      const s = await SELECT.one.from(Schemes).where({ ID: req.params[0].ID });
      if (!s) throw new BusinessError('Scheme not found', 404);
      if (s.status !== 'DRAFT' && s.status !== 'REJECTED')
        throw new BusinessError(`Scheme in status ${s.status} cannot be submitted`);
      await validateSchemeForPublish(req.params[0].ID, { requireApproval: false });
      await UPDATE(Schemes).set({ status: 'UNDER_APPROVAL', approvalStatus: 'PENDING' }).where({ ID: s.ID });
      await notify('SCHEME_MANAGER', 'ALL', 'SCHEME', 'Scheme submitted for approval',
        `Scheme ${s.name} (${s.schemeNo}) submitted for approval.`, 'Scheme', s.ID);
      await audit('Schemes', s.ID, 'SUBMIT', 'Scheme submitted for approval', req.user && req.user.id);
      return;
    });

    this.on('approveScheme', async (req) => {
      const s = await SELECT.one.from(Schemes).where({ ID: req.params[0].ID });
      if (!s) throw new BusinessError('Scheme not found', 404);
      if (s.status !== 'UNDER_APPROVAL')
        throw new BusinessError('Only schemes under approval can be approved');
      await UPDATE(Schemes).set({ status: 'APPROVED', approvalStatus: 'APPROVED' }).where({ ID: s.ID });
      await notify('SCHEME_MANAGER', 'ALL', 'SCHEME', 'Scheme approved',
        `Scheme ${s.name} approved and ready to publish.`, 'Scheme', s.ID);
      await audit('Schemes', s.ID, 'APPROVE', 'Scheme approved', req.user && req.user.id);
      return;
    });

    this.on('rejectScheme', async (req) => {
      const s = await SELECT.one.from(Schemes).where({ ID: req.params[0].ID });
      if (!s) throw new BusinessError('Scheme not found', 404);
      if (s.status !== 'UNDER_APPROVAL')
        throw new BusinessError('Only schemes under approval can be rejected');
      await UPDATE(Schemes).set({ status: 'REJECTED', approvalStatus: 'REJECTED' }).where({ ID: s.ID });
      await notify('SCHEME_MANAGER', 'ALL', 'SCHEME', 'Scheme rejected',
        `Scheme ${s.name} rejected. Reason: ${req.data.comment || 'n/a'}`, 'Scheme', s.ID);
      await audit('Schemes', s.ID, 'REJECT', `Scheme rejected: ${req.data.comment}`, req.user && req.user.id);
      return;
    });

    this.on('publishScheme', async (req) => {
      const s = await SELECT.one.from(Schemes).where({ ID: req.params[0].ID });
      if (!s) throw new BusinessError('Scheme not found', 404);
      if (s.approvalStatus !== 'APPROVED')
        throw new BusinessError('Only approved schemes can be published');
      await validateSchemeForPublish(s.ID, { requireApproval: false });
      await UPDATE(Schemes).set({ status: 'ACTIVE' }).where({ ID: s.ID });
      const eligible = await eligibleDealersForScheme(s);
      for (const d of eligible) {
        await notify('DEALER', d.ID, 'SCHEME', 'New scheme published',
          `Scheme ${s.name} is now available for enrollment. Valid ${s.startDate} to ${s.endDate}.`, 'Scheme', s.ID);
      }
      await audit('Schemes', s.ID, 'PUBLISH', 'Scheme published to eligible dealers', req.user && req.user.id);
      return;
    });

    this.on('closeScheme', async (req) => {
      const s = await SELECT.one.from(Schemes).where({ ID: req.params[0].ID });
      if (!s) throw new BusinessError('Scheme not found', 404);
      if (s.status !== 'ACTIVE')
        throw new BusinessError('Only active schemes can be closed');
      await UPDATE(Schemes).set({ status: 'CLOSED' }).where({ ID: s.ID });
      await notify('SCHEME_MANAGER', 'ALL', 'SCHEME', 'Scheme closed',
        `Scheme ${s.name} closed. Rebate calculation can now be run.`, 'Scheme', s.ID);
      await audit('Schemes', s.ID, 'CLOSE', 'Scheme closed', req.user && req.user.id);
      return;
    });

    this.on('calculateSchemeRebates', async (req) => {
      const s = await SELECT.one.from(Schemes).where({ ID: req.params[0].ID });
      if (!s) throw new BusinessError('Scheme not found', 404);
      if (s.status !== 'ACTIVE' && s.status !== 'CLOSED')
        throw new BusinessError('Rebates can only be calculated for Active or Closed schemes');
      if (s.status === 'ACTIVE')
        await UPDATE(Schemes).set({ status: 'CLOSED' }).where({ ID: s.ID });
      const enrs = await SELECT.from(Enrollments).where({ scheme_ID: s.ID, status: 'ENROLLED' });
      let total = 0;
      for (const e of enrs) {
        await refreshEnrollmentProgressImpl(s.ID, e.dealer_ID);
        const r = await calculateRebateForEnrollment(e.ID, req.user && req.user.id);
        total += r.finalRebate;
      }
      await UPDATE(Schemes).set({ status: 'CALCULATED', totalProjectedRebate: round2(total) }).where({ ID: s.ID });
      await audit('Schemes', s.ID, 'CALCULATE',
        `Rebates calculated for ${enrs.length} enrollments, total ${total}`, req.user && req.user.id);
      return;
    });

    /* ===================================================================
     *  Enrollment actions (bound to Schemes)
     * =================================================================== */
    this.on('enrollDealer', 'Schemes', async (req) => {
      const s = await SELECT.one.from(Schemes).where({ ID: req.params[0].ID });
      if (!s) throw new BusinessError('Scheme not found', 404);
      if (s.status !== 'ACTIVE')
        throw new BusinessError('Dealers can only enroll in active schemes');
      const dealerID = req.data.dealerID;
      const dealer = await SELECT.one.from(Dealers).where({ ID: dealerID });
      if (!dealer) throw new BusinessError('Dealer not found', 404);
      const eligible = isDealerEligible(dealer, s);
      if (!eligible.ok) throw new BusinessError(`Dealer not eligible: ${eligible.reason}`);
      const dup = await SELECT.one.from(Enrollments).where({ scheme_ID: s.ID, dealer_ID: dealerID, status: 'ENROLLED' });
      if (dup) throw new BusinessError('Dealer already enrolled in this scheme', 409);

      const baseline = num(dealer.historicalSales);
      const target = round2(baseline * num(s.growthTargetPct) / 100);
      const enrID = cds.utils.uuid();
      await INSERT.into(Enrollments).entries({
        ID: enrID, scheme_ID: s.ID, dealer_ID: dealerID, status: 'ENROLLED',
        consentGiven: !!req.data.consent, consentDate: new Date().toISOString().slice(0, 10),
        consentText: 'Dealer consents to scheme terms and target lock.',
        baselineSales: baseline, target, targetLocked: true,
        enrolledBy: (req.user && req.user.id) || LOGGED_IN_USER, enrolledOn: now(),
        uniqueEnrollment: `${s.ID}|${dealerID}`,
        eligibleLifting: 0, achievementPct: 0, currentSlabNo: 0,
        currentRebatePct: 0, projectedRebate: 0, remainingTarget: target,
      });
      await refreshEnrollmentProgressImpl(s.ID, dealerID);
      await notify('DEALER', dealerID, 'ENROLLMENT', 'Enrollment successful',
        `You have been enrolled in scheme ${s.name}. Target locked at ${s.currency} ${target}.`,
        'Enrollment', enrID);
      await audit('Enrollments', enrID, 'ENROLL', `Dealer ${dealer.name} enrolled, target ${target}`, req.user && req.user.id);
      return;
    });

    this.on('unenrollDealer', 'Schemes', async (req) => {
      const s = await SELECT.one.from(Schemes).where({ ID: req.params[0].ID });
      if (!s) throw new BusinessError('Scheme not found', 404);
      await UPDATE(Enrollments).set({ status: 'TERMINATED' }).where({ scheme_ID: s.ID });
      await audit('Schemes', s.ID, 'UNENROLL', 'Enrollments terminated', req.user && req.user.id);
      return;
    });

    /* ===================================================================
     *  Claim workflow actions (bound to Claims)
     * =================================================================== */
    this.on('confirmClaim', 'Claims', async (req) => {
      const c = await SELECT.one.from(Claims).where({ ID: req.params[0].ID });
      if (!c) throw new BusinessError('Claim not found', 404);
      if (c.status !== 'PENDING_DEALER_CONFIRMATION' && c.status !== 'CALCULATED')
        throw new BusinessError(`Claim in status ${c.status} cannot be confirmed`);
      await UPDATE(Claims).set({ status: 'CONFIRMED', dealerConfirmedOn: now() }).where({ ID: c.ID });

      if (num(c.claimAmount) <= 100000) {
        const aID = cds.utils.uuid();
        await INSERT.into(Approvals).entries({
          ID: aID, claim_ID: c.ID, level: 'AUTO', approverRole: 'System',
          approverName: 'Auto-Approval', decision: 'APPROVED',
          comments: 'Auto-approved (no dispute, payout <= 100000)', decidedOn: now(),
        });
        await UPDATE(Claims).set({ status: 'APPROVED', approvedAmount: c.claimAmount }).where({ ID: c.ID });
        await initiateSettlementImpl(c.ID, req.user && req.user.id);
      } else {
        const aID = cds.utils.uuid();
        await INSERT.into(Approvals).entries({
          ID: aID, claim_ID: c.ID, level: 'L1', approverRole: 'Regional Sales Manager',
          approverName: '', decision: 'PENDING', comments: '', decidedOn: null,
        });
        await UPDATE(Claims).set({ status: 'UNDER_REVIEW' }).where({ ID: c.ID });
        await notify('REGIONAL_MANAGER', 'ALL', 'APPROVAL', 'Claim awaiting approval',
          `Claim ${c.claimNo} (amount ${c.claimAmount}) is awaiting L1 approval.`, 'Claim', c.ID);
      }
      await audit('Claims', c.ID, 'CONFIRM', 'Claim confirmed by dealer', req.user && req.user.id);
      return;
    });

    this.on('raiseDispute', 'Claims', async (req) => {
      const c = await SELECT.one.from(Claims).where({ ID: req.params[0].ID });
      if (!c) throw new BusinessError('Claim not found', 404);
      if (['SETTLED', 'APPROVED'].includes(c.status))
        throw new BusinessError(`Cannot dispute a ${c.status} claim`);
      const dID = cds.utils.uuid();
      await INSERT.into(Disputes).entries({
        ID: dID, claim_ID: c.ID, disputeType: req.data.disputeType,
        description: req.data.description, disputedAmount: num(req.data.disputedAmount),
        invoiceNo: req.data.invoiceNo || '', comments: req.data.comments || '',
        status: 'OPEN', raisedBy: (req.user && req.user.id) || LOGGED_IN_USER, raisedOn: now(),
        supportingDoc: '',
      });
      await UPDATE(Claims).set({ status: 'DISPUTED', disputeFlag: true }).where({ ID: c.ID });
      const aID = cds.utils.uuid();
      await INSERT.into(Approvals).entries({
        ID: aID, claim_ID: c.ID, level: 'L1', approverRole: 'Regional Sales Manager',
        approverName: '', decision: 'PENDING', comments: '', decidedOn: null,
      });
      await notify('REGIONAL_MANAGER', 'ALL', 'APPROVAL', 'Dispute raised',
        `Dealer raised a dispute (${req.data.disputeType}) on claim ${c.claimNo}.`, 'Claim', c.ID);
      await audit('Claims', c.ID, 'DISPUTE',
        `Dispute: ${req.data.disputeType} - ${req.data.description}`, req.user && req.user.id);
      return;
    });

    this.on('approveClaim', 'Claims', async (req) => {
      const c = await SELECT.one.from(Claims).where({ ID: req.params[0].ID });
      if (!c) throw new BusinessError('Claim not found', 404);
      if (!['DISPUTED', 'UNDER_REVIEW'].includes(c.status))
        throw new BusinessError(`Claim in status ${c.status} cannot be approved`);
      const pending = await SELECT.one.from(Approvals)
        .where({ claim_ID: c.ID, decision: 'PENDING' }).orderBy('level desc');
      if (!pending) throw new BusinessError('No pending approval step');

      await UPDATE(Approvals).set({
        approverName: req.data.approverName, decision: 'APPROVED',
        comments: req.data.comments || '', decidedOn: now(),
      }).where({ ID: pending.ID });

      if (pending.level === 'L1' && num(c.claimAmount) > 100000) {
        const aID = cds.utils.uuid();
        await INSERT.into(Approvals).entries({
          ID: aID, claim_ID: c.ID, level: 'L2', approverRole: 'Finance Controller',
          approverName: '', decision: 'PENDING', comments: '', decidedOn: null,
        });
        await UPDATE(Claims).set({ status: 'UNDER_REVIEW' }).where({ ID: c.ID });
        await notify('FINANCE', 'ALL', 'APPROVAL', 'High-value claim awaiting finance approval',
          `Claim ${c.claimNo} (amount ${c.claimAmount}) awaits L2 approval.`, 'Claim', c.ID);
      } else {
        await UPDATE(Claims).set({ status: 'APPROVED', approvedAmount: c.claimAmount }).where({ ID: c.ID });
        await initiateSettlementImpl(c.ID, req.user && req.user.id);
      }
      await audit('Claims', c.ID, 'APPROVE', `${pending.level} approved by ${req.data.approverName}`, req.user && req.user.id);
      return;
    });

    this.on('rejectClaim', 'Claims', async (req) => {
      const c = await SELECT.one.from(Claims).where({ ID: req.params[0].ID });
      if (!c) throw new BusinessError('Claim not found', 404);
      const pending = await SELECT.one.from(Approvals)
        .where({ claim_ID: c.ID, decision: 'PENDING' }).orderBy('level desc');
      if (pending) {
        await UPDATE(Approvals).set({
          approverName: req.data.approverName, decision: 'REJECTED',
          comments: req.data.comments || '', decidedOn: now(),
        }).where({ ID: pending.ID });
      }
      await UPDATE(Claims).set({ status: 'REJECTED' }).where({ ID: c.ID });
      await notify('DEALER', c.dealer_ID, 'CLAIM', 'Claim rejected',
        `Claim ${c.claimNo} was rejected. Comments: ${req.data.comments}`, 'Claim', c.ID);
      await audit('Claims', c.ID, 'REJECT',
        `${pending ? pending.level : ''} rejected: ${req.data.comments}`, req.user && req.user.id);
      return;
    });

    /* ===================================================================
     *  Settlement retry (bound to Settlements)
     * =================================================================== */
    this.on('retrySettlement', 'Settlements', async (req) => {
      const st = await SELECT.one.from(Settlements).where({ ID: req.params[0].ID });
      if (!st) throw new BusinessError('Settlement not found', 404);
      await UPDATE(Settlements).set({ status: 'REPROCESSING', integrationMessage: 'Reprocessing settlement...' })
        .where({ ID: st.ID });
      await initiateSettlementImpl(st.claim_ID, req.user && req.user.id);
      return;
    });

    /* ===================================================================
     *  Unbound actions / functions
     * =================================================================== */
    this.on('refreshEnrollmentProgress', async (req) =>
      refreshEnrollmentProgressImpl(req.data.schemeID, req.data.dealerID));

    this.on('getDashboardKPI', async (req) =>
      computeKPI(req.data.dashboardType, req.data.scopeId || 'ALL'));

    this.on('dealerPortalSchemes', async (req) => {
      const dealer = await SELECT.one.from(Dealers).where({ ID: req.data.dealerID });
      if (!dealer) throw new BusinessError('Dealer not found', 404);
      const schemes = await SELECT.from(Schemes).where({ status: 'ACTIVE' });
      return schemes.filter(s => isDealerEligible(dealer, s).ok);
    });

    /* ===================================================================
     *  Validations on CREATE / UPDATE
     * =================================================================== */
    this.before('CREATE', 'Schemes', async (req) => {
      const d = req.data;
      if (!d.name) throw new BusinessError('Scheme name is mandatory');
      if (!d.startDate || !d.endDate) throw new BusinessError('Start and end dates are mandatory');
      if (new Date(d.endDate) <= new Date(d.startDate)) throw new BusinessError('End date must be after start date');
      if (!d.schemeNo) d.schemeNo = `SCH-${Date.now().toString().slice(-8)}`;
      d.status = d.status || 'DRAFT';
      d.approvalStatus = d.approvalStatus || 'PENDING';
    });

    this.before('UPDATE', 'Schemes', async (req) => {
      if (req.data.endDate && req.data.startDate && new Date(req.endDate) <= new Date(req.data.startDate))
        throw new BusinessError('End date must be after start date');
    });

    // A scheme may only be deleted before it enters the live lifecycle
    // (DRAFT or REJECTED). Active/published/closed schemes carry enrollment,
    // claim and settlement history that must be preserved for audit.
    this.before('DELETE', 'Schemes', async (req) => {
      const scheme = await SELECT.one.from(Schemes).columns('status', 'name').where({ ID: req.data.ID });
      if (!scheme) return;
      if (!['DRAFT', 'REJECTED'].includes(scheme.status)) {
        throw new BusinessError(
          `Scheme "${scheme.name}" (${scheme.status}) cannot be deleted. Only DRAFT or REJECTED schemes are deletable.`, 409);
      }
    });

    this.before('CREATE', 'SalesTransactions', async (req) => {
      const d = req.data;
      if (!d.dealer_ID) throw new BusinessError('Dealer is mandatory');
      if (!d.invoiceNo) throw new BusinessError('Invoice number is mandatory');
      const gross = num(d.grossAmount);
      const returns = d.transactionType === 'RETURN' ? num(d.returnAmount || d.grossAmount) : num(d.returnAmount);
      const tax = num(d.taxAmount), freight = num(d.freightAmount);
      d.netEligibleAmount = round2(gross - returns - tax - freight);
      d.postedBy = d.postedBy || ((req.user && req.user.id) || LOGGED_IN_USER);
      d.postedOn = now();
    });

    const refreshAfterSales = async (data, req) => {
      try {
        // Prefer the committed result row; fall back to the request payload.
        var oRow = (data && (data.scheme_ID || data.dealer_ID)) ? data : (req && req.data);
        if (oRow && oRow.scheme_ID && oRow.dealer_ID) {
          await refreshEnrollmentProgressImpl(oRow.scheme_ID, oRow.dealer_ID);
        }
      } catch (e) {
        cds.log("rebate").error("refreshAfterSales failed", e && e.message);
      }
    };
    this.after('CREATE', 'SalesTransactions', refreshAfterSales);
    this.after('UPDATE', 'SalesTransactions', refreshAfterSales);
    this.after('DELETE', 'SalesTransactions', async (data, req) => {
      try {
        var oRow = req && req.data;
        if (oRow && oRow.scheme_ID && oRow.dealer_ID) {
          await refreshEnrollmentProgressImpl(oRow.scheme_ID, oRow.dealer_ID);
        }
      } catch (e) { cds.log("rebate").error("refreshAfterDelete failed", e && e.message); }
    });

    this.before('CREATE', 'Enrollments', async (req) => {
      const d = req.data;
      if (!d.scheme_ID || !d.dealer_ID) throw new BusinessError('Scheme and dealer are mandatory');
      const dup = await SELECT.one.from(Enrollments).where({ scheme_ID: d.scheme_ID, dealer_ID: d.dealer_ID, status: 'ENROLLED' });
      if (dup) throw new BusinessError('Dealer already enrolled', 409);
      d.uniqueEnrollment = `${d.scheme_ID}|${d.dealer_ID}`;
    });

    this.before('CREATE', 'SchemeSlabs', async (req) => {
      const d = req.data;
      if (num(d.maxTarget) > 0 && num(d.maxTarget) <= num(d.minTarget))
        throw new BusinessError('Slab max target must be greater than min target');
    });

    this.before('UPDATE', 'SchemeSlabs', async (req) => {
      const d = req.data;
      if (d.maxTarget != null && d.minTarget != null && num(d.maxTarget) > 0 && num(d.maxTarget) <= num(d.minTarget))
        throw new BusinessError('Slab max target must be greater than min target');
    });

    this.before('CREATE', 'Claims', async (req) => {
      if (!req.data.claimNo) req.data.claimNo = `CLM-${Date.now().toString().slice(-8)}`;
    });

    /* ===================================================================
     *  Dashboard KPI (read-only entity)
     * =================================================================== */
    this.on('READ', 'DashboardKPIs', async (req) => {
      // direct key access via /DashboardKPIs(dashboardType='X',scopeId='Y')
      if (req.params && req.params[0] && req.params[0].dashboardType) {
        return computeKPI(req.params[0].dashboardType, req.params[0].scopeId);
      }
      // collection: return all standard dashboards (apply $filter naively)
      const rows = [
        await computeKPI('SCHEME_MANAGER', 'ALL'),
        await computeKPI('REGIONAL', 'ALL'),
        await computeKPI('FINANCE', 'ALL'),
        await computeKPI('DEALER', 'ALL'),
      ];
      return rows;
    });

    const computeKPI = async (type, scopeId) => {
      const blank = (dashboardType, scopeId) => ({
        dashboardType, scopeId,
        totalSchemes: 0, draftSchemes: 0, activeSchemes: 0, pendingApproval: 0,
        publishedSchemes: 0, closedSchemes: 0, totalEnrolledDealers: 0,
        totalProjectedRebate: 0, totalCalculatedRebate: 0, totalSettledRebate: 0,
        pendingClaims: 0, disputedClaims: 0,
        availableSchemes: 0, enrolledSchemes: 0, totalTarget: 0, eligibleLifting: 0,
        achievementPct: 0, currentSlabNo: 0, projectedRebate: 0,
        pendingClaimsDealer: 0, settledClaimsDealer: 0,
        totalDealers: 0, regionalSales: 0, pendingApprovals: 0,
        totalRebateLiability: 0, approvedClaims: 0, pendingSettlement: 0,
        settledRebate: 0, failedSettlement: 0,
      });
      const row = blank(type, scopeId || 'ALL');

      if (type === 'SCHEME_MANAGER') {
        const schemes = await SELECT.from(Schemes);
        row.totalSchemes = schemes.length;
        row.draftSchemes = schemes.filter(s => s.status === 'DRAFT').length;
        row.activeSchemes = schemes.filter(s => s.status === 'ACTIVE').length;
        row.pendingApproval = schemes.filter(s => s.status === 'UNDER_APPROVAL').length;
        row.publishedSchemes = schemes.filter(s => ['ACTIVE', 'CLOSED', 'CALCULATED', 'SETTLED'].includes(s.status)).length;
        row.closedSchemes = schemes.filter(s => ['CLOSED', 'CALCULATED', 'SETTLED'].includes(s.status)).length;
        const enrs = await SELECT.from(Enrollments).where({ status: 'ENROLLED' });
        row.totalEnrolledDealers = enrs.length;
        row.totalProjectedRebate = round2(enrs.reduce((a, e) => a + num(e.projectedRebate), 0));
        const calcs = await SELECT.from(RebateCalculations);
        row.totalCalculatedRebate = round2(calcs.reduce((a, c) => a + num(c.finalRebate), 0));
        const setts = await SELECT.from(Settlements).where({ status: 'SETTLED' });
        row.totalSettledRebate = round2(setts.reduce((a, s) => a + num(s.settlementAmount), 0));
        const claims = await SELECT.from(Claims);
        row.pendingClaims = claims.filter(c => ['PENDING_DEALER_CONFIRMATION', 'CONFIRMED', 'UNDER_REVIEW', 'SETTLEMENT_PENDING'].includes(c.status)).length;
        row.disputedClaims = claims.filter(c => c.status === 'DISPUTED').length;
      } else if (type === 'DEALER') {
        let dealerFilter = {};
        if (scopeId && scopeId !== 'ALL') dealerFilter = { dealer_ID: scopeId };
        const enrs = await SELECT.from(Enrollments).where({ ...dealerFilter, status: 'ENROLLED' });
        const activeSchemes = await SELECT.from(Schemes).where({ status: 'ACTIVE' });
        row.availableSchemes = activeSchemes.length;
        row.enrolledSchemes = enrs.length;
        row.totalTarget = round2(enrs.reduce((a, e) => a + num(e.target), 0));
        row.eligibleLifting = round2(enrs.reduce((a, e) => a + num(e.eligibleLifting), 0));
        const tgt = row.totalTarget;
        row.achievementPct = tgt > 0 ? round2(row.eligibleLifting / tgt * 10000) / 100 : 0;
        row.projectedRebate = round2(enrs.reduce((a, e) => a + num(e.projectedRebate), 0));
        row.currentSlabNo = enrs.length ? Math.max(...enrs.map(e => num(e.currentSlabNo))) : 0;
        const claims = await SELECT.from(Claims).where(dealerFilter);
        row.pendingClaimsDealer = claims.filter(c => !['SETTLED', 'REJECTED'].includes(c.status)).length;
        row.settledClaimsDealer = claims.filter(c => c.status === 'SETTLED').length;
      } else if (type === 'REGIONAL') {
        let schemeFilter = {}, dealerFilter = {};
        if (scopeId && scopeId !== 'ALL') { schemeFilter = { region: scopeId }; dealerFilter = { region: scopeId }; }
        const dealers = await SELECT.from(Dealers).where(dealerFilter);
        row.totalDealers = dealers.length;
        const schemes = await SELECT.from(Schemes).where(schemeFilter);
        row.activeSchemes = schemes.filter(s => s.status === 'ACTIVE').length;
        const dealerIDs = dealers.map(d => d.ID);
        const sales = dealerIDs.length ? await SELECT.from(SalesTransactions).where({ dealer_ID: { in: dealerIDs } }) : [];
        row.regionalSales = round2(sales.reduce((a, s) => a + num(s.grossAmount), 0));
        const claims = dealerIDs.length ? await SELECT.from(Claims).where({ dealer_ID: { in: dealerIDs } }) : [];
        row.pendingClaims = claims.filter(c => ['PENDING_DEALER_CONFIRMATION', 'CONFIRMED', 'UNDER_REVIEW'].includes(c.status)).length;
        row.disputedClaims = claims.filter(c => c.status === 'DISPUTED').length;
        const appr = await SELECT.from(Approvals).where({ decision: 'PENDING' });
        row.pendingApprovals = appr.length;
      } else if (type === 'FINANCE') {
        const claims = await SELECT.from(Claims);
        const approved = claims.filter(c => c.status === 'APPROVED');
        row.totalRebateLiability = round2(claims.filter(c => !['REJECTED', 'SETTLED'].includes(c.status)).reduce((a, c) => a + num(c.claimAmount), 0));
        row.pendingApproval = claims.filter(c => c.status === 'UNDER_REVIEW').length;
        row.approvedClaims = approved.length;
        const setts = await SELECT.from(Settlements);
        row.pendingSettlement = setts.filter(s => ['SETTLEMENT_PENDING', 'REQUEST_CREATED', 'PROCESSING', 'REPROCESSING'].includes(s.status)).length;
        row.settledRebate = round2(setts.filter(s => s.status === 'SETTLED').reduce((a, s) => a + num(s.settlementAmount), 0));
        row.failedSettlement = setts.filter(s => s.status === 'FAILED').length;
      }
      return row;
    };

    /* ===================================================================
     *  Global error formatting
     * =================================================================== */
    this.on('error', (err) => {
      if (err.message && err.message.startsWith('ENTITY_NOT_FOUND'))
        err.message = 'The requested record was not found.';
      if (err.code === 4001 || (err.message || '').includes('UNIQUE constraint failed')) {
        err.message = 'A record with these values already exists (duplicate).';
        err.code = 409;
      }
    });

    return super.init();
  }
}

module.exports = RebateService;
