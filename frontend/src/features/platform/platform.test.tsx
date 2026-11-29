import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { routes } from '@/app/router';
import { useAuthStore } from '@/auth/authStore';
import { renderRoutes } from '@/test/renderWithProviders';
import { API, makeMe, makeToken, server } from '@/test/server';
import { usePlatformAuth } from './client';

const P = `${API}/platform`;
const root = { id: 'U1', email: 'root@parishsphere.org', full_name: 'Root Admin', is_super_admin: true, is_active: true };
const parish = {
  id: 'PAR1', code: 'STPAUL', subdomain: 'stpaul', name: "St. Paul's Church", status: 'ACTIVE', diocese_code: 'CHN',
  diocese_name: 'Chennai Diocese', city: 'Chennai', established_on: null, schema_version: '0013', last_error: null,
  created_at: '2026-11-29T08:00:00', admin_username: null, admin_temporary_password: null,
};
const admin = { id: 'A1', username: 'office', full_name: 'Parish Office', email: null, is_active: true, locked: true, must_change_password: false, last_login_at: null };
const grant = {
  id: 'G1', parish_id: 'PAR1', parish_code: 'STPAUL', parish_name: "St. Paul's Church", platform_user: 'Root Admin',
  reason: 'Help with finance setup', created_at: '2026-11-29T09:00:00', expires_at: '2026-11-29T10:00:00',
  used_at: null, ended_at: null, ended_reason: null, state: 'PENDING',
};

function consoleSignedIn() {
  usePlatformAuth.setState({ token: 'platform-token', expiresAt: Date.now() + 900_000, user: null, ended: null });
}

beforeEach(() => {
  window.sessionStorage.clear();
  usePlatformAuth.setState({ token: null, expiresAt: 0, user: null, ended: null });
  useAuthStore.setState({ status: 'anonymous', user: null, permissions: new Set() });
  server.use(
    http.get(`${P}/auth/me`, () => HttpResponse.json(root)),
    http.get(`${P}/overview`, () => HttpResponse.json({ dioceses: 2, parishes: 3, by_status: { ACTIVE: 2, SUSPENDED: 1 }, active_support_sessions: 1 })),
    http.get(`${P}/support`, () => HttpResponse.json([{ ...grant, state: 'ACTIVE', used_at: '2026-11-29T09:01:00' }])),
  );
});

describe('platform console', () => {
  it('signs a super admin in and shows the overview', async () => {
    let body: unknown = null;
    server.use(
      http.post(`${P}/auth/login`, async ({ request }) => {
        body = await request.json();
        return HttpResponse.json({ access_token: 'platform-token', token_type: 'bearer', expires_in: 900 });
      }),
    );
    renderRoutes(routes, '/platform');
    expect(await screen.findByRole('heading', { name: 'ParishSphere Console' })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/^Email/), { target: { value: 'root@parishsphere.org' } });
    fireEvent.change(screen.getByLabelText(/^Password/), { target: { value: 'Sup3r-secret!' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByRole('heading', { name: 'Overview' })).toBeInTheDocument();
    expect(body).toEqual({ email: 'root@parishsphere.org', password: 'Sup3r-secret!' });
    expect(await screen.findByText('2 active · 0 on trial')).toBeInTheDocument();
    expect(await screen.findByText('Help with finance setup')).toBeInTheDocument();
    expect(window.sessionStorage.getItem('ps.platform')).toContain('platform-token');
  });

  it('helps a locked-out administrator and opens the parish for support', async () => {
    consoleSignedIn();
    const sent: Record<string, unknown>[] = [];
    server.use(
      http.get(`${P}/parishes/PAR1`, () => HttpResponse.json(parish)),
      http.get(`${P}/parishes/PAR1/stats`, () => HttpResponse.json({ families: 42, members: 160, staff_users: 6, portal_accounts: 3, last_staff_login_at: null })),
      http.get(`${P}/parishes/PAR1/admins`, () => HttpResponse.json([admin])),
      http.get(`${P}/parishes/PAR1/audit`, () => HttpResponse.json([{ occurred_at: '2026-11-29T08:00:00', action: 'CREATE', actor: 'Root Admin', entity_type: 'parish', ip: null, details: null }])),
      http.post(`${P}/parishes/PAR1/admins/A1/reset-password`, async ({ request }) => {
        sent.push((await request.json()) as Record<string, unknown>);
        return HttpResponse.json({ method: 'TEMPORARY', temporary_password: 'Tmp-pass-123-Aa1', message: 'ok' });
      }),
      http.post(`${P}/parishes/PAR1/support`, async ({ request }) => {
        sent.push((await request.json()) as Record<string, unknown>);
        return HttpResponse.json({ grant, code: 'one-time-code', url: 'http://stpaul.example.org/support#code=one-time-code' }, { status: 201 });
      }),
    );
    renderRoutes(routes, '/platform/parishes/PAR1');
    expect(await screen.findByRole('heading', { name: "St. Paul's Church" })).toBeInTheDocument();
    expect(await screen.findByText('42')).toBeInTheDocument();
    expect(screen.getByText('Parish registered · Root Admin')).toBeInTheDocument();

    fireEvent.click(await screen.findByRole('button', { name: 'Temporary password' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Reset' }));
    expect(await screen.findByTestId('secret')).toHaveTextContent('Tmp-pass-123-Aa1');
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(screen.queryByTestId('secret')).not.toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: 'Open as administrator' }));
    const d = await screen.findByRole('dialog', { name: "Open St. Paul's Church" });
    fireEvent.change(within(d).getByLabelText(/^Reason/), { target: { value: 'Help with finance setup' } });
    fireEvent.click(within(d).getByRole('button', { name: 'Start support session' }));
    const link = await within(d).findByRole('link', { name: "Open St. Paul's Church" });
    // jsdom runs on bare localhost: the link stays on this origin and names the parish.
    expect(link.getAttribute('href')).toMatch(/\/support#code=one-time-code&parish=STPAUL$/);
    expect(link).toHaveAttribute('target', '_blank');
    expect(sent).toEqual([{ method: 'TEMPORARY' }, { reason: 'Help with finance setup', minutes: 60 }]);
  });

  it('sends a non-super admin away', async () => {
    consoleSignedIn();
    server.use(http.get(`${P}/auth/me`, () => HttpResponse.json({ ...root, is_super_admin: false })));
    renderRoutes(routes, '/platform');
    expect(await screen.findByText('This console needs a super admin account.')).toBeInTheDocument();
  });
});

describe('support sign-in on the parish site', () => {
  it('exchanges the one-time code, hides it from the address bar and shows the support banner', async () => {
    let code: unknown = null;
    const me = makeMe({ full_name: 'Root Admin (platform support)', account_type: 'SUPPORT', support_ends_at: '2026-11-29T10:00:00' });
    server.use(
      http.post(`${API}/auth/support/exchange`, async ({ request }) => {
        code = ((await request.json()) as { code: string }).code;
        return HttpResponse.json(makeToken(me));
      }),
    );
    window.history.replaceState(null, '', '/support#code=one-time-code&parish=STPAUL');
    renderRoutes(routes, '/support');
    expect(await screen.findByText(/Platform support session: Root Admin \(platform support\)/)).toBeInTheDocument();
    expect(code).toBe('one-time-code');
    expect(window.location.hash).toBe('');
    expect(window.localStorage.getItem('ps.parishCode')).toBe('STPAUL');
    expect(useAuthStore.getState().user?.account_type).toBe('SUPPORT');
  });

  it('explains an expired or used link', async () => {
    server.use(
      http.post(`${API}/auth/support/exchange`, () =>
        HttpResponse.json({ error: { code: 'SUPPORT_CODE_INVALID', message: 'This support link is invalid, already used or expired.', details: [] } }, { status: 401 })),
    );
    window.history.replaceState(null, '', '/support#code=used-code');
    renderRoutes(routes, '/support');
    expect(await screen.findByText(/already used or expired/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Go to sign-in' })).toBeInTheDocument();
  });
});
