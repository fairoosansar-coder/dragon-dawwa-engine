// Offline diagnostic ONLY. Exercise exact function bodies from the shipped production snapshot.
// Run with Node >=22.13: node --experimental-strip-types scripts/repro_malik.mts
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {stripTypeScriptTypes} from 'node:module';
import assert from 'node:assert/strict';
const read=(p:string)=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const src=read('evidence/production-src/hadith.ts');
function slice(start:string,end:string) {
  const a=src.indexOf(start), b=src.indexOf(end,a+start.length);
  assert.ok(a>=0&&b>a);return src.slice(a,b).replace(/^export /gm,'');
}
const functions=slice('function merge(', 'export async function getSection(')
  +slice('export async function getHadith(', 'export interface StudyHadith');
const en=JSON.parse(read('inputs/editions/eng-malik.json')).hadiths.find((r:any)=>r.hadithnumber===1);
const ar=JSON.parse(read('inputs/editions/ara-malik.json')).hadiths.find((r:any)=>r.hadithnumber===1);
for(const mode of ['normal','arabic-request-throws','arabic-id-is-string']){
 const ctx=vm.createContext({
    requireCollection:(id:string)=>({id,name:"Muwatta' Malik"}),
    hadithEdition:()=>({edition:'eng-malik',lang:'en'}),
    DAY:86400000,BASE:'https://fixture.invalid',UpstreamError:class extends Error{},
    localizeHadith:async(x:unknown)=>x,segmentHadithRecord:()=>null,
    fetchJson:async(url:string)=>{
      const arabic=url.endsWith('/ara-malik/1.min.json');
      assert.ok(arabic||url.endsWith('/eng-malik/1.min.json'));
      if(arabic&&mode==='arabic-request-throws')throw new Error('injected fixture error');
      const row=!arabic?en:mode==='arabic-id-is-string'?{...ar,hadithnumber:'1'}:ar;
      return {metadata:{section:{'1':'The Times of Prayer'}},hadiths:[row]};
    }
 });
 const r=await vm.runInContext(stripTypeScriptTypes(functions)+`\ngetHadith('malik',1,'en')`,ctx);
 assert.equal(r.text,en.text);
 assert.equal(r.arabic,mode==='normal'?ar.text:null);
 console.log(`${mode}: english preserved; arabic ${r.arabic===null?'null':'present'}`);
}
