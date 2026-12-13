/**
 * Paystack Routes
 * Express router for all Paystack payment endpoints
 */
// Split out of routes.ts for issue #17 (no route file over about 800 lines). Paths, guards and responses are unchanged.
import express, { Request, Response, Router } from 'express';
import { authenticateToken, AuthRequest } from '../../../../middleware/auth';
import { hasActiveMembership, applyPlanCredits } from '../../../../services/membership-service';
import { queueFailedWebhook } from '../../../../services/webhook-retry-service';
import { storage } from '../../../../storage';
import { recordWebhookReceived } from '../../webhook-helper';
import { PaymentAuditService } from '../../audit';
import { generateInvoiceForTransaction } from '../../invoice-service';
import { emailService } from '../../../../services/email-service';
import { NotificationService } from '../../../../services/notification-service';
import {
  getPaystackClient,
  isPaystackEnabled,
  isPaystackConfigured,
  getPaystackCurrency,
  getPaystackConfig,
  getSupportedCurrencies,
  getPaystackPublicKey,
  initializePaystackTransaction,
  verifyPaystackTransaction,
  fetchPaystackSubscription,
  disablePaystackSubscription,
  verifyWebhookSignature,
  initiateRefund,
  generateReference,
  createPaystackCustomer,
  fetchPaystackCustomer,
} from './service';
import {
  handleChargeSuccess,
  handleSubscriptionCreate,
  handleSubscriptionDisable,
  handleSubscriptionNotRenew,
  handleInvoiceCreate,
  handleInvoicePaymentFailed,
  handleTransferSuccess,
  handleTransferFailed,
  handleRefundProcessed,
  handleChargeback,
  handlePaymentRequestPending,
  handlePaymentRequestSuccess,
} from './handlers';
import { FRONTEND_URL } from '../../webhook-helper';
import { logger } from '../../../../utils/logger';

export function registerPaystackWebhookRoutes(router: Router): void {
router.post('/webhook', async (req, res) => {
  const rawReq = req as Request & { rawBody?: Buffer };
  const signature = req.headers['x-paystack-signature'] as string;

  try {
    const rawBody = rawReq.rawBody || Buffer.from(JSON.stringify(req.body));
    const isValid = await verifyWebhookSignature(rawBody.toString(), signature || '');

    if (!isValid) {
      logger.error('Webhook signature verification failed', undefined, 'Paystack');
      return res.status(400).send('Invalid signature');
    }

    await recordWebhookReceived('paystack');

    const event = req.body;
    const eventType = event.event;
    const data = event.data;

    logger.info(`Webhook received: ${eventType}`, undefined, 'Paystack');

    let result;

    try {
      switch (eventType) {
        case 'charge.success':
          result = await handleChargeSuccess(data);
          break;

        case 'subscription.create':
          result = await handleSubscriptionCreate(data);
          break;

        case 'subscription.disable':
          result = await handleSubscriptionDisable(data);
          break;

        case 'subscription.not_renew':
          result = await handleSubscriptionNotRenew(data);
          break;

        case 'invoice.create':
          result = await handleInvoiceCreate(data);
          break;

        case 'invoice.payment_failed':
          result = await handleInvoicePaymentFailed(data);
          break;

        case 'transfer.success':
          result = await handleTransferSuccess(data);
          break;

        case 'transfer.failed':
          result = await handleTransferFailed(data);
          break;

        case 'refund.processed':
          result = await handleRefundProcessed(data);
          break;

        case 'charge.dispute.create':
        case 'charge.dispute.remind':
        case 'charge.dispute.resolve':
          result = await handleChargeback(data);
          break;

        case 'paymentrequest.pending':
          result = await handlePaymentRequestPending(data);
          break;

        case 'paymentrequest.success':
          result = await handlePaymentRequestSuccess(data);
          break;

        default:
          logger.info(`Unhandled event type: ${eventType}`, undefined, 'Paystack');
          result = { success: true, action: 'unhandled' };
      }

      await PaymentAuditService.logWebhookReceived('paystack', eventType, result?.success || false, { eventId: event.id });

      res.json({ received: true });
    } catch (error: any) {
      logger.error('Webhook processing error', error, 'Paystack');
      
      await queueFailedWebhook(
        'paystack',
        eventType,
        event.id || `paystack_${Date.now()}`,
        data,
        error.message || 'Unknown error'
      );
      
      res.status(500).json({ error: 'Webhook processing failed' });
    }
  } catch (error: any) {
    logger.error('Webhook error', error, 'Paystack');
    res.status(500).json({ error: 'Webhook processing failed' });
  }
});

router.post('/verify-payment', authenticateToken, async (req: AuthRequest, res: Response) => {
  try {
    const isEnabled = await isPaystackEnabled();
    if (!isEnabled) {
      return res.status(400).json({ error: 'Paystack payments are not enabled' });
    }

    const { reference } = req.body;
    const userId = req.userId!;

    if (!reference) {
      return res.status(400).json({ error: 'Reference required' });
    }

    const verification = await verifyPaystackTransaction(reference);

    if (verification.status !== 'success') {
      return res.json({
        success: false,
        status: 'pending',
        message: 'Transaction not yet completed',
      });
    }

    const metadata = verification.metadata || {};

    if (metadata.userId !== userId) {
      return res.status(403).json({ error: 'Unauthorized' });
    }

    const existingTx = await storage.getPaymentTransactionByGatewayId('paystack', reference);
    if (existingTx) {
      return res.json({
        success: true,
        status: 'already_processed',
        transactionId: existingTx.id,
        type: existingTx.type,
        credits: existingTx.creditsAwarded,
      });
    }

    if (metadata.type === 'subscription') {
      const plan = await storage.getPlan(metadata.planId);
      if (!plan) {
        return res.status(404).json({ error: 'Plan not found' });
      }

      const billingPeriod = metadata.billingPeriod || 'monthly';
      const currentPeriodEnd = new Date();
      if (billingPeriod === 'yearly') {
        currentPeriodEnd.setFullYear(currentPeriodEnd.getFullYear() + 1);
      } else {
        currentPeriodEnd.setMonth(currentPeriodEnd.getMonth() + 1);
      }

      const subscriptionCode = verification.authorization?.authorization_code;
      const customerCode = verification.customer?.customer_code;

      const existingSub = await storage.getUserSubscription(userId);
      if (existingSub) {
        await storage.updateUserSubscription(existingSub.id, {
          planId: metadata.planId,
          status: 'active',
          currentPeriodStart: new Date(),
          currentPeriodEnd,
          paystackSubscriptionCode: subscriptionCode,
          paystackCustomerCode: customerCode,
          cancelAtPeriodEnd: false,
          billingPeriod,
        });
      } else {
        await storage.createUserSubscription({
          userId,
          planId: metadata.planId,
          status: 'active',
          currentPeriodStart: new Date(),
          currentPeriodEnd,
          paystackSubscriptionCode: subscriptionCode,
          paystackCustomerCode: customerCode,
          cancelAtPeriodEnd: false,
          billingPeriod,
        });
      }

      await storage.updateUser(userId, {
        planType: plan.name,
        planExpiresAt: currentPeriodEnd,
      });

      await NotificationService.notifyMembershipUpgraded(userId, plan.name);

      const amount = (verification.amount / 100).toFixed(2);
      const currency = verification.currency || 'NGN';
      const userSub = await storage.getUserSubscription(userId);

      try {
        const newTransaction = await storage.createPaymentTransaction({
          userId,
          type: 'subscription',
          gateway: 'paystack',
          gatewayTransactionId: reference,
          gatewaySubscriptionId: subscriptionCode,
          amount,
          currency,
          planId: metadata.planId,
          subscriptionId: userSub?.id,
          description: `${plan.displayName || plan.name} Subscription`,
          billingPeriod,
          status: 'completed',
          completedAt: new Date(),
        });

        await PaymentAuditService.logSubscriptionCreated(
          'paystack',
          userId,
          subscriptionCode || reference,
          metadata.planId,
          billingPeriod,
          { amount: parseFloat(amount), currency }
        );

        try {
          await generateInvoiceForTransaction(newTransaction.id);
          await emailService.sendPurchaseConfirmation(newTransaction.id);
        } catch (emailError: any) {
          logger.error('Failed to send purchase confirmation email', emailError, 'Paystack');
        }
      } catch (txError: any) {
        if (!txError.message?.includes('unique') && !txError.message?.includes('duplicate')) {
          throw txError;
        }
      }

      return res.json({
        success: true,
        message: 'Subscription activated successfully',
        plan: plan.name,
        expiresAt: currentPeriodEnd,
      });
    } else if (metadata.type === 'credits') {
      const pkg = await storage.getCreditPackage(metadata.packageId);
      if (!pkg) {
        return res.status(404).json({ error: 'Package not found' });
      }

      try {
        await storage.addCreditsAtomic(userId, pkg.credits, `Purchased ${pkg.name}`, reference);

        const amount = (verification.amount / 100).toFixed(2);
        const currency = verification.currency || 'NGN';

        const creditTransaction = await storage.createPaymentTransaction({
          userId,
          type: 'credits',
          gateway: 'paystack',
          gatewayTransactionId: reference,
          amount,
          currency,
          creditPackageId: pkg.id,
          description: `${pkg.name} - ${pkg.credits} Credits`,
          creditsAwarded: pkg.credits,
          status: 'completed',
          completedAt: new Date(),
        });

        await PaymentAuditService.logCreditsAwarded(
          'paystack',
          userId,
          creditTransaction.id,
          pkg.credits,
          { packageName: pkg.name, amount: parseFloat(amount) }
        );

        try {
          await generateInvoiceForTransaction(creditTransaction.id);
          await emailService.sendPurchaseConfirmation(creditTransaction.id);
        } catch (emailError: any) {
          logger.error('Failed to send credits purchase confirmation email', emailError, 'Paystack');
        }
      } catch (error: any) {
        if (!error.message?.includes('unique') && !error.message?.includes('duplicate')) {
          throw error;
        }
        logger.info(`Payment ${reference} already processed, skipping credit addition`, undefined, 'Paystack');
      }

      const user = await storage.getUser(userId);

      return res.json({
        success: true,
        message: 'Credits added successfully',
        credits: pkg.credits,
        newBalance: user?.credits || 0,
      });
    } else {
      const result = await handleChargeSuccess(verification);
      if (result.success) {
        return res.json({
          success: true,
          status: 'completed',
          action: result.action,
          transactionId: result.transactionId,
        });
      } else {
        return res.status(400).json({
          success: false,
          error: result.error,
        });
      }
    }
  } catch (error: any) {
    logger.error('Verify payment error', error, 'Paystack');
    res.status(500).json({ error: 'Failed to verify payment' });
  }
});
}
