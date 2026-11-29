import { useQuery } from '@tanstack/react-query';
import { api } from '@/api/client';
import type { Checkout, DonateConfig, DonationStatus } from '@/api/types';

/** What the gateway's checkout hands back after the donor pays. */
export interface CheckoutResult {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
}

interface RazorpayInstance { open: () => void; on: (event: string, cb: (r: { error?: { description?: string } }) => void) => void }
declare global {
  interface Window { Razorpay?: new (options: Record<string, unknown>) => RazorpayInstance }
}

const SCRIPT = 'https://checkout.razorpay.com/v1/checkout.js';

function loadRazorpay(): Promise<void> {
  if (window.Razorpay) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = SCRIPT;
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error('The payment page could not be loaded. Check your connection and try again.'));
    document.body.appendChild(s);
  });
}

/**
 * Open Razorpay Checkout for a prepared order. Resolves with the signed result, or null when the donor
 * closes the window. Card/UPI details are entered on Razorpay's page and never reach ParishSphere.
 */
export async function openRazorpay(co: Checkout, color?: string): Promise<CheckoutResult | null> {
  await loadRazorpay();
  return new Promise((resolve, reject) => {
    const rzp = new window.Razorpay!({
      key: co.key_id,
      order_id: co.order_id,
      amount: co.amount_paise,
      currency: co.currency,
      name: co.parish_name,
      description: co.description,
      prefill: { name: co.prefill.name ?? '', email: co.prefill.email ?? '', contact: co.prefill.contact ?? '' },
      notes: { donation: co.code },
      theme: color ? { color } : undefined,
      handler: (r: CheckoutResult) => resolve(r),
      modal: { ondismiss: () => resolve(null) },
    });
    rzp.on('payment.failed', (r) => reject(new Error(r.error?.description ?? 'Payment failed')));
    rzp.open();
  });
}

/** Ask the server to verify the signed result with the gateway; only then is the gift counted. */
export async function verifyPayment(co: Checkout, r: CheckoutResult): Promise<DonationStatus> {
  return (await api.post<DonationStatus>(`/public/donations/${co.donation_id}/verify`, { ...r, token: co.token })).data;
}

export async function testPay(co: Checkout, succeed: boolean): Promise<CheckoutResult> {
  return (await api.post<CheckoutResult>(`/public/donations/${co.donation_id}/test-pay`, { token: co.token, succeed })).data;
}

export const usePublicDonateConfig = () =>
  useQuery({ queryKey: ['donate', 'config'], queryFn: async () => (await api.get<DonateConfig>('/public/donations/config')).data, staleTime: 60_000 });
