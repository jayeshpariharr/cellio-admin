/**
 * Cellio HQ Admin — Listing Media Moderation, Studio Approval Rules, RBAC Gate & Honest Exception Metrics.
 * Mirrors cellio-backend src/utils/mediaModeration.js & src/utils/listingStudio.js rules.
 */
(function attachCellioHqEngine(global) {
  'use strict';

  var PHONE_RE = /(?<!\d)(?:\+?91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}(?!\d)/i;
  var COMPACT_10_RE = /(?<!\d)[6-9]\d{9}(?!\d)/;
  var EMAIL_RE = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i;
  var URL_RE = /\b(?:https?:\/\/|www\.|wa\.me\/|t\.me\/|instagram\.com\/|[a-z0-9-]+\.(?:com|in|co\.in|net|org)\/)\S*/i;
  var OFF_PLATFORM_RE = /\b(whatsapp|telegram|call\s+me|dm\s+me|contact\s+me|msg\s+me|direct\s+deal|pay\s+outside)\b/i;
  var PROMO_RE = /\b(free\s+delivery|call\s+for\s+best\s+price|guaranteed\s+cheapest|cashback\s+on\s+whatsapp|100%\s+free\s+phone|shop\s+visit\s+discount)\b/i;

  var ROLE_PERMISSIONS = {
    ceo: ['*'],
    executive_admin: ['*'],
    operations_manager: ['orders.view', 'orders.transition', 'exceptions.view', 'logistics.view'],
    listing_reviewer: ['listings.view', 'listings.moderate', 'media.review'],
    catalogue_executive: ['catalogue.view', 'catalogue.edit', 'media.upload'],
    finance_manager: ['finance.view', 'settlements.view', 'settlements.approve', 'refunds.approve'],
    trust_safety_officer: ['trust.view', 'listings.moderate', 'sellers.suspend'],
    support_executive: ['orders.view', 'complaints.view', 'complaints.reply'],
  };

  function evaluateListingMedia(input) {
    var payload = input || {};
    var combined = [payload.title, payload.caption, payload.description, payload.ocrText].filter(Boolean).join(' \n ');
    var flags = [];

    if (PHONE_RE.test(combined) || COMPACT_10_RE.test(combined)) {
      flags.push({ code: 'PHONE_NUMBER_DETECTED', reason: 'Phone number detected in listing text or image OCR.' });
    }
    if (EMAIL_RE.test(combined)) {
      flags.push({ code: 'EMAIL_DETECTED', reason: 'Email address detected in listing text or image OCR.' });
    }
    if (URL_RE.test(combined)) {
      flags.push({ code: 'EXTERNAL_URL_DETECTED', reason: 'External URL or messaging link detected.' });
    }
    if (OFF_PLATFORM_RE.test(combined)) {
      flags.push({ code: 'OFF_PLATFORM_SOLICITATION', reason: 'Off-platform contact/payment phrase detected.' });
    }
    if (PROMO_RE.test(combined)) {
      flags.push({ code: 'PROMO_TEXT_BLOCKED', reason: 'Prohibited promotional text detected in listing media.' });
    }

    var seen = new Set(Array.isArray(payload.existingHashes) ? payload.existingHashes : []);
    var incoming = Array.isArray(payload.imageHashes) ? payload.imageHashes : [];
    for (var i = 0; i < incoming.length; i += 1) {
      if (incoming[i] && seen.has(incoming[i])) {
        flags.push({ code: 'DUPLICATE_IMAGE_HASH', reason: 'Duplicate image hash detected across listings.' });
      }
    }

    return {
      blocked: flags.length > 0,
      status: flags.length > 0 ? 'held_for_review' : 'approved',
      flags: flags,
    };
  }

  function checkStudioPhotoMinimum(listing) {
    var cat = String((listing && listing.category) || '').toUpperCase();
    var photos = Array.isArray(listing && listing.photos) ? listing.photos : [];
    var actual = photos.filter(function (p) {
      return p && p.url && p.mediaKind !== 'stock' && p.mediaKind !== 'ai_generated'
        && p.reviewStatus !== 'rejected' && p.reviewStatus !== 'replacement_requested';
    });
    if (cat === 'NEW_PHONES') return { ok: true, required: 0, count: actual.length, source: 'hq_catalogue' };
    var needsFour = cat === 'REPICK' || cat === 'ACCESSORIES' || (cat === 'EXCLUSIVES' && (!listing || listing.isBundleOrDeviceSubmission !== false));
    if (needsFour) {
      return {
        ok: actual.length >= 4,
        required: 4,
        count: actual.length,
        error: actual.length < 4 ? 'Minimum 4 actual photos required before approval (' + actual.length + '/4 Photos Uploaded). Video clips do not count.' : null,
      };
    }
    return { ok: true, required: 0, count: actual.length, source: 'hq_or_merchant' };
  }

  function validateStudioHqDecision(listing, action, reason) {
    var act = String(action || '').trim().toLowerCase();
    var cleanReason = String(reason || '').trim();
    var allowed = ['approve', 'reject', 'request_changes', 'pause', 'archive'];
    if (allowed.indexOf(act) === -1) {
      return { ok: false, error: 'Unsupported HQ action. Use approve, reject, request_changes, pause, or archive.' };
    }
    if ((act === 'reject' || act === 'request_changes') && !cleanReason) {
      return { ok: false, error: 'A clear reason is mandatory for ' + act + '.' };
    }
    if (act === 'approve') {
      var photoCheck = checkStudioPhotoMinimum(listing);
      if (!photoCheck.ok) return { ok: false, error: photoCheck.error };
    }
    return { ok: true, action: act, reason: cleanReason };
  }

  function verifyCustomerListingPrivacy(publicPayload) {
    var json = JSON.stringify(publicPayload || {});
    var forbiddenKeys = ['businessId', 'merchantId', 'shopName', 'legalName', 'purchaseCostPaise', 'wholesalePricePaise', 'imei1', 'imei2', 'distanceKm', 'localityId'];
    var leaks = forbiddenKeys.filter(function (k) { return json.indexOf('"' + k + '"') !== -1; });
    return { ok: leaks.length === 0, leaks: leaks };
  }

  function hasHqPermission(role, permission) {
    var list = ROLE_PERMISSIONS[String(role || '').toLowerCase()] || [];
    return list.indexOf('*') !== -1 || list.indexOf(permission) !== -1;
  }

  function formatHonestMetric(value, dataSource) {
    if (value === null || value === undefined || Number.isNaN(Number(value))) {
      return { display: 'Unavailable', source: dataSource || 'backend_pending', verified: false };
    }
    return {
      display: Number(value).toLocaleString('en-IN'),
      source: dataSource || 'demo_backend',
      verified: dataSource === 'live_postgres',
    };
  }

  function reviewIndividualStudioMedia(listing, mediaId, action, reason) {
    var act = String(action || '').trim().toLowerCase();
    var cleanReason = String(reason || '').trim();
    if (['approve', 'reject', 'request_replacement'].indexOf(act) === -1) {
      return { ok: false, error: 'Use approve, reject, or request_replacement.' };
    }
    if ((act === 'reject' || act === 'request_replacement') && !cleanReason) {
      return { ok: false, error: 'A clear reason is mandatory for ' + act + '.' };
    }
    var reviewStatus = act === 'approve' ? 'approved' : act === 'reject' ? 'rejected' : 'replacement_requested';
    var next = JSON.parse(JSON.stringify(listing || {}));
    if (mediaId === 'video') {
      if (!next.videoClip) return { ok: false, error: 'No video attached.' };
      next.videoClip.reviewStatus = reviewStatus;
      next.videoClip.reviewReason = cleanReason;
    } else {
      var found = (next.photos || []).find(function (p) { return p.id === mediaId; });
      if (!found) return { ok: false, error: 'Photo not found.' };
      found.reviewStatus = reviewStatus;
      found.reviewReason = cleanReason;
    }
    var check = checkStudioPhotoMinimum(next);
    return { ok: true, listing: next, activePhotoCount: check.count, autoDowngraded: mediaId !== 'video' && !check.ok };
  }

  global.CellioHqEngine = {
    evaluateListingMedia: evaluateListingMedia,
    checkStudioPhotoMinimum: checkStudioPhotoMinimum,
    validateStudioHqDecision: validateStudioHqDecision,
    reviewIndividualStudioMedia: reviewIndividualStudioMedia,
    verifyCustomerListingPrivacy: verifyCustomerListingPrivacy,
    hasHqPermission: hasHqPermission,
    formatHonestMetric: formatHonestMetric,
  };
})(typeof window !== 'undefined' ? window : globalThis);
