import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('desktop content reserves the same width and breakpoint as the fixed menu', () => {
  const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
  const nav = read('components/Navbar.tsx');
  const root = read('app/layout.tsx');
  const desktop = nav.match(/<aside className="hidden (\w+):flex [^"]*?\1:w-(\d+) \1:fixed/);
  assert.ok(desktop);
  const [, breakpoint, width] = desktop;
  const body = root.match(/<body className="([^"]*)"/)?.[1].split(' ');
  assert.ok(body.includes(breakpoint + ':pl-' + width));
  assert.equal(body.some(token => /^pl-/.test(token)), false);
  assert.ok(nav.includes(breakpoint + ':hidden sticky top-0'));
});
