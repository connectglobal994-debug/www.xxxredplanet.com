import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseContact, contactHref, isOffice } from '../lib/officeContacts.ts';
import { SOCIAL_LINKS } from '../lib/socialLinks.ts';
const entry = (platform, address) => ({ platform, address, label: 'Studio team' });

test('typed contact shortcuts round-trip URLs, handles and international numbers', () => {
  for (const [platform, input, href] of [
    ['facebook','https://www.facebook.com/test.team/','https://www.facebook.com/test.team'],
    ['facebook','https://m.facebook.com/profile.php?id=123456789','https://www.facebook.com/profile.php?id=123456789'],
    ['instagram','@test.ig','https://www.instagram.com/test.ig'],
    ['youtube','youtube.com/@test-youtube','https://www.youtube.com/@test-youtube'],
    ['youtube','https://youtube.com/channel/UC0123456789012345678901','https://www.youtube.com/channel/UC0123456789012345678901'],
    ['tiktok','@test.video','https://www.tiktok.com/@test.video'],
    ['whatsapp','+254 700 000 000','https://wa.me/254700000000'],
    ['phone','+254 (700) 000-000','tel:+254700000000'],
    ['email','studio+office@example.com','mailto:studio+office@example.com'],
  ]) {
    const row = parseContact({...entry(platform,input),office:'other',user_id:'other',password:'discard'});
    assert.ok(row, input);
    assert.deepEqual(Object.keys(row).sort(), ['address','label','platform']);
    assert.equal(contactHref(row), href);
  }
});

test('invalid destinations, site actions and obvious credentials are refused', () => {
  for (const raw of [
    'javascript:alert(1)', 'https://facebook.com.evil.invalid/me', 'https://admin:secret@facebook.com/team',
    'http://www.facebook.com/test', 'facebook.com/login', 'facebook.com/profile.php?id=12345&access_token=aaa',
    'facebook.com/../me', 'https://facebook.com/group/path', 'facebook.com/page#x', 'sb_secret_dummy', 'ghp_example',
  ]) assert.equal(contactHref(entry('facebook', raw)), null, raw);
  for (const row of [entry('phone','+1234'),entry('email','mail@example.com?bcc=bad@example.com'),
    entry('email','mail@example.com\ncc:x'),entry('constructor','foo'),entry('__proto__','x'),
    {...entry('facebook','page'), label:'Password: abc'},null,[]]) assert.equal(parseContact(row),null);
  assert.equal(isOffice('win'),true);
  assert.equal(isOffice('deblaq'),true);
  assert.equal(isOffice('win&user_id=eq.other'),false);
});

test('office public links come from the repository directory and private saves stay separate from AI', () => {
  const read = path => readFileSync(new URL('../'+path,import.meta.url),'utf8');
  const view = read('components/OfficeWorkspace.tsx'), directory = read('components/OfficeDirectory.tsx');
  for (const handle of ['@wwwinana','@pillar.alliance']) {
    assert.ok(SOCIAL_LINKS.some(link => link.handle === handle && link.url));
  }
  assert.match(directory, /SOCIAL_LINKS.filter/);
  assert.doesNotMatch(directory, /youtube\.com|@kidsoulwin|@deblaq443/);
  assert.match(view, /<OfficeDirectory key=\{office\} office=\{office\}/);
  assert.match(view, /<MusicAssistant key=\{office\} location=\{office\}/);
  assert.doesNotMatch(directory, /api\/chat|localStorage|sessionStorage|dangerouslySetInnerHTML|type="password"/);
  assert.doesNotMatch(read('components/MusicAssistant.tsx'), /OfficeDirectory|officeContacts/);
});
