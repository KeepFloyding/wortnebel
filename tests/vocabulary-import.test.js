import test from 'node:test';
import assert from 'node:assert/strict';
import {validateVocabularyList,mergeVocabulary} from '../vocabulary-import.js';
import {addEntry,newData} from '../model.js';

test('vocabulary imports accept legacy example and new three-sentence arrays',()=>{
 const legacy=validateVocabularyList({
  format:'wortnebel-vocabulary',version:1,collection:'Test',
  entries:[{word:'gehen',partOfSpeech:'verb',example:'Ich gehe.'}]
 });
 assert.deepEqual(legacy.entries[0].examples,['Ich gehe.','','']);
 assert.equal(legacy.entries[0].example,'Ich gehe.');

 const modern=validateVocabularyList({
  format:'wortnebel-vocabulary',version:1,collection:'Test',
  entries:[{word:'gehen',partOfSpeech:'verb',examples:['Ich gehe.','Wir gehen.','Sie gehen.']}]
 });
 assert.deepEqual(modern.entries[0].examples,['Ich gehe.','Wir gehen.','Sie gehen.']);
});

test('fill imports preserve existing examples and add only missing slots',()=>{
 const data=newData();
 const entry=addEntry(data,{lemma:'gehen',lang:'de',pos:'verb',meaning:'move',example:'Bestehender Satz.',examples:['Bestehender Satz.','','']});
 const raw={
  format:'wortnebel-vocabulary',version:1,collection:'Test',
  entries:[{word:'gehen',partOfSpeech:'verb',meaning:'move',examples:['Importierter Satz 1','Importierter Satz 2','Importierter Satz 3']}]
 };
 mergeVocabulary(data,raw,'fill');
 assert.deepEqual(entry.examples,['Bestehender Satz.','Importierter Satz 2','Importierter Satz 3']);
 assert.equal(entry.example,'Bestehender Satz.');
});

test('vocabulary imports reject more than three example sentences',()=>{
 assert.throws(()=>validateVocabularyList({
  format:'wortnebel-vocabulary',version:1,collection:'Test',
  entries:[{word:'gehen',partOfSpeech:'verb',examples:['eins','zwei','drei','vier']}]
 }),/höchstens drei/);
});
