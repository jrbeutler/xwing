import { describe, expect, it } from 'vitest';
// @ts-expect-error The web app has no types for Node.
import { readFileSync } from 'node:fs';
import { FLEET_UPGRADES } from '@xw/fleet';
import { GROUND_GEAR } from '@xw/ground';
import { GEAR } from '../src/war/rules';

/** The names of the pieces in a file built by tools/attachments. */
function names(set: string): string[] {
  const b = readFileSync(new URL(`../src/assets/attachments/${set}.glb`, import.meta.url)) as Uint8Array, size = new DataView(b.buffer, b.byteOffset).getUint32(12, true);
  const json = JSON.parse(new TextDecoder().decode(b.subarray(20, 20 + size))) as { nodes: { name?: string }[] };
  return json.nodes.flatMap((n) => (n.name ? [n.name] : []));
}

describe('what bolts on has a model', () => {
  it('fighters\' gear', () => expect(names('gear')).toEqual(expect.arrayContaining(GEAR)));
  it('capital ships\' modules', () => expect(names('modules')).toEqual(expect.arrayContaining([...Object.keys(FLEET_UPGRADES), 'commander'])));
  it('soldiers\' kit', () => expect(names('kit')).toEqual(expect.arrayContaining(Object.keys(GROUND_GEAR))));
});
