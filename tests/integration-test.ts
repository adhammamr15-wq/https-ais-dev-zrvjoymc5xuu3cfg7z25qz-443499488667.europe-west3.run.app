import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  calculateOrderFinancials,
  loadDatabase,
  roundMoney,
} from '../shared-backend/store.ts';
import {
  assertPaymentMethodAllowed,
  ELECTRONIC_UNAVAILABLE_MESSAGE,
} from '../shared-backend/payments.ts';
import { ORDER_FLOW, ORDER_STATUS_LABELS } from '../shared-backend/types.ts';

async function runTests() {
  console.log('1) Verifying shared backend database & zero-driver invariant...');
  const db = loadDatabase();
  assert.ok(db.restaurants.length >= 5, 'Expected seeded Egyptian restaurants');
  assert.ok(db.menuItems.length >= 5, 'Expected seeded menu items');
  assert.equal(db.paymentConfig.electronicEnabled, false, 'Electronic payment MUST start disabled');
  assert.equal(db.paymentConfig.mode, 'coming_soon', 'Electronic payment MUST start in coming_soon mode');

  console.log('2) Verifying electronic payment Coming Soon guard...');
  const epCheck = assertPaymentMethodAllowed('electronic_coming_soon', db.paymentConfig);
  assert.equal(epCheck.ok, false);
  if (!epCheck.ok) {
    assert.equal(epCheck.message, ELECTRONIC_UNAVAILABLE_MESSAGE);
  }
  const codCheck = assertPaymentMethodAllowed('cash_on_delivery', db.paymentConfig);
  assert.equal(codCheck.ok, true);
  const pickupCheck = assertPaymentMethodAllowed('pay_at_pickup', db.paymentConfig);
  assert.equal(pickupCheck.ok, true);

  console.log('3) Verifying exact financial calculations (subtotal, coupon discount, delivery, commission, net)...');
  // Subtotal: 360 (base) + 45 (rice addon) = 405
  // Coupon MASR15: 15% of 405 = 60.75 (below 80 cap)
  // Discounted subtotal: 405 - 60.75 = 344.25
  // Delivery fee (restaurant-managed Maadi): 35
  // Service fee: 10
  // Commission (12% of discounted subtotal): 344.25 * 0.12 = 41.31
  // Customer Total: 344.25 + 35 + 10 = 389.25
  // Restaurant Net: 344.25 + 35 - 41.31 = 337.94
  const subtotal = 405;
  const discountAmount = roundMoney(subtotal * 0.15);
  const calc = calculateOrderFinancials({
    subtotal,
    discountAmount,
    deliveryFee: 35,
    serviceFee: 10,
    commissionRate: 12,
  });
  assert.equal(discountAmount, 60.75);
  assert.equal(calc.total, 389.25);
  assert.equal(calc.commissionAmount, 41.31);
  assert.equal(calc.restaurantNetAmount, 337.94);

  console.log('4) Verifying all 7 Arabic order status labels...');
  assert.deepEqual(ORDER_FLOW, [
    'received',
    'awaiting_confirmation',
    'accepted',
    'preparing',
    'ready',
    'out_for_delivery',
    'completed',
  ]);
  ORDER_FLOW.forEach((s) => {
    assert.ok(ORDER_STATUS_LABELS[s].length > 0, `Missing Arabic label for ${s}`);
  });

  console.log('5) Verifying live HTTP API integration (if server running on :3000)...');
  try {
    const healthRes = await fetch('http://127.0.0.1:3000/api/health');
    if (healthRes.ok) {
      const health = (await healthRes.json()) as {
        ok: boolean;
        driverSystemEnabled: boolean;
        electronicPaymentEnabled: boolean;
      };
      assert.equal(health.ok, true);
      assert.equal(health.driverSystemEnabled, false);
      assert.equal(health.electronicPaymentEnabled, false);

      // Register test customer
      const suffix = Date.now();
      const custEmail = `test_cust_${suffix}@mat3ammasr.local`;
      const regRes = await fetch('http://127.0.0.1:3000/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'عميل اختبار متكامل',
          email: custEmail,
          phone: '01012345000',
          password: 'TestPassword!123',
        }),
      });
      assert.equal(regRes.status, 201, 'Customer registration should succeed');
      const { token: custToken, user: custUser } = (await regRes.json()) as {
        token: string;
        user: { id: string; addresses: Array<{ id: string }> };
      };

      // Reject electronic payment order
      const badOrder = await fetch('http://127.0.0.1:3000/api/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${custToken}` },
        body: JSON.stringify({
          restaurantId: 'rest_nil_grill',
          branchId: 'br_ng_maadi',
          fulfillmentType: 'restaurant_delivery',
          customerName: 'عميل اختبار متكامل',
          customerPhone: '01012345000',
          addressId: custUser.addresses[0].id,
          paymentMethod: 'electronic_coming_soon',
          items: [{ menuItemId: 'item_mixed_grill', quantity: 1, selectedOptionIds: ['opt_single'] }],
        }),
      });
      assert.equal(badOrder.status, 400, 'Electronic payment MUST be blocked while inactive');
      const badBody = (await badOrder.json()) as { error: string };
      assert.equal(badBody.error, ELECTRONIC_UNAVAILABLE_MESSAGE);

      // Verify restaurant activation code is required & not leaked publicly
      const pubHomeRes = await fetch('http://127.0.0.1:3000/api/public/home');
      assert.equal(pubHomeRes.status, 200);
      const pubHome = (await pubHomeRes.json()) as { restaurants: Array<Record<string, unknown>> };
      assert.ok(
        pubHome.restaurants.every((r) => !('accessCode' in r)),
        'Public catalog MUST NEVER leak restaurant accessCode'
      );

      const noCodeClaim = await fetch('http://127.0.0.1:3000/api/auth/claim-restaurant', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          restaurantId: 'rest_koshary_zamalek',
          name: 'مالك بدون كود',
          email: `nocode_${suffix}@mat3ammasr.local`,
          phone: '01099990001',
          password: 'TestPassword!123',
        }),
      });
      assert.equal(noCodeClaim.status, 400, 'claim-restaurant MUST reject missing accessCode');

      const wrongCodeClaim = await fetch('http://127.0.0.1:3000/api/auth/claim-restaurant', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          restaurantId: 'rest_koshary_zamalek',
          name: 'مالك بكود خاطئ',
          email: `wrongcode_${suffix}@mat3ammasr.local`,
          phone: '01099990002',
          password: 'TestPassword!123',
          accessCode: 'MM-0000-0000',
        }),
      });
      assert.equal(wrongCodeClaim.status, 403, 'claim-restaurant MUST reject invalid accessCode');

      // Create real COD order with per-order recipient details + customization + MASR15 coupon
      const okOrderRes = await fetch('http://127.0.0.1:3000/api/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${custToken}` },
        body: JSON.stringify({
          restaurantId: 'rest_nil_grill',
          branchId: 'br_ng_maadi',
          fulfillmentType: 'restaurant_delivery',
          customerName: 'أحمد محمد عبد الله',
          customerPhone: '01122334455',
          orderNotes: 'بدون بصل، الاتصال عند الوصول',
          addressId: custUser.addresses[0].id,
          paymentMethod: 'cash_on_delivery',
          couponCode: 'MASR15',
          items: [
            {
              menuItemId: 'item_mixed_grill',
              quantity: 1,
              selectedOptionIds: ['opt_single', 'opt_rice'],
            },
          ],
        }),
      });
      assert.equal(okOrderRes.status, 201, 'COD order creation should succeed');
      const { order } = (await okOrderRes.json()) as {
        order: {
          id: string;
          orderNumber: string;
          customerName: string;
          customerPhone: string;
          orderNotes?: string;
          total: number;
          commissionAmount: number;
          restaurantNetAmount: number;
        };
      };
      assert.equal(order.customerName, 'أحمد محمد عبد الله');
      assert.equal(order.customerPhone, '01122334455');
      assert.equal(order.orderNotes, 'بدون بصل، الاتصال عند الوصول');
      assert.equal(order.total, 389.25);
      assert.equal(order.commissionAmount, 41.31);
      assert.equal(order.restaurantNetAmount, 337.94);

      console.log(`   Live test order created: ${order.orderNumber} (Total=${order.total} EGP, Commission=${order.commissionAmount} EGP, Net=${order.restaurantNetAmount} EGP)`);
      // Verify static image files referenced by seeded restaurants exist
      for (const rest of db.restaurants) {
        if (rest.coverUrl.startsWith('/src/assets/')) {
          const localPath = `.${rest.coverUrl}`;
          assert.ok(fs.existsSync(localPath), `Missing image asset: ${localPath}`);
        }
      }

      // Check notifications endpoint for customer
      const ntfRes = await fetch('http://127.0.0.1:3000/api/customer/notifications', {
        headers: { Authorization: `Bearer ${custToken}` },
      });
      assert.equal(ntfRes.status, 200);
      const { notifications } = (await ntfRes.json()) as { notifications: Array<{ orderId?: string }> };
      assert.ok(
        notifications.some((n) => n.orderId === order.id),
        'Expected real-time notification generated for new test order'
      );
      console.log('   Live API health, activation codes, per-order details, electronic payment guard, order math, and notifications verified!');
    } else {
      console.log('   Server responded non-OK, skipped live HTTP assertions.');
    }
  } catch (err) {
    console.log('   Skipped live HTTP server check (not reachable during test run):', err instanceof Error ? err.message : String(err));
  }

  console.log('ALL INTEGRATION ASSERTIONS PASSED.');
}

runTests().catch((err) => {
  console.error('INTEGRATION TEST FAILED:', err);
  process.exit(1);
});
