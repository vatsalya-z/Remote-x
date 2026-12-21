import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Inject,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { CurrentUser, SupabaseAuthGuard } from '../auth/auth.guard';
import type { AuthenticatedUser } from '../auth/auth.service';
import { BillingService } from './billing.service';
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { CreateCheckoutDto } from './billing.types';

@Controller('billing')
export class BillingController {
  constructor(@Inject(BillingService) private readonly billingService: BillingService) {}

  @Get('plans')
  getPlans() {
    return { items: this.billingService.listPlans() };
  }

  @Get('subscription')
  @UseGuards(SupabaseAuthGuard)
  getSubscription(@CurrentUser() user: AuthenticatedUser) {
    return this.billingService.getSubscriptionForUser(user.id);
  }

  @Get('invoices')
  @UseGuards(SupabaseAuthGuard)
  getInvoices(@CurrentUser() user: AuthenticatedUser) {
    return { items: this.billingService.listInvoicesForUser(user.id) };
  }

  @Post('checkout-session')
  @UseGuards(SupabaseAuthGuard)
  async createCheckout(@CurrentUser() user: AuthenticatedUser, @Body() dto: CreateCheckoutDto) {
    return this.billingService.createCheckoutSession(user.id, dto);
  }

  @Post('cancel')
  @UseGuards(SupabaseAuthGuard)
  @HttpCode(200)
  async cancel(@CurrentUser() user: AuthenticatedUser) {
    return this.billingService.cancelSubscription(user.id);
  }

  @Post('webhooks/razorpay')
  @HttpCode(200)
  async razorpayWebhook(
    @Headers('x-razorpay-signature') sig: string | undefined,
    @Req() req: { rawBody?: Buffer; body?: unknown },
  ) {
    const raw = req.rawBody ? req.rawBody.toString('utf8') : JSON.stringify(req.body ?? {});
    return this.billingService.processWebhook('razorpay', raw, sig);
  }

  @Post('webhooks/stripe')
  @HttpCode(200)
  async stripeWebhook(
    @Headers('stripe-signature') sig: string | undefined,
    @Req() req: { rawBody?: Buffer; body?: unknown },
  ) {
    const raw = req.rawBody ? req.rawBody.toString('utf8') : JSON.stringify(req.body ?? {});
    return this.billingService.processWebhook('stripe', raw, sig);
  }
}
