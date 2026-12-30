import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { runAudit } from '../dist/audit.js';
import { importSpecs } from '../dist/imports.js';
import { buildMap } from '../dist/map.js';

async function put(root, rel, content) {
  const full = path.join(root, rel);
  await mkdir(path.dirname(full), { recursive: true });
  await writeFile(full, content, 'utf8');
}

test('C# using graph reports a namespace cycle via AS-ARC-001 (global using and alias)', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'archsutra-cs-cycle-'));
  try {
    await put(
      root,
      'src/Alpha/Service.cs',
      'global using App.src.Beta;\nnamespace App.src.Alpha;\npublic class Service {}\n',
    );
    await put(
      root,
      'src/Beta/Helper.cs',
      'using AlphaSvc = App.src.Alpha;\nnamespace App.src.Beta;\npublic class Helper {}\n',
    );
    const m = await buildMap(root);
    assert.ok(m.cycles.length >= 1, `expected C# cycle, got ${JSON.stringify(m.cycles)}`);
    const audit = await runAudit(root);
    assert.ok(
      audit.findings.some((f) => f.rule === 'AS-ARC-001'),
      'expected AS-ARC-001 finding for C# namespace cycle',
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('C# using graph ignores using resource statements', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'archsutra-cs-dispose-'));
  try {
    await put(
      root,
      'src/Alpha/Service.cs',
      'using App.src.Beta;\nnamespace App.src.Alpha;\npublic class Service { void F() { using (var s = new Object()) {} } }\n',
    );
    await put(
      root,
      'src/Beta/Helper.cs',
      'namespace App.src.Beta;\npublic class Helper { void G() { using var x = new Object(); } }\n',
    );
    const m = await buildMap(root);
    assert.deepEqual(m.cycles, []);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('C# using accepts the global:: qualifier', () => {
  for (const line of ['using X = global::App.Beta;', 'global using global::App.Beta;']) {
    assert.deepEqual(importSpecs('.cs', line, 'a.cs'), ['App.Beta']);
  }
  assert.deepEqual(importSpecs('.cs', 'using var x = new Object();', 'a.cs'), []);
});
