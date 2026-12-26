import { jest } from '@jest/globals';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const loginScript = readFileSync(new URL('../../frontend/assets/js/login.js', import.meta.url), 'utf8');

test.each([
  ['?next=coding-questions.html', '/pages/coding-questions.html'],
  ['?next=%2Fpages%2Froadmap-detail.html%3Fslug%3Dfde', '/pages/roadmap-detail.html?slug=fde'],
  ['?next=https%3A%2F%2Fevil.example%2Fpages%2Flogin.html', 'home.html'],
  ['?next=..%2Fadmin.html', 'home.html'],
])('login redirects safely for %s', (search, expected) => {
  const replace = jest.fn();
  const window = { location: new URL('https://career-prepare-hub.vercel.app/pages/login.html' + search) };
  const element = { addEventListener: jest.fn(), classList: { toggle: jest.fn() } };
  const document = { getElementById: () => element };
  vm.runInNewContext(loginScript, {
    window, location: { replace }, document, URL, URLSearchParams,
    ensureSessionValidity: () => {}, getCurrentSessionUser: () => ({ id: 'signed-in' }),
    renderGoogleSignIn: () => {},
  });
  expect(replace).toHaveBeenCalledWith(expected);
});
