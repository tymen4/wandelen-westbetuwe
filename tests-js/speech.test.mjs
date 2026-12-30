import test from 'node:test';
import assert from 'node:assert/strict';
import { canSpeak, isSpeaking, speak, spoken, stopSpeaking } from '../js/speech.js';

test('tekst voor de stem: invulstreepjes, afgekapte zin, lengte', () => {
  assert.equal(spoken('De molen is in ____ gebouwd.'), 'De molen is in puntje puntje gebouwd.');
  assert.equal(spoken('Boerderij uit ca. 1850 met rieten dak …'), 'Boerderij uit circa 1850 met rieten dak.');
  assert.equal(spoken('  veel\n  witruimte  '), 'veel witruimte');
  assert.equal(spoken('x'.repeat(5000)).length, 900);
  assert.equal(spoken(null), '');
});

test('zonder stem op het toestel: geen fout, het einde wordt wel gemeld', () => {
  let ended = 0;
  assert.equal(canSpeak(), false);
  assert.equal(speak('Hallo', () => { ended++; }), false);
  assert.equal(ended, 1);
  assert.equal(isSpeaking(), false);
  stopSpeaking();
});

test('met stem: Nederlands, eerst afbreken wat liep, einde één keer gemeld, ook bij een fout', () => {
  const said = []; let cancels = 0;
  globalThis.window = {
    SpeechSynthesisUtterance: function (text) { this.text = text; },
    speechSynthesis: { speaking: false, pending: false, cancel() { cancels++; }, getVoices: () => [{ lang: 'en-US', name: 'a' }, { lang: 'nl-NL', name: 'Xander' }], speak(u) { said.push(u); } },
  };
  let ended = 0;
  assert.equal(speak('Je bent van de route af', () => { ended++; }), true);
  assert.equal(cancels, 1);
  assert.equal(said[0].text, 'Je bent van de route af');
  assert.equal(said[0].lang, 'nl-NL');
  assert.equal(said[0].voice.name, 'Xander');
  said[0].onend(); said[0].onerror(); 
  assert.equal(ended, 1);
  assert.equal(speak('', () => { ended++; }), false);
  assert.equal(ended, 2);
  window.speechSynthesis.speak = () => { throw new Error('kapot'); };
  assert.equal(speak('x', () => { ended++; }), false);
  assert.equal(ended, 3);
  delete globalThis.window;
});
