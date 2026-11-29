import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { routes } from '@/app/router';
import { useAuthStore } from '@/auth/authStore';
import { renderRoutes, signIn } from '@/test/renderWithProviders';
import { API, server } from '@/test/server';

const config = {
  available: true, parish_name: "St. Mary's Church", gateway: 'TEST', allow_anonymous: true, min_amount: '10.00', max_amount: '200000.00',
  receipt_note: 'Eligible under section 80G.',
  purposes: [
    { id: 'P1', code: 'GENERAL', name: 'General church donation', name_local: null, description: null, suggested_amounts: [100, 500, 1000], to_family_anbiyam: false },
    { id: 'P2', code: 'BUILDING', name: 'Building fund', name_local: null, description: 'New parish hall', suggested_amounts: [1000, 5000], to_family_anbiyam: false },
  ],
};
const checkout = { donation_id: 'D1', code: 'DON-2026-000001', token: 'tok', gateway: 'TEST', key_id: 'test_key', order_id: 'order_test_1',
  amount_paise: 500000, currency: 'INR', parish_name: "St. Mary's Church", description: 'Building fund · DON-2026-000001',
  prefill: { name: 'Maria Joseph', email: 'maria@example.org', contact: null } };
const paidStatus = { id: 'D1', code: 'DON-2026-000001', status: 'PAID', amount: '5000.00', purpose: 'Building fund', donor_name: 'Maria Joseph',
  is_anonymous: false, paid_at: '2026-11-29T10:00:00', failure_reason: null, receipt_available: true };

function anonymous() {
  useAuthStore.setState({ status: 'anonymous', user: null, permissions: new Set() });
}

describe('online donations', () => {
  it('lets a visitor give through the checkout and shows the confirmed gift', async () => {
    anonymous();
    const calls: { path: string; body: Record<string, unknown> }[] = [];
    const record = (path: string) => async ({ request }: { request: Request }) => {
      calls.push({ path, body: (await request.json()) as Record<string, unknown> });
    };
    server.use(
      http.get(`${API}/public/donations/config`, () => HttpResponse.json(config)),
      http.post(`${API}/public/donations`, async (ctx) => { await record('create')(ctx); return HttpResponse.json(checkout, { status: 201 }); }),
      http.post(`${API}/public/donations/D1/test-pay`, async (ctx) => {
        await record('test-pay')(ctx);
        return HttpResponse.json({ razorpay_order_id: 'order_test_1', razorpay_payment_id: 'pay_test_x_ok_500000', razorpay_signature: 'sig' });
      }),
      http.post(`${API}/public/donations/D1/verify`, async (ctx) => { await record('verify')(ctx); return HttpResponse.json(paidStatus); }),
      http.get(`${API}/public/donations/D1`, () => HttpResponse.json(paidStatus)),
    );
    renderRoutes(routes, '/donate');
    expect(await screen.findByRole('heading', { name: 'Make a donation' })).toBeInTheDocument();
    expect(screen.getByText('Eligible under section 80G.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('radio', { name: /Building fund/ }));
    fireEvent.click(screen.getByRole('button', { name: '₹5,000' }));
    fireEvent.change(screen.getByLabelText(/^Your name/), { target: { value: 'Maria Joseph' } });
    fireEvent.change(screen.getByLabelText(/^Email/), { target: { value: 'maria@example.org' } });
    expect(screen.getByText(/Test mode: no money is charged/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Donate ₹5,000 securely' }));
    const d = await screen.findByRole('dialog', { name: 'Test payment' });
    fireEvent.click(within(d).getByRole('button', { name: 'Pay (test)' }));
    expect(await screen.findByRole('heading', { name: 'Thank you, Maria Joseph!' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Download receipt' })).toBeInTheDocument();
    expect(calls.map((c) => c.path)).toEqual(['create', 'test-pay', 'verify']);
    expect(calls[0]!.body).toMatchObject({ purpose_id: 'P2', amount: '5000.00', donor_name: 'Maria Joseph', donor_email: 'maria@example.org', is_anonymous: false });
    expect(calls[2]!.body).toMatchObject({ token: 'tok', razorpay_payment_id: 'pay_test_x_ok_500000', razorpay_signature: 'sig' });
  });

  it('explains when the parish does not take online gifts', async () => {
    anonymous();
    server.use(http.get(`${API}/public/donations/config`, () => HttpResponse.json({ ...config, available: false, purposes: [] })));
    renderRoutes(routes, '/donate');
    expect(await screen.findByText(/Online donations are not available/)).toBeInTheDocument();
  });

  it('keeps secrets write-only in the settings', async () => {
    signIn({ permissions: ['donation.view', 'donation.configure', 'finance.view'] });
    let body: Record<string, unknown> = {};
    const settings = { enabled: false, gateway: 'TEST', razorpay_key_id: null, has_key_secret: false, has_webhook_secret: false,
      webhook_url: 'http://stmarys.parishsphere.localhost/api/v1/public/payments/webhook', account_id: null, public_enabled: true,
      allow_anonymous: true, min_amount: '10.00', max_amount: '500000.00', receipt_note: null, test_gateway_allowed: true };
    server.use(
      http.get(`${API}/donation-settings`, () => HttpResponse.json(settings)),
      http.put(`${API}/donation-settings`, async ({ request }) => { body = (await request.json()) as Record<string, unknown>; return HttpResponse.json(settings); }),
      http.get(`${API}/donation-purposes`, () => HttpResponse.json([])),
      http.get(`${API}/finance/accounts`, () => HttpResponse.json([{ id: 'AC1', code: 'BANK', name: 'Parish bank', kind: 'BANK', org_unit: null, bank_name: null,
        account_number_masked: null, opening_balance: '0', opening_date: '2026-01-01', is_active: true, balance: '0', pending: 0 }])),
      http.get(`${API}/finance/categories`, () => HttpResponse.json([])),
    );
    renderRoutes(routes, '/finance/donations/settings');
    fireEvent.mouseDown(await screen.findByLabelText(/^Payment gateway/));
    fireEvent.click(await screen.findByRole('option', { name: 'Razorpay' }));
    expect(screen.getByText(/add this URL with the same webhook secret/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/^Razorpay key id/), { target: { value: 'rzp_live_abc' } });
    fireEvent.change(screen.getByLabelText(/^Razorpay key secret/), { target: { value: 'k3y' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save settings' }));
    await waitFor(() => expect(body.gateway).toBe('RAZORPAY'));
    expect(body).toMatchObject({ razorpay_key_id: 'rzp_live_abc', razorpay_key_secret: 'k3y', razorpay_webhook_secret: null });
  });
});
