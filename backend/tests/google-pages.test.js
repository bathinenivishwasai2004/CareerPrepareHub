import request from 'supertest';
import app from '../src/app.js';

test.each(['login', 'signup'])('Google can identify the origin of %s', async page => {
  const response = await request(app).get('/pages/' + page + '.html').expect(200);
  expect(response.headers['referrer-policy']).toBe('strict-origin-when-cross-origin');
  expect(response.headers['cross-origin-opener-policy']).toBe('same-origin-allow-popups');
  expect(response.headers['content-security-policy']).toContain('https://accounts.google.com/gsi/style');
});

test('other pages keep the default referrer policy', async () => {
  await request(app).get('/pages/home.html').expect('Referrer-Policy', 'no-referrer');
});
