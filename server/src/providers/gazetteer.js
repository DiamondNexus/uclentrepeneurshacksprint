// Small offline gazetteer of well-known London places. Used in demo mode and as a
// fallback when Nominatim is unreachable. Coordinates are [lng, lat].
export const GAZETTEER = [
  ['UCL', [-0.1340, 51.5246], ['university college london', 'ucl main quad', 'gower street']],
  ['UCL East', [-0.0152, 51.5383], ['marshgate', 'ucl marshgate']],
  ["King's Cross", [-0.1240, 51.5308], ['kings cross', 'king’s cross', 'kings cross station', 'st pancras']],
  ['Euston', [-0.1337, 51.5282], ['euston station']],
  ['Camden Town', [-0.1426, 51.5392], ['camden', 'camden market']],
  ['Angel', [-0.1057, 51.5322], ['islington', 'upper street']],
  ['Oxford Circus', [-0.1419, 51.5152], ['oxford street']],
  ['Tottenham Court Road', [-0.1308, 51.5165], ['tcr']],
  ['Soho', [-0.1337, 51.5136], ['soho square']],
  ['Covent Garden', [-0.1240, 51.5117], []],
  ['Leicester Square', [-0.1281, 51.5103], []],
  ['Trafalgar Square', [-0.1281, 51.5080], ['charing cross', 'national gallery']],
  ['Westminster', [-0.1246, 51.5007], ['big ben', 'houses of parliament', 'parliament']],
  ['Waterloo', [-0.1131, 51.5032], ['waterloo station', 'southbank', 'south bank']],
  ['London Bridge', [-0.0865, 51.5045], ['borough market', 'borough', 'the shard']],
  ['Bank', [-0.0886, 51.5133], ['city of london', 'the city', 'bank of england']],
  ['Liverpool Street', [-0.0817, 51.5178], ['liverpool st']],
  ['Shoreditch', [-0.0780, 51.5265], ['shoreditch high street', 'old street', 'silicon roundabout']],
  ['Whitechapel', [-0.0601, 51.5195], ['aldgate east', 'brick lane']],
  ['Tower Bridge', [-0.0754, 51.5055], ['tower of london', 'tower hill']],
  ['Canary Wharf', [-0.0195, 51.5054], ['canary wharf station']],
  ['Hyde Park Corner', [-0.1527, 51.5027], ['hyde park']],
  ['Marble Arch', [-0.1589, 51.5131], []],
  ['Paddington', [-0.1755, 51.5154], ['paddington station']],
  ['Notting Hill Gate', [-0.1967, 51.5094], ['notting hill', 'portobello road']],
  ['South Kensington', [-0.1742, 51.4941], ['natural history museum', 'science museum', 'imperial college', 'v&a']],
  ['Victoria', [-0.1439, 51.4952], ['victoria station']],
  ['Vauxhall', [-0.1230, 51.4861], []],
  ['Brixton', [-0.1145, 51.4627], []],
  ['Clapham Common', [-0.1383, 51.4618], ['clapham']],
  ['Elephant & Castle', [-0.1001, 51.4943], ['elephant and castle']],
  ['Bloomsbury', [-0.1260, 51.5220], ['british museum', 'russell square']],
  ['Regent’s Park', [-0.1527, 51.5313], ["regent's park", 'regents park', 'london zoo']],
  ['Hackney Central', [-0.0560, 51.5470], ['hackney', 'mare street']],
  ['Stratford', [-0.0035, 51.5416], ['westfield stratford', 'olympic park', 'queen elizabeth olympic park']],
  ['Greenwich', [-0.0098, 51.4826], ['cutty sark', 'greenwich park']],
  ['Hampstead', [-0.1784, 51.5567], ['hampstead heath']],
  ['Bethnal Green', [-0.0553, 51.5270], []],
  ['Peckham', [-0.0692, 51.4740], ['peckham rye']],
];

const norm = (s) => s.toLowerCase().replace(/[’']/g, "'").replace(/[^a-z0-9&' ]+/g, ' ').replace(/\s+/g, ' ').trim();

export function lookupGazetteer(text) {
  const q = norm(text).replace(/^the /, '');
  if (!q) return null;
  let best = null;
  for (const [name, coord, aliases] of GAZETTEER) {
    for (const cand of [name, ...aliases].map(norm)) {
      let score = 0;
      if (cand === q) score = 3;
      else if (q.includes(cand) && cand.length >= 3) score = 2 + cand.length / 100;
      else if (cand.includes(q) && q.length >= 4) score = 1;
      if (score > (best?.score ?? 0)) best = { score, place: { name, lng: coord[0], lat: coord[1], source: 'gazetteer' } };
    }
  }
  return best?.place ?? null;
}
