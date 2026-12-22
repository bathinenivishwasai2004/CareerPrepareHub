import { jest } from '@jest/globals';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const script = name => readFileSync(new URL('../../frontend/assets/js/' + name + '.js', import.meta.url), 'utf8');

test.each([
  ['https://example.org', '/api'],
  ['https://career-prepare-hub.vercel.app', 'https://careerpreparehub.onrender.com/api'],
  ['http://localhost:5000', '/api'],
  ['http://localhost:5500', 'http://localhost:5000/api'],
])('API routing and Google credentials on %s', (origin, expected) => {
  const initialize = jest.fn();
  const id = { initialize, renderButton: jest.fn() };
  const window = { location: new URL(origin), google: { accounts: { id } } };
  const onCredential = jest.fn();
  const document = { querySelector: () => ({ content: 'test-id' }), getElementById: () => ({}) };
  vm.runInNewContext(script('auth-common') + '\nrenderGoogleSignIn({ onCredential });', { window, document, onCredential });
  expect(window.API_BASE_URL).toBe(expected);
  expect(initialize).toHaveBeenCalledWith(expect.objectContaining({ callback: onCredential, ux_mode: 'popup' }));
});
