import test from 'node:test';
import assert from 'node:assert/strict';
import { createShipComputer } from './shipComputer.js';

test('Alexia reconhece cumprimentos e conversa social no mesmo núcleo de IA', () => {
  const computer = createShipComputer();
  computer.boot();
  const greeting = computer.onboardAI.processMessage('Oi, Alexia!');
  assert.equal(greeting.ok, true);
  assert.equal(greeting.intent, 'greeting');
  assert.match(greeting.response, /Como você está|conversar um pouco|Como está seu dia/i);
  const checkIn = computer.onboardAI.processMessage('Tudo bem com você?');
  assert.equal(checkIn.intent, 'social-check-in');
  const thanks = computer.onboardAI.processMessage('Obrigado');
  assert.equal(thanks.intent, 'gratitude');
  const farewell = computer.onboardAI.processMessage('Até mais');
  assert.equal(farewell.intent, 'farewell');
  assert.equal(computer.onboardAI.getConversationHistory().length, 8);
});
