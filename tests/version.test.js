import test from 'node:test'; import assert from 'node:assert/strict';
import { attendu, actuel } from '../tools/version.mjs';
test('sw.js est à jour (sinon : npm run version)', () => assert.equal(actuel(), attendu()));
