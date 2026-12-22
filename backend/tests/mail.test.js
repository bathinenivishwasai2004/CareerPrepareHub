import { jest } from '@jest/globals';

jest.unstable_mockModule('../src/config/env.js', () => ({
  env: { brevoApiKey: 'fake-key', otpExpiryMinutes: 5, emailUser: 'sender@example.org' },
}));

const { sendOtpEmail } = await import('../src/services/mail.service.js');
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
