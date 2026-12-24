// Compresses the Blender models: quantised, reordered and meshopt-packed into public/assets.
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { PropertyType } from '@gltf-transform/core';
import { dedup, prune, weld, meshopt } from '@gltf-transform/functions';
import { MeshoptEncoder } from 'meshoptimizer';
import { mkdirSync, readdirSync, statSync } from 'node:fs';

await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder });
const root = new URL('..', import.meta.url).pathname;
mkdirSync(root + 'public/assets', { recursive: true });
for (const f of readdirSync(root + 'build/raw').filter((n) => n.endsWith('.glb'))) {
  const doc = await io.read(root + 'build/raw/' + f);
  await doc.transform(dedup({ propertyTypes: [PropertyType.ACCESSOR, PropertyType.MESH] }), // materials are told apart by name, keep them
     weld(), prune({ keepAttributes: true }), meshopt({ encoder: MeshoptEncoder, level: 'high', quantizePosition: 14, quantizeNormal: 10, quantizeColor: 8, quantizeTexcoord: 12 }));
  await io.write(root + 'public/assets/' + f, doc);
  console.log(f, (statSync(root + 'build/raw/' + f).size / 1024) | 0, 'KB ->', (statSync(root + 'public/assets/' + f).size / 1024) | 0, 'KB');
}
