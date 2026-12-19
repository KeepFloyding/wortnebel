import test from 'node:test';
import assert from 'node:assert/strict';
import {lookupVocabulary,lookupResponseIsCurrent} from '../dictionary.js';

test('Wiktionary lookup returns up to three genuine examples and grammatical fields',async()=>{
 const originalFetch=globalThis.fetch;
 globalThis.fetch=async url=>{
  if(String(url).includes('de.wiktionary.org')){
   return {ok:true,json:async()=>({parse:{wikitext:`==Deutsch {{Sprache|Deutsch}}==
{{Wortart|Verb|Deutsch}}
{{Ü|en|go}}
{{Bedeutungen}}
: Eine Bedeutung.
{{Beispiele}}
: Ich gehe.
: Wir gehen.
: Sie gehen.
: Dieser vierte Satz wird nicht übernommen.`}})};
  }
  throw new Error('Unexpected request');
 };
 try{
  const {result,notice}=await lookupVocabulary('gehen',{consent:true});
  assert.equal(result.meaning,'Eine Bedeutung.');
  assert.equal(result.translation,'go');
  assert.equal(result.pos,'verb');
  assert.deepEqual(result.examples,['Ich gehe.','Wir gehen.','Sie gehen.']);
  assert.equal(result.example,'Ich gehe.');
  assert.match(notice,/Wiktionary/);
 }finally{
  globalThis.fetch=originalFetch;
 }
});

test('unknown offline lookup returns no result without changing fields',async()=>{
 const {result,notice}=await lookupVocabulary('unbekanntes-wort',{consent:false});
 assert.equal(result,null);
 assert.match(notice,/Offline/);
});

test('offline lookup exposes one genuine example in the three-slot shape',async()=>{
 const {result}=await lookupVocabulary('angeboren sein',{consent:false});
 assert.deepEqual(result.examples,['Manche Fähigkeiten sind angeboren, andere entwickeln wir erst im Laufe unseres Lebens.','','']);
 assert.equal(result.example,result.examples[0]);
});

test('failed lookup preserves the form because no result is returned',async()=>{
 const originalFetch=globalThis.fetch;
 globalThis.fetch=async()=>{throw new Error('Netzwerkfehler');};
 try{
  const {result,notice}=await lookupVocabulary('gehen',{consent:true});
  assert.equal(result,null);
  assert.match(notice,/nicht verfügbar/);
 }finally{
  globalThis.fetch=originalFetch;
 }
});

test('stale lookup responses are rejected after a word change',()=>{
 assert.equal(lookupResponseIsCurrent(1,1,true,'gehen','gehen'),true);
 assert.equal(lookupResponseIsCurrent(1,2,true,'gehen','gehen'),false);
 assert.equal(lookupResponseIsCurrent(1,1,true,'laufen','gehen'),false);
 assert.equal(lookupResponseIsCurrent(1,1,false,'gehen','gehen'),false);
});
