import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
const files=['network','track-data','elevation-data','elevation','core','tracks','providers','journey','follow','sensor','view','native','permission','geolocation','main'];
const {version}=JSON.parse(await readFile(new URL('../package.json',import.meta.url),'utf8'));
const license=await readFile(new URL('../LICENSE',import.meta.url),'utf8');
const notice=await readFile(new URL('../NOTICE',import.meta.url),'utf8');
const header=`// ==UserScript==
// @name         新干线随行 · Shinkansen Follow
// @namespace    local.shinkansen-follow
// @version      ${version}
// @license      MIT
// @homepageURL  https://github.com/Gu-Haojia/shinkansen-follow
// @supportURL   https://github.com/Gu-Haojia/shinkansen-follow/issues
// @description  选择日本新干线车次，沿内置铁路曲线按运行区间和时刻表推算位置并覆盖网页 Geolocation。
// @match        https://*/*
// @match        http://*/*
// @run-at       document-start
// @sandbox      JavaScript
// @grant        unsafeWindow
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_addValueChangeListener
// @grant        GM_xmlhttpRequest
// @grant        GM_registerMenuCommand
// @grant        GM.getValue
// @grant        GM.setValue
// @grant        GM.addValueChangeListener
// @grant        GM.xmlHttpRequest
// @grant        GM.registerMenuCommand
// @connect      transit.yahoo.co.jp
// @connect      traininfo.jr-central.co.jp
// ==/UserScript==
`;
const source=(await Promise.all(files.map(f=>readFile(new URL('../src/'+f+'.js',import.meta.url),'utf8')))).map(s=>s.replace(/^import .*?;\n/gm,'').replace(/^export /gm,'')).join('\n');
await mkdir(new URL('../dist/',import.meta.url),{recursive:true});
const bundle=header+'\n/*\n'+license+'\n'+notice+'*/\n\n(function(){\n\'use strict\';\n'+source+'\n})();\n';
await writeFile(new URL('../dist/shinkansen-follow.user.js',import.meta.url),bundle);
await writeFile(new URL('../dist/SHA256SUMS.txt',import.meta.url),createHash('sha256').update(bundle).digest('hex')+'  shinkansen-follow.user.js\n');
console.log('Built dist/shinkansen-follow.user.js');
