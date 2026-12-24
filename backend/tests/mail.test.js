import { jest } from '@jest/globals';

jest.unstable_mockModule('../src/config/env.js', () => ({
  env: { brevoApiKey: 'fake-key', otpExpiryMinutes: 5, emailUser: 'sender@example.org' },
}));

const { sendOtpEmail } = await import('../src/services/mail.service.js');
const { env } = await import('../src/config/env.js');
const { OAuth2Client } = await import('google-auth-library');
afterEach(() => jest.restoreAllMocks());

test('HTTPS delivery sends a single transactional message and handles rejection', async () => {
  const request = jest.spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce({ ok: true })
    .mockResolvedValueOnce({ ok: false });
  const mail = { to: 'test@example.org', otp: '123456' };
  await sendOtpEmail(mail);
  const [url, options] = request.mock.calls[0];
  expect(url).toBe('https://api.brevo.com/v3/smtp/email');
  expect(options.headers['api-key']).toBe('fake-key');
  expect(JSON.parse(options.body)).toMatchObject({
    to: [{ email: mail.to }], textContent: expect.stringContaining(mail.otp),
  });
  await expect(sendOtpEmail(mail)).rejects.toMatchObject({ code: 'MAIL_UNAVAILABLE' });
  expect(request).toHaveBeenCalledTimes(2);
});

test('Gmail sends a MIME message over HTTPS and never retries via another provider', async () => {
  Object.assign(env, { googleClientId: 'client', gmailClientSecret: 'secret', gmailRefreshToken: 'refresh' });
  jest.spyOn(OAuth2Client.prototype, 'getAccessToken').mockResolvedValue({ token: 'test' });
  const request = jest.spyOn(globalThis, 'fetch').mockResolvedValueOnce({ok:true}).mockResolvedValueOnce({ok:false,status:403});
  const mail = { to: 'recipient@example.org', otp: '123456' };
  await sendOtpEmail(mail);
  const [url, options] = request.mock.calls[0];
  expect(url).toBe('https://gmail.googleapis.com/gmail/v1/users/me/messages/send');
  expect(options.headers.Authorization).toBe('Bearer test');
  const raw = Buffer.from(JSON.parse(options.body).raw, 'base64url').toString();
  expect(raw).toContain('To: recipient@example.org');
  expect(raw).toContain(mail.otp);
  await expect(sendOtpEmail(mail)).rejects.toMatchObject({code:'MAIL_UNAVAILABLE'});
  expect(request).toHaveBeenCalledTimes(2);
});
