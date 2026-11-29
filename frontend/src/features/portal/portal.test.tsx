import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { routes } from '@/app/router';
import { renderRoutes, signIn } from '@/test/renderWithProviders';
import { API, server } from '@/test/server';

const family = { username: 'fam000002', full_name: 'Fernando family', account_type: 'FAMILY', roles: [], permissions: [] };
const features = { show_donations: true, allow_requests: true, show_member_dob: true };
const home = {
  family: { id: 'F2', name: 'Fernando' }, family_code: 'FAM000002', anbiyam: 'St. Anne Anbiyam', welcome: 'Peace be with you!', welcome_local: null,
  notices: [{ id: 'N1', title: 'Christmas Mass timings', title_local: 'கிறிஸ்துமஸ் திருப்பலி', body: 'Midnight Mass at 11:30 pm.', body_local: null,
    category: 'WEEKLY', is_important: true, publish_at: '2026-11-20T09:00:00', attachments: [] }],
  events: [{ id: 'A1', title: 'Parish feast novena', date: '2026-12-08', organisation: null }],
  contact: { parish: "St. Mary's Church", address: '12 Santhome High Road, Chennai', phone: '+91 44 2498 0000', email: 'office@stmarys.example.org', website: null,
    clergy: [{ position: 'PARISH_PRIEST', name: 'Rev. Fr. Joseph Antony' }] },
  open_requests: 1, features,
};
const member = (over: object = {}) => ({
  id: 'M1', code: 'MEM000004', name: 'Thomas Fernando', first_name: 'Thomas', last_name: 'Fernando', name_local: null, gender: 'M', relationship: 'HEAD',
  is_head: true, age: 52, date_of_birth: '1974-05-02', phone: '9840050001', email: null, occupation: 'Teacher', education: null, marital_status: 'MARRIED',
  sacraments: null, ...over,
});
const fam = {
  code: 'FAM000002', name: 'Fernando', name_local: null, address_line1: '4, Luz Avenue', address_line2: null, city: 'Chennai', state: null, postal_code: '600004',
  phone: '+91 9840010001', email: null, registered_on: '2021-06-01',
  anbiyam: { name: 'St. Anne Anbiyam', meeting_place: 'Chapel', meeting_schedule: 'Second Friday, 7 pm', leaders: [{ position: 'President', name: 'Anitha Xavier' }] },
  members: [member(), member({ id: 'M2', code: 'MEM000005', name: 'Rita Fernando', first_name: 'Rita', gender: 'F', relationship: 'SPOUSE', is_head: false, occupation: null })],
  memberships: [{ organisation: 'Youth Society', type: 'Society', who: 'Kevin Fernando', joined_on: '2026-01-01' }],
};

function portalMocks() {
  server.use(
    http.get(`${API}/portal/home`, () => HttpResponse.json(home)),
    http.get(`${API}/portal/family`, () => HttpResponse.json(fam)),
  );
}

describe('member portal', () => {
  it('sends a family account to the portal and shows home', async () => {
    signIn(family);
    portalMocks();
    renderRoutes(routes, '/');
    expect(await screen.findByRole('heading', { name: 'Welcome, Fernando family' })).toBeInTheDocument();
    expect(screen.getByText('Member of St. Anne Anbiyam')).toBeInTheDocument();
    expect(screen.getByText('Peace be with you!')).toBeInTheDocument();
    expect(screen.getByRole('article', { name: 'Christmas Mass timings' })).toBeInTheDocument();
    expect(screen.getByRole('list', { name: 'Upcoming events' })).toHaveTextContent('Parish feast novena');
    expect(screen.getByText('Rev. Fr. Joseph Antony')).toBeInTheDocument();
    expect(screen.getByText(/1 correction request is waiting/)).toBeInTheDocument();
    // No administration menu for families.
    expect(screen.queryByRole('navigation', { name: 'Main' })).not.toBeInTheDocument();
  });

  it('requests a correction with only the changed fields', async () => {
    signIn(family);
    portalMocks();
    let body: Record<string, unknown> = {};
    server.use(http.post(`${API}/portal/requests`, async ({ request }) => {
      body = (await request.json()) as Record<string, unknown>;
      return HttpResponse.json({ id: 'R1' }, { status: 201 });
    }));
    renderRoutes(routes, '/portal/family');
    const thomas = await screen.findByRole('article', { name: 'Thomas Fernando' });
    expect(within(thomas).getByText('Teacher')).toBeInTheDocument();
    expect(screen.getByText('Youth Society · Kevin Fernando')).toBeInTheDocument();
    fireEvent.click(within(thomas).getByRole('button', { name: 'Correct details of Thomas Fernando' }));
    const d = await screen.findByRole('dialog');
    const send = within(d).getByRole('button', { name: 'Send request' });
    expect(send).toBeDisabled(); // nothing changed yet
    fireEvent.change(within(d).getByLabelText('Occupation'), { target: { value: 'Headmaster' } });
    fireEvent.click(send);
    await waitFor(() => expect(body.kind).toBe('UPDATE_MEMBER'));
    expect(body).toEqual({ kind: 'UPDATE_MEMBER', member_id: 'M1', changes: { occupation: 'Headmaster' }, note: null });
  });

  it('keeps staff out of the portal', async () => {
    signIn({ permissions: ['family.view'] });
    renderRoutes(routes, '/portal');
    expect(await screen.findByRole('navigation', { name: 'Main' })).toBeInTheDocument();
  });

  it('lets staff give a family portal access and shows the one-time password', async () => {
    signIn({ permissions: ['family.view', 'family.manage_portal'] });
    server.use(
      http.get(`${API}/families/F1`, () => HttpResponse.json({
        id: 'F1', code: 'FAM000001', family_name: 'Arokiasamy', family_name_local: null, head_name: null, anbiyam: null, member_count: 0,
        phone: null, city: null, status: 'ACTIVE', registered_on: '2026-01-01', address_line1: null, address_line2: null, state: null,
        postal_code: null, email: null, previous_parish: null, previous_diocese: null, remarks: null, merged_into: null, head_member_id: null,
        members: [], created_at: '2026-01-01T00:00:00',
      })),
      http.get(`${API}/families/F1/history`, () => HttpResponse.json({ events: [], anbiyam_history: [] })),
      http.post(`${API}/families/F1/portal-account`, () => HttpResponse.json({
        exists: true, username: 'FAM000001', is_active: true, must_change_password: true, last_login_at: null, created_at: '2026-11-29T10:00:00', temporary_password: 'KQTR-WXMP-42',
      })),
    );
    renderRoutes(routes, '/families/F1');
    expect(await screen.findByText('This family has no portal login yet.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Give portal access' }));
    const d = await screen.findByRole('dialog', { name: 'Portal login for the family' });
    expect(within(d).getByText('KQTR-WXMP-42')).toBeInTheDocument();
    expect(within(d).getByText('FAM000001')).toBeInTheDocument();
  });
});
