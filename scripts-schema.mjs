// Regenerates schema.ts from schema.sql. Run via `npm run schema`.
import { readFileSync, writeFileSync } from 'node:fs';
const sql = readFileSync('src/main/memory/schema.sql', 'utf8');
writeFileSync(
  'src/main/memory/schema.ts',
  `/**\n * The schema, bundled as a string rather than read from disk.\n *\n` +
  ` * Generated from schema.sql — edit that file and re-run \`npm run schema\`.\n */\n` +
  'export const SCHEMA = String.raw`' + sql.replaceAll('`', '\\`') + '`;\n',
);
console.log('schema.ts regenerated');
