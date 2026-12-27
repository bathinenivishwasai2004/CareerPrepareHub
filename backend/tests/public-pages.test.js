import { readFileSync } from 'node:fs';

const page = name => readFileSync(new URL('../../frontend/pages/' + name + '.html', import.meta.url), 'utf8');
const aptitude = ['aptitude', 'aptitude-topics', 'aptitude-practice'];

test('aptitude is reachable without a sign-in prompt', () => {
  const links = page('home').match(/<a [^>]*href="[^"]*aptitude\.html"[^>]*>/g);
  expect(links.length).toBeGreaterThan(0);
  for (const link of links) expect(link).not.toContain('data-practice');
  for (const name of aptitude) expect(page(name)).not.toMatch(/data-restricted-page|auth-gate\.js/);
});

test.each([...aptitude, 'core-subjects', 'domains', 'forgot-password', 'login', 'privacy',
  'programming-languages', 'project-explorer', 'roadmap-detail', 'roadmap', 'signup', 'tech-skills'])(
  '%s uses the shared home logo and header styles', name => {
    const html = page(name);
    expect(html).toContain('assets/css/site-header.css');
    expect(html.match(/<img [^>]*src="\.\.\/assets\/images\/home-mark\.svg/g)).toHaveLength(1);
    expect(html).toMatch(/<a class="site-brand" href="home\.html"/);
  });
