// `node --test server/test/` (Node 22) runs this directory as a module, i.e. this
// file: load every *.test.mjs next to it. (`node --test "server/test/*.test.mjs"`
// runs the same files, one process each.)
import { readdirSync } from 'node:fs';

for (const name of readdirSync(import.meta.dirname).sort()) {
  if (name.endsWith('.test.mjs')) await import(`./${name}`);
}
