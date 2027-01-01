// Instellingen en feedback. Zonder DOM.

export const APP_VERSION = 'v14';    // gelijk aan VERSION in sw.js; een test bewaakt dat

// Tekstgrootte: de sleutel wordt bewaard, het getal is de lettergrootte van de pagina in procenten
export const TEXT_SIZES = { normaal: ['Normaal', 112.5], groot: ['Groot', 124], extra: ['Extra groot', 136] };
export const textSize = (pref) => (Object.hasOwn(TEXT_SIZES, pref) ? pref : 'normaal');

export const MAX_FEEDBACK = 1500;

// Het bericht dat ze verstuurt: haar eigen tekst, met eronder welke versie en welk scherm.
// Er staat niets in over haar, haar plek of haar wandelingen.
export function feedbackText(message, { view = '' } = {}) {
  const text = String(message || '').replace(/\s+\n/g, '\n').trim().slice(0, MAX_FEEDBACK);
  if (!text) return '';
  const where = /^[a-z]{1,20}$/.test(view) ? `, scherm ${view}` : '';
  return `${text}\n\n(Wandel-app West Betuwe ${APP_VERSION}${where})`;
}

// Voor toestellen zonder deelvenster: een mail zonder ontvanger, die ze zelf invult
export function mailtoUrl(text) {
  return `mailto:?subject=${encodeURIComponent('Over de wandel-app')}&body=${encodeURIComponent(text)}`;
}
