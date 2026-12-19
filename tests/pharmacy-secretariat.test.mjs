import test from 'node:test';
import assert from 'node:assert/strict';
import {enabled,danger,validate,notification,escalation,notifyAt} from '../lib/pharmacy-secretariat.mjs';
const valid={consent:true,reason:'controllo',symptoms:'nessuno',birthDate:'1980-01-01',firstName:'Test',lastName:'Fittizio'};
test('disabled by default',()=>{assert.equal(enabled({}),false);assert.equal(enabled({PHARMACY_SERVICE_ENABLED:'false'}),false);assert.equal(enabled({PHARMACY_SERVICE_ENABLED:'true'}),true)});
test('ordinary and premium',()=>{assert.equal(validate(valid,'Base'),null);assert.equal(validate({...valid,priority:true},'Base'),'plan');assert.equal(validate({...valid,priority:true},'Premium'),null)});
test('danger and consent',()=>{assert.equal(danger('DOLORE TORACICO'),true);assert.equal(validate({...valid,symptoms:'non respira'},'Premium'),'emergency');assert.equal(validate({...valid,consent:false},'Base'),'consent')});
test('attachments',()=>{assert.equal(validate({...valid,files:[{bytes:10485761}]},'Base'),'attachments')});
test('notification without clinical fields',()=>assert.equal(notification('ABC','Roma',true),'Nuova richiesta ABC – farmacia di Roma – prioritaria'));
test('escalations',()=>{assert.deepEqual(escalation({status:'submitted',priority:true,notifyAt:0},1200000),['repeat','admin']);assert.deepEqual(escalation({status:'completed',priority:true,notifyAt:0},1200000),[]);assert.deepEqual(escalation({status:'submitted',priority:false,notifyAt:0},72000000),['reminder','admin-late'])});

test('expanded emergency vocabulary',()=>{for(const phrase of ['difficoltà a respirare','respira male','labbra blu','dolore al braccio sinistro','mal di testa improvviso e fortissimo','confusione improvvisa','febbre alta nel neonato','sangue nelle feci abbondante','trauma cranico','overdose','avvelenamento','ingestione accidentale'])assert.equal(danger(phrase),true,phrase)});
test('Rome priority scheduling including DST',()=>{for(const [input,expected] of [['2026-03-28T20:00:00Z','2026-03-29T07:00:00Z'],['2026-10-24T20:00:00Z','2026-10-25T08:00:00Z'],['2026-12-18T06:00:00Z','2026-12-18T08:00:00Z'],['2026-12-18T08:00:00Z','2026-12-18T08:00:00Z']])assert.equal(notifyAt(Date.parse(input),true),Date.parse(expected));assert.equal(notifyAt(0,false),0)});
