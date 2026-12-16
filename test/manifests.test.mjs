import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = new URL('..', import.meta.url).pathname;
const VALID_ZONES = new Set(['Z0', 'Z1', 'Z2', 'Z3', 'Z4', 'Z5']);
const VALID_SLUGS = new Set(['public.read', 'repo.workspace', 'data.pii', 'secrets.vault', 'billing.payments', 'prod.deploy']);
const VALID_BADGES = new Set([
  'owner_core', 'verified_open', 'verified_vault', 'verified_sealed_zero_egress',
  'verified_sealed_external', 'quarantined_blocked', 'rugpull_locked', 'unverified_local',
]);

test('manifests/index.json covers every SKILL.md on disk with exact SHA-256 and public schema compliance', () => {
  const skillDirs = readdirSync(join(ROOT, 'skills'), { withFileTypes: true })
    .filter((d) => d.isDirectory()).map((d) => d.name).sort();
  const idx = JSON.parse(readFileSync(join(ROOT, 'manifests', 'index.json'), 'utf8'));
  assert.equal(idx.schema, 'skill-manifest-index.v1');
  assert.equal(idx.entity_id, 'gcc_llc');
  assert.equal(idx.count, skillDirs.length);
  assert.deepEqual(idx.skills.map((s) => s.slug).sort(), skillDirs);

  for (const entry of idx.skills) {
    const manRaw = readFileSync(join(ROOT, entry.manifest_path), 'utf8');
    const man = JSON.parse(manRaw);
    const mdBytes = readFileSync(join(ROOT, man.entry));
    const expectedSha = 'sha256:' + createHash('sha256').update(mdBytes).digest('hex');

    assert.equal(man.schema, 'skill-manifest.v1');
    assert.equal(man.entity_id, 'gcc_llc');
    assert.equal(man.publication_mode, 'open');
    assert.equal(entry.publication_mode, 'open');
    assert.equal(man.artifact.bundle_sha256, expectedSha);
    assert.equal(man.attestation.bundle_sha256, expectedSha);
    assert.equal(entry.bundle_sha256, expectedSha);
    assert.ok(VALID_BADGES.has(man.trust_badge));
    assert.equal(man.attestation.stages.stage2_semantic.judge_profile, 'gcc-semantic-v1');
    assert.deepEqual(man.egress_policy, { mode: 'none', allowed_hosts: [] });

    for (const z of man.zone_keys_manifest.approved_zones) {
      assert.ok(VALID_ZONES.has(z.zone), `invalid zone ${z.zone}`);
      assert.ok(VALID_SLUGS.has(z.zone_slug), `invalid zone_slug ${z.zone_slug}`);
      assert.ok(typeof z.max_calls === 'number');
      assert.equal(z.max_calls_per_key, undefined);
      assert.notEqual(z.zone, 'Z6');
    }

    // Ensure manifests never expose private signing keys, internal endpoints, or raw credentials
    for (const forbidden of ['kms_key_id', 'revoke_endpoint', 'BEGIN PRIVATE', 'sk_live_']) {
      assert.ok(!manRaw.includes(forbidden), `unexpected private field in ${entry.slug}: ${forbidden}`);
    }
  }
});

test('public hygiene: manifests and index contain no local paths or private hosts', () => {
  const files = readdirSync(join(ROOT, 'manifests')).filter((f) => f.endsWith('.json'));
  const all = files.map((f) => readFileSync(join(ROOT, 'manifests', f), 'utf8')).join('\n');
  assert.equal(/\/Users\/|\/home\/|\.ts\.net|127\.0\.0\.1|localhost/.test(all), false);
});
