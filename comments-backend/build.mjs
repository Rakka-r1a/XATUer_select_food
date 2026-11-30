import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
const admin = readFileSync('moderation-page.mjs','utf8').replace('export default function','function');
const worker = readFileSync('worker.mjs','utf8').replace(/^import moderationPage[^\n]*\n/, '');
mkdirSync('dist/server',{recursive:true});
writeFileSync('dist/server/index.js', admin + '\n' + worker);
