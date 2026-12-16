import { i18n } from '@lingui/core';
import { t } from '@lingui/core/macro';
import type {
  ComMiloapisBillingV1Alpha1BillingAccount,
  ComMiloapisBillingV1Alpha1BillingAccountBinding,
  ComMiloapisBillingV1Alpha1BillingEntitlement,
  ComMiloapisBillingV1Alpha1Invoice,
  ComMiloapisBillingV1Alpha1InvoiceRequest,
  ComMiloapisBillingV1Alpha1Offer,
  ComMiloapisBillingV1Alpha1PaymentMethod,
  ComMiloapisBillingV1Alpha1ServicePricing,
} from '@openapi/billing.miloapis.com/v1alpha1';
import type { ComMiloapisServicesV1Alpha1Service } from '@openapi/services.miloapis.com/v1alpha1';

export type BillingAccount = ComMiloapisBillingV1Alpha1BillingAccount;
export type BillingEntitlement = ComMiloapisBillingV1Alpha1BillingEntitlement;
export type Invoice = ComMiloapisBillingV1Alpha1Invoice;
export type InvoiceRequest = ComMiloapisBillingV1Alpha1InvoiceRequest;
export type PaymentMethod = ComMiloapisBillingV1Alpha1PaymentMethod;
export type InvoicePhase = NonNullable<NonNullable<Invoice['status']>['phase']>;

/** UI status values mapped from Invoice.status.phase for the past-invoices table. */
export type PastInvoiceStatus = 'paid' | 'open' | 'pastDue' | 'void';

/** An invoice's display fields: what the invoices table shows and searches. */
export type PastInvoiceRow = {
  date: string;
  amount: string;
  invoiceNumber: string;
  /** The number printed on the invoice, '' before it's issued. */
  stripeNumber: string;
  status: PastInvoiceStatus;
  statusLabel: string;
  phase: InvoicePhase;
};

/** A decimal string from the API as a number; `undefined` when it isn't one. */
export const parseDecimal = (value: string | undefined): number | undefined => {
  const amount = Number.parseFloat(value ?? '');
  return Number.isFinite(amount) ? amount : undefined;
};

/** A decimal string from the API as a number, `0` when missing or unreadable. */
export const parseAmount = (value: string | undefined): number => parseDecimal(value) ?? 0;

/**
 * The invoice's phase. One with none yet is still being projected by the
 * provider and counts as Open.
 */
export const getInvoicePhase = (invoice: Invoice): InvoicePhase => invoice.status?.phase ?? 'Open';

const phaseToStatus: Record<InvoicePhase, PastInvoiceStatus> = {
  Paid: 'paid',
  Open: 'open',
  PastDue: 'pastDue',
  Void: 'void',
};

/** BadgeState for each invoice status. */
export const PAST_INVOICE_STATUS_BADGE: Record<PastInvoiceStatus, string> = {
  paid: 'success',
  open: 'warning',
  pastDue: 'error',
  void: 'pending',
};

const statusLabel = (status: PastInvoiceStatus): string => {
  switch (status) {
    case 'paid':
      return t`Paid`;
    case 'pastDue':
      return t`Past due`;
    case 'void':
      return t`Void`;
    default:
      return t`Open`;
  }
};

/**
 * An amount in its currency with cents, e.g. `$1,250.00`, for invoices,
 * balances and limits. Usage spend uses `formatCurrency` from the usage
 * feature instead, which keeps sub-cent precision.
 */
export const formatMoney = (
  amount: number,
  currencyCode: string | undefined,
  locale: string = i18n.locale || 'en-US'
): string => {
  const currency = currencyCode || 'USD';
  try {
    return new Intl.NumberFormat(locale, { style: 'currency', currency }).format(amount);
  } catch {
    return `${amount} ${currency}`;
  }
};

const formatInvoiceAmount = (total: string | undefined, currencyCode: string | undefined) => {
  const amount = parseDecimal(total);
  return amount === undefined ? (total ?? '—') : formatMoney(amount, currencyCode);
};

const formatInvoiceDate = (iso: string | undefined): string => {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleDateString(i18n.locale || 'en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
};

/**
 * Project an Invoice CRD onto the fields the invoices table shows and
 * searches. A missing phase counts as Open (see `getInvoicePhase`).
 */
export const toPastInvoiceRow = (invoice: Invoice): PastInvoiceRow => {
  const phase = getInvoicePhase(invoice);
  const status = phaseToStatus[phase];
  return {
    invoiceNumber: invoice.metadata?.name ?? '',
    stripeNumber: getInvoiceNumber(invoice),
    date: formatInvoiceDate(invoice.spec?.period?.end),
    amount: formatInvoiceAmount(invoice.status?.total, invoice.status?.currencyCode),
    status,
    statusLabel: statusLabel(status),
    phase,
  };
};

/** Where openmeter-provider put the number before invoices had `status.number`. */
const STRIPE_INVOICE_NUMBER_ANNOTATION = 'openmeter.miloapis.com/stripeInvoiceNumber';

/**
 * The number printed on the invoice in Stripe, the one customers quote and
 * finance searches Stripe by, or '' when there isn't one yet.
 */
export const getInvoiceNumber = (invoice: Invoice): string =>
  invoice.status?.number ||
  (invoice.metadata?.annotations?.[STRIPE_INVOICE_NUMBER_ANNOTATION] ?? '');

const AMBERFLO_INVOICE_KEY = 'amberflo.billing.miloapis.com/invoiceKey';
const OPENMETER_INVOICE_ID = 'openmeter.miloapis.com/invoiceId';

/**
 * Whether an invoice is a leftover nothing updates any more:
 *
 * - invoices from Amberflo, the invoicing provider before OpenMeter;
 * - invoices an older OpenMeter provider created for invoices OpenMeter was
 *   still gathering. They're named `<account>-YYYY-MM`; the current provider
 *   adds a hash of the OpenMeter invoice, `<account>-YYYY-MM-<hash>`, and
 *   only creates invoices once OpenMeter issues them.
 *
 * Both stay Open or Past due forever, with made-up totals from test usage.
 */
export const isStaleInvoice = (invoice: Invoice): boolean => {
  const annotations = invoice.metadata?.annotations ?? {};
  if (AMBERFLO_INVOICE_KEY in annotations) return true;
  const account = invoice.spec?.billingAccountRef?.name;
  const name = invoice.metadata?.name ?? '';
  return (
    OPENMETER_INVOICE_ID in annotations &&
    !!account &&
    new RegExp(`^${escapeRegExp(account)}-\\d{4}-\\d{2}$`).test(name)
  );
};

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The account's invoices, without stale ones (see isStaleInvoice). */
export const getInvoicesForAccount = (invoices: Invoice[], accountName: string): Invoice[] =>
  invoices.filter(
    (invoice) => invoice.spec?.billingAccountRef?.name === accountName && !isStaleInvoice(invoice)
  );

export const invoiceMatchesSearch = (row: PastInvoiceRow, query: string): boolean => {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return (
    row.date.toLowerCase().includes(q) ||
    row.amount.toLowerCase().includes(q) ||
    row.invoiceNumber.toLowerCase().includes(q) ||
    row.stripeNumber.toLowerCase().includes(q) ||
    row.status.toLowerCase().includes(q) ||
    row.statusLabel.toLowerCase().includes(q) ||
    row.phase.toLowerCase().includes(q)
  );
};

/** The account's ISO 4217 currency; billing defaults to USD. */
export const getAccountCurrency = (account: ComMiloapisBillingV1Alpha1BillingAccount): string =>
  account.spec?.currencyCode || 'USD';

/**
 * Days after the invoice date that payment is due. `spec.paymentTerms`
 * always holds the standard terms; custom terms granted by staff are on
 * `status.paymentArrangement`.
 */
export const getEffectiveNetDays = (
  account: ComMiloapisBillingV1Alpha1BillingAccount
): number | undefined =>
  account.status?.paymentArrangement?.invoice?.netDays ?? account.spec?.paymentTerms?.netDays;

export const BILLING_ACCOUNT_DISPLAY_NAME_ANNOTATION = 'kubernetes.io/display-name';

export const getOrganizationDisplayName = (org: {
  metadata?: { name?: string; annotations?: Record<string, string> };
}): string =>
  org.metadata?.annotations?.[BILLING_ACCOUNT_DISPLAY_NAME_ANNOTATION] ?? org.metadata?.name ?? '';

export const buildOrganizationNamespace = (orgName: string) => `organization-${orgName}`;

/** An Offer's pricing snapshot as a ServicePricing, for the helpers that take one. */
export const snapshotAsPricing = (
  snapshot: NonNullable<
    NonNullable<ComMiloapisBillingV1Alpha1Offer['spec']>['servicePricings']
  >[number]
): ComMiloapisBillingV1Alpha1ServicePricing => ({
  metadata: { name: snapshot.name },
  spec: snapshot.spec,
});

/** Well-known annotation for human-readable Offer names. */
export const OFFER_DISPLAY_NAME_ANNOTATION = 'kubernetes.io/display-name';

/** Namespace where ServicePricing manifests are applied. */
export const DEFAULT_SERVICE_PRICING_NAMESPACE = 'milo-system';

export const getOfferDisplayName = (offer: {
  metadata?: { name?: string; annotations?: Record<string, string> };
}): string =>
  offer.metadata?.annotations?.[OFFER_DISPLAY_NAME_ANNOTATION] || offer.metadata?.name || '';

export type ChargeType = 'Usage' | 'OneTime' | 'Recurring';

export const CHARGE_TYPES: ChargeType[] = ['Usage', 'OneTime', 'Recurring'];

/** Human-readable launch stage labels (GA must stay uppercase). */
export const formatLaunchStage = (stage: string): string => {
  if (stage === 'GA') return 'GA';
  if (stage === 'Draft') return 'Draft';
  return stage;
};

/** Display label for API charge types (e.g. OneTime → "One Time"). */
export const formatChargeType = (chargeType: string): string =>
  chargeType.replace(/([a-z])([A-Z])/g, '$1 $2');

export const formatChargeTypes = (chargeTypes: string[]): string =>
  chargeTypes.map(formatChargeType).join(', ');

function humanizeSlug(slug: string): string {
  return slug
    .split(/[-./]/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

/** Primary label for a ServicePricing in staff UI. */
export const getServicePricingDisplayName = (
  pricing: ComMiloapisBillingV1Alpha1ServicePricing
): string => {
  const fromSpec = pricing.spec?.displayName?.trim();
  if (fromSpec) return fromSpec;

  const metric = pricing.spec?.metric?.trim();
  if (metric) {
    const shortMetric = metric.split('/').pop();
    if (shortMetric) return humanizeSlug(shortMetric);
  }

  const resourceName = pricing.metadata?.name ?? '';
  const chargeSlug = resourceName.includes('--')
    ? (resourceName.split('--').pop() ?? resourceName)
    : resourceName;
  return humanizeSlug(chargeSlug);
};

type ServicePricingSpec = NonNullable<ComMiloapisBillingV1Alpha1ServicePricing['spec']>;
type PricingRate = NonNullable<ServicePricingSpec['rates']>[number];
type PricingTierBand = NonNullable<PricingRate['tiered']>[number];

/** A rate's dimension match, e.g. "runtime_class = general-purpose". */
function formatRateMatch(match: NonNullable<PricingRate['match']>): string {
  return `${match.dimension} = ${match.value}`;
}

/** An amount per pricing unit, e.g. "$0.05 / GB"; the amount alone without a unit. */
function formatUnitPrice(amount: string, unit?: string): string {
  return unit ? `${amount} / ${unit}` : amount;
}

/** A OneTime or Recurring pricing's amount, e.g. "$10 one-time"; undefined otherwise. */
function formatFixedCharge(spec: ServicePricingSpec): string | undefined {
  if (!spec.amount) return undefined;
  if (spec.chargeType === 'OneTime') return `$${spec.amount} one-time`;
  if (spec.chargeType === 'Recurring') return `$${spec.amount} / month`;
  return undefined;
}

/** Short price summary for checklist rows (e.g. "$0.000001 / request"). */
export const summarizeServicePricing = (
  pricing: ComMiloapisBillingV1Alpha1ServicePricing
): string | undefined => {
  const spec = pricing.spec;
  if (!spec) return undefined;

  const fixed = formatFixedCharge(spec);
  if (fixed) return fixed;

  const unit = spec.pricingUnit?.trim();
  const rates = spec.rates ?? [];
  if (rates.length === 0) {
    return unit ? `Per ${unit}` : undefined;
  }

  const parts = rates
    .map((rate) => {
      const match = rate.match ? formatRateMatch(rate.match) : null;
      let price: string | null = null;
      if (rate.flat) {
        price = formatUnitPrice(`$${rate.flat}`, unit);
      } else if (rate.tiered?.length) {
        price = `${formatUnitPrice(tierPriceRange(rate.tiered), unit)} (${rate.tiered.length} tiers)`;
      }
      if (!price) return null;
      return match ? `${match}: ${price}` : price;
    })
    .filter((part): part is string => Boolean(part));

  if (parts.length === 0) return unit ? `Per ${unit}` : undefined;
  if (parts.length <= 2) return parts.join(' · ');
  return `${parts[0]} · +${parts.length - 1} more`;
};

/** Lowest to highest band rate, e.g. "$0–$0.05", or one price when they match. */
function tierPriceRange(tiers: PricingTierBand[]): string {
  const rates = tiers.map((band) => band.rate);
  const sorted = [...rates].sort((a, b) => Number(a) - Number(b));
  const low = sorted[0];
  const high = sorted[sorted.length - 1];
  return Number(low) === Number(high) ? `$${low}` : `$${low}–$${high}`;
}

/** Thousands separators for a numeric quantity string; anything else as is. */
function formatQuantity(value: string): string {
  const n = Number(value);
  if (!Number.isFinite(n)) return value;
  return n.toLocaleString('en-US', { maximumFractionDigits: 20 });
}

/** One rate entry of a ServicePricing: who it applies to and what it costs. */
export type ServicePricingRateLine = {
  /** The dimension match, "Everything else" for the catch-all beside matches, or none. */
  label?: string;
  /** One price for a flat rate, one per band for a tiered rate. */
  prices: string[];
};

/**
 * Every price a ServicePricing charges, one line per rate entry, for detail
 * views. Tiered rates list each band with its range, e.g. "First 200 GB: $0 / GB".
 */
export const describeServicePricingRates = (
  pricing: ComMiloapisBillingV1Alpha1ServicePricing
): ServicePricingRateLine[] => {
  const spec = pricing.spec;
  if (!spec) return [];

  const fixed = formatFixedCharge(spec);
  if (fixed) return [{ prices: [fixed] }];

  const unit = spec.pricingUnit?.trim();
  const perUnit = (rate: string) => formatUnitPrice(`$${rate}`, unit);
  const withUnit = (quantity: string) => (unit ? `${quantity} ${unit}` : quantity);
  const rates = spec.rates ?? [];
  const hasMatches = rates.some((rate) => rate.match);

  return rates.map((rate) => {
    const label = rate.match
      ? formatRateMatch(rate.match)
      : hasMatches
        ? 'Everything else'
        : undefined;

    if (rate.flat) return { label, prices: [perUnit(rate.flat)] };

    let from: string | undefined;
    const prices = (rate.tiered ?? []).map((band) => {
      let range: string;
      if (band.upTo) {
        range = from
          ? withUnit(`${formatQuantity(from)}–${formatQuantity(band.upTo)}`)
          : `First ${withUnit(formatQuantity(band.upTo))}`;
      } else {
        range = from ? `Over ${withUnit(formatQuantity(from))}` : 'All usage';
      }
      from = band.upTo || from;
      return `${range}: ${perUnit(band.rate)}`;
    });
    return { label, prices };
  });
};

/** Muted secondary line: internal resource id when it differs from the display label. */
export const getServicePricingSubtext = (
  pricing: ComMiloapisBillingV1Alpha1ServicePricing,
  displayName: string
): string | undefined => getResourceNameSubtext(displayName, pricing.metadata?.name);

export type ServicePricingCatalogService = {
  /** Human-readable Service Catalog name (e.g. Network Services). */
  displayName: string;
  /** metadata.name for linking into Service Catalog. */
  catalogName: string;
  /** Canonical serviceName when useful as secondary context. */
  canonicalName?: string;
};

/** Index services by metadata.name and spec.serviceName for pricing joins. */
export const indexServicesByRef = (
  services: ComMiloapisServicesV1Alpha1Service[]
): Map<string, ComMiloapisServicesV1Alpha1Service> => {
  const map = new Map<string, ComMiloapisServicesV1Alpha1Service>();
  for (const service of services) {
    const catalogName = service.metadata?.name?.trim();
    const canonicalName = service.spec?.serviceName?.trim();
    if (catalogName) map.set(catalogName, service);
    if (canonicalName) map.set(canonicalName, service);
  }
  return map;
};

export const resolveServicePricingCatalogService = (
  pricing: ComMiloapisBillingV1Alpha1ServicePricing,
  servicesByRef: Map<string, ComMiloapisServicesV1Alpha1Service>
): ServicePricingCatalogService | undefined => {
  const serviceRef = pricing.spec?.serviceRef?.trim();
  if (!serviceRef) return undefined;

  const service = servicesByRef.get(serviceRef);
  if (!service) {
    return {
      displayName: humanizeSlug(serviceRef.split('.')[0] ?? serviceRef),
      catalogName: serviceRef,
      canonicalName: serviceRef,
    };
  }

  const catalogName = service.metadata?.name?.trim() ?? serviceRef;
  const displayName = service.spec?.displayName?.trim() || catalogName;
  const canonicalName = service.spec?.serviceName?.trim();
  return {
    displayName,
    catalogName,
    canonicalName: canonicalName && canonicalName !== displayName ? canonicalName : undefined,
  };
};

/**
 * ServicePricings that bill a service, matched on spec.serviceRef (the
 * service's canonical serviceName, e.g. networking.datumapis.com). Sorted by
 * display name.
 */
export const getServicePricingsForService = (
  pricings: ComMiloapisBillingV1Alpha1ServicePricing[],
  service: ComMiloapisServicesV1Alpha1Service
): ComMiloapisBillingV1Alpha1ServicePricing[] => {
  const refs = new Set(
    [service.spec?.serviceName, service.metadata?.name]
      .map((ref) => ref?.trim())
      .filter((ref): ref is string => Boolean(ref))
  );
  return pricings
    .filter((pricing) => refs.has(pricing.spec?.serviceRef?.trim() ?? ''))
    .sort((a, b) => getServicePricingDisplayName(a).localeCompare(getServicePricingDisplayName(b)));
};

/** metadata.name of the billing.miloapis.com Service / ServiceConfiguration. */
export const BILLING_SERVICE_CONFIGURATION_NAME = 'billing-miloapis-com';

export const orgNameFromNamespace = (namespace?: string): string => {
  if (!namespace) return '';
  const prefix = 'organization-';
  return namespace.startsWith(prefix) ? namespace.slice(prefix.length) : namespace;
};

export const getBillingAccountDisplayName = (
  account: ComMiloapisBillingV1Alpha1BillingAccount
): string =>
  account.metadata?.annotations?.[BILLING_ACCOUNT_DISPLAY_NAME_ANNOTATION] ??
  account.spec?.contactInfo?.businessName ??
  account.spec?.contactInfo?.name ??
  account.metadata?.name ??
  'Unnamed billing account';

/** Prefer human label; fall back to the k8s resource name. */
export const getPaymentMethodDisplayName = (
  method: ComMiloapisBillingV1Alpha1PaymentMethod
): string => method.spec?.displayName?.trim() || method.metadata?.name || 'Unnamed payment method';

/**
 * Resource name to show as muted subtext under a display name.
 * Returns undefined when it would duplicate the primary label.
 */
export const getResourceNameSubtext = (
  displayName: string,
  resourceName: string | undefined
): string | undefined => {
  const name = resourceName?.trim();
  if (!name || name === displayName) return undefined;
  return name;
};

export const isDefaultPaymentMethod = (
  method: ComMiloapisBillingV1Alpha1PaymentMethod,
  account: ComMiloapisBillingV1Alpha1BillingAccount | undefined
): boolean => account?.spec?.defaultPaymentMethodRef?.name === method.metadata?.name;

export const getPaymentMethodsForAccount = (
  methods: readonly ComMiloapisBillingV1Alpha1PaymentMethod[],
  accountName: string,
  namespace?: string
): ComMiloapisBillingV1Alpha1PaymentMethod[] =>
  methods.filter((method) => {
    if (method.spec?.billingAccountRef?.name !== accountName) return false;
    if (namespace && method.metadata?.namespace && method.metadata.namespace !== namespace) {
      return false;
    }
    return true;
  });

/**
 * Formats payment-method failure for Status tooltips.
 * Prefers the human-readable failureMessage from the provider.
 */
export const formatPaymentMethodFailureTooltip = (
  method: ComMiloapisBillingV1Alpha1PaymentMethod
): string => {
  const message =
    method.status?.failureMessage?.trim() || method.status?.failureReason?.trim() || '';
  return message ? `Provider error: ${message}` : 'Provider error';
};

/**
 * Critical payment failure: the sole PM is Failed, or (with multiple PMs) the default is Failed.
 * Non-default failures when other PMs exist are not critical.
 */
export const getCriticalFailedPaymentMethod = (
  account: ComMiloapisBillingV1Alpha1BillingAccount,
  paymentMethods: readonly ComMiloapisBillingV1Alpha1PaymentMethod[]
): ComMiloapisBillingV1Alpha1PaymentMethod | undefined => {
  const accountName = account.metadata?.name;
  if (!accountName) return undefined;

  const methods = getPaymentMethodsForAccount(
    paymentMethods,
    accountName,
    account.metadata?.namespace
  );
  if (methods.length === 0) return undefined;

  if (methods.length === 1) {
    return methods[0].status?.phase === 'Failed' ? methods[0] : undefined;
  }

  const defaultMethod = methods.find((method) => isDefaultPaymentMethod(method, account));
  return defaultMethod?.status?.phase === 'Failed' ? defaultMethod : undefined;
};

export const billingAccountHasCriticalPaymentFailure = (
  account: ComMiloapisBillingV1Alpha1BillingAccount,
  paymentMethods: readonly ComMiloapisBillingV1Alpha1PaymentMethod[]
): boolean => Boolean(getCriticalFailedPaymentMethod(account, paymentMethods));

export type BillingAccountDisplayStatus = {
  state: string;
  tooltip?: string;
};

/**
 * Prefer Failed when payment failure is critical; otherwise the account's
 * phase, in staff's words: a Ready account is one that's active, so it
 * reads "Active", in the badge's green.
 */
export const getBillingAccountDisplayStatus = (
  account: ComMiloapisBillingV1Alpha1BillingAccount,
  paymentMethods: readonly ComMiloapisBillingV1Alpha1PaymentMethod[]
): BillingAccountDisplayStatus => {
  const failedMethod = getCriticalFailedPaymentMethod(account, paymentMethods);
  if (failedMethod) {
    return {
      state: 'Failed',
      tooltip: formatPaymentMethodFailureTooltip(failedMethod),
    };
  }
  const phase = account.status?.phase ?? 'Unknown';
  return { state: phase === 'Ready' ? 'Active' : phase };
};

export const getActiveProjectBinding = (
  bindings: readonly ComMiloapisBillingV1Alpha1BillingAccountBinding[],
  projectName: string
): ComMiloapisBillingV1Alpha1BillingAccountBinding | undefined =>
  bindings.find(
    (binding) =>
      binding.spec?.projectRef?.name === projectName &&
      (!binding.status?.phase || binding.status.phase === 'Active')
  );

export const getActiveBindingsForAccount = (
  bindings: readonly ComMiloapisBillingV1Alpha1BillingAccountBinding[],
  accountName: string
): ComMiloapisBillingV1Alpha1BillingAccountBinding[] =>
  bindings.filter(
    (binding) =>
      binding.spec?.billingAccountRef?.name === accountName &&
      (!binding.status?.phase || binding.status.phase === 'Active')
  );

export const formatBillingAddress = (
  address: NonNullable<
    NonNullable<ComMiloapisBillingV1Alpha1BillingAccount['spec']>['contactInfo']
  >['address']
): string => {
  if (!address) return '';
  return [
    address.line1,
    address.line2,
    [address.city, address.region].filter(Boolean).join(', '),
    address.postalCode,
    address.country,
  ]
    .filter(Boolean)
    .join('\n');
};
