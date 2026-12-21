import { IsIn, IsOptional, IsString } from 'class-validator';

export type PlanCode = 'free' | 'pro' | 'business';
export type BillingProvider = 'razorpay' | 'stripe';
export type BillingCurrency = 'INR' | 'USD';

export interface PlanEntitlements {
  maxDevices: number;
  allowMultiMonitor: boolean;
  allowFileTransfer: boolean;
  priorityRelay: boolean;
  maxDeveloperApps: number;
  maxWebhooks: number;
  publicApiRequestsPerMinute: number;
  publicApiMonthlyRequests: number;
}

export interface PlanCatalogItem {
  code: PlanCode;
  name: string;
  description: string;
  monthlyPrices: {
    INR: number;
    USD: number;
  };
  entitlements: PlanEntitlements;
}

export class CreateCheckoutDto {
  @IsIn(['pro', 'business'])
  planCode!: 'pro' | 'business';

  @IsIn(['razorpay', 'stripe'])
  provider!: BillingProvider;

  @IsIn(['INR', 'USD'])
  currency!: BillingCurrency;
}

export class WebhookEventBodyDto {
  @IsString()
  eventId!: string;

  @IsIn(['subscription.activated', 'invoice.paid', 'payment.failed', 'subscription.canceled'])
  eventType!:
    'subscription.activated' | 'invoice.paid' | 'payment.failed' | 'subscription.canceled';

  @IsString()
  userId!: string;

  @IsOptional()
  @IsIn(['free', 'pro', 'business'])
  planCode?: PlanCode;

  @IsOptional()
  @IsIn(['INR', 'USD'])
  currency?: BillingCurrency;

  @IsOptional()
  amountCents?: number;

  @IsOptional()
  @IsString()
  providerSubId?: string;

  @IsOptional()
  @IsString()
  providerInvoiceId?: string;
}
