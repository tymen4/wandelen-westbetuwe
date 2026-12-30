// Voorlezen met de stem van het toestel. Werkt het toestel niet mee, dan gebeurt er niets.

const synth = () => (typeof window !== 'undefined' && window.speechSynthesis && typeof window.SpeechSynthesisUtterance === 'function' ? window.speechSynthesis : null);

export function canSpeak() {
  return Boolean(synth());
}

// Tekst klaarmaken voor de stem: invulstreepjes worden "puntje puntje", een afgekapte zin stopt gewoon
export function spoken(text) {
  return String(text || '').replace(/_{2,}/g, ' puntje puntje ').replace(/\s*…/g, '.').replace(/\.{3}/g, '.').replace(/\bca\.\s/g, 'circa ').replace(/\s+/g, ' ').trim().slice(0, 900);
}

function dutchVoice(s) {
  const voices = s.getVoices ? s.getVoices() : [];
  return voices.find((v) => /^nl[-_]NL/i.test(v.lang)) || voices.find((v) => /^nl/i.test(v.lang)) || null;
}

// Leest voor en breekt af wat nog liep. `onEnd` komt altijd, ook bij een fout.
export function speak(text, onEnd = () => {}) {
  const s = synth();
  const say = spoken(text);
  if (!s || !say) { onEnd(); return false; }
  try {
    s.cancel();
    const u = new window.SpeechSynthesisUtterance(say);
    u.lang = 'nl-NL';
    const voice = dutchVoice(s);
    if (voice) u.voice = voice;
    u.rate = 0.95;
    let done = false;
    const end = () => { if (!done) { done = true; onEnd(); } };
    u.onend = end; u.onerror = end;
    s.speak(u);
    return true;
  } catch {
    onEnd();
    return false;
  }
}

export function stopSpeaking() {
  const s = synth();
  if (!s) return;
  try { s.cancel(); } catch { /* niets te stoppen */ }
}

export function isSpeaking() {
  const s = synth();
  return Boolean(s && (s.speaking || s.pending));
}

// iOS laat de stem pas toe na een tik. Dit wordt bij die tik aangeroepen, onhoorbaar, zodat een latere melding mag klinken.
export function prime() {
  const s = synth();
  if (!s) return;
  try {
    const u = new window.SpeechSynthesisUtterance(' ');
    u.volume = 0;
    s.speak(u);
  } catch { /* geen stem */ }
}
