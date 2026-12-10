// Assembles the unpacked Chrome extension in dist/extension. Sources are native ES
// modules, so the build only copies files and stamps the version into the manifest.
import { readFile, writeFile, mkdir, rm, cp, readdir } from 'node:fs/promises';
const root=new URL('../',import.meta.url), out=new URL('dist/extension/',root);
const {version}=JSON.parse(await readFile(new URL('package.json',root),'utf8'));
await rm(out,{recursive:true,force:true});
await mkdir(new URL('src/',out),{recursive:true});
const manifest=JSON.parse(await readFile(new URL('extension/manifest.json',root),'utf8'));
await writeFile(new URL('manifest.json',out),JSON.stringify({...manifest,version},null,2)+'\n');
await cp(new URL('extension/panel.html',root),new URL('panel.html',out));
await cp(new URL('extension/icons/',root),new URL('icons/',out),{recursive:true});
for(const file of (await readdir(new URL('src/',root))).filter(f=>f.endsWith('.js')))await cp(new URL('src/'+file,root),new URL('src/'+file,out));
for(const file of ['LICENSE','NOTICE'])await cp(new URL(file,root),new URL(file,out));
console.log(`Built dist/extension (v${version})`);
