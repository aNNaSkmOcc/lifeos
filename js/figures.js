/* Figurdaten für die Pixelgrafik (Raster 32 × 40). Neue Figur: Eintrag in FIGURES ergänzen, der Rest passt sich an.
   Zeichen: s/S Haut, t/T/l Oberteil, p/P Hose, f/F Schuhe, h/H/k Haare, e Auge, w Weiß, m Mund, b Wangen, Punkt = frei. */
export const COLORS = {
  haut: { hell: ['#f0c8a4', '#d9a57c', '#e79a86'], mittel: ['#d9a273', '#bd8353', '#d17f63'], oliv: ['#c08a5a', '#a06f43', '#b96d50'], braun: ['#a4694a', '#824d35', '#bd6650'], dunkel: ['#6f452f', '#553221', '#8d4a3b'] },
  haarfarbe: { schwarz: ['#2b2023', '#4e3a3b', '#1b1315'], dunkelbraun: ['#3b2421', '#6b4236', '#271614'], braun: ['#6a4230', '#93634a', '#4c2d20'], rotbraun: ['#7a3426', '#a9543c', '#57221a'], blond: ['#c79a55', '#e6c688', '#9c743a'], grau: ['#85898a', '#b0b5b5', '#64696a'] },
  oberteil: { rost: ['#d2703d', '#aa5229', '#e99565'], gruen: ['#3f8f63', '#2d6e4a', '#66b186'], blau: ['#4674ad', '#33588a', '#7098c9'], creme: ['#efe6d2', '#cfc2a6', '#fbf6ea'], schwarz: ['#41474a', '#2c3133', '#62696c'], lila: ['#8a68b0', '#6a4d8c', '#ab8cce'] },
  hose: { jeans: ['#6f90b8', '#527099'], schwarz: ['#3d4346', '#2a2f31'], beige: ['#c9ae82', '#a68b61'], oliv: ['#7b8157', '#5d6340'] }
};
export const FIGURES = {
  locken: {
    name: 'Lockenkopf', look: { haut: 'braun', haarfarbe: 'dunkelbraun', oberteil: 'rost', hose: 'jeans' },
    // Haare als Kreise [x, y, Radius]: hinter dem Kopf, vor der Stirn; unter Helm und Kapuze bleiben nur die seitlichen
    back: [[16, 6.5, 6], [10.5, 7.5, 4.6], [21.5, 7.5, 4.6], [7.5, 11.5, 4.2], [24.5, 11.5, 4.2], [6.5, 16, 4.1], [25.5, 16, 4.1], [7.5, 20.5, 3.9], [24.5, 20.5, 3.9], [9.5, 24, 3], [22.5, 24, 3]],
    front: [[12, 7.8, 2.9], [16.3, 6.6, 3], [20.4, 7.8, 2.9], [10, 11, 2], [22, 11, 2], [9.4, 14.5, 1.7], [22.6, 14.5, 1.7]],
    face: ['..........', '..........', '..kk..kk..', '..........', '..ee..ee..', '..we..we..', '..ee..ee..', '.b..SS..b.', '...m..m...', '....mm....']
  }
};

/* Gemeinsamer Körper */
export const BODY = {
  head: ['.ssssssss.', 'ssssssssss', 'ssssssssss', 'ssssssssss', 'ssssssssss', 'ssssssssss', 'ssssssssss', 'ssssssssss', 'ssssssssss', '.ssssssss.', '..SSSSSS..'],
  hoodie: ['...tSSSSt...', '..ttlSSltt..', '.ttttlltttt.', 'tttttlltttt.', 'tttttttttttt', 'tttttttttttt', 'ttTTTTTTTTtt', 'tTttttttttTt', 'tttttttttttt', '.TTTTTTTTTT.'],
  shirt: ['...tSSSSt...', '..tttSSttt..', '.tttttttttt.', 'tttttttttttt', 'llllllllllll', 'tttttttttttt', 'tttttttttttt', 'tttttttttttt', 'tttttttttttt', '.TTTTTTTTTT.'],
  legs: ['pppppppppppp', 'pppppppppppp', 'pppppPPppppp', 'pppppPPppppp', 'pppppPPppppp', 'pppppPPppppp', 'pppppPPppppp', 'PPPPP..PPPPP'],
  shoes: ['.ffff....ffff.', 'fffff....fffff', 'FFFFF....FFFFF'],
  arm: { // linker Arm (Betrachter), [Zeichnung, x, y]; der rechte wird gespiegelt
    down: [['..tt', '.ttt', '.ttt', 'tttT', 'tttT', 'tttT', 'TTT.', 'sss.', '.ss.'], 7, 20],
    front: [['..tt.', '.ttt.', '.ttt.', 'tttt.', 'ttttt', '.TTtt', '...ss'], 7, 20],
    out: [['...tt', '..ttt', 'ttttt', 'ttttT', 'TTT..'], 6, 20],
    up: [['.ss....', '.ss....', 'ttt....', 'tttt...', '.tttt..', '..tttt.', '...tttt', '....ttt'], 4, 13],
    curl0: [['..tt', '.ttt', '.TTT', '.sss', '.ss.', 'sss.', 'sss.', 'sss.'], 7, 20], curl1: [['...tt', '..ttt', '..TTT', 'sssss', 'ssss.'], 6, 20], curl2: [['ss.tt', 'sstttt', 'ssTTTT', 'sssss', '.sss.'], 6, 20]
  }
};
export const PROPS = {
  helmet: [['.....yyyyyy.....', '...yyyYYyyyy....', '..yyyyYYyyyyyy..', '..yyyyYYyyyyyy..', '.yyyyyYYyyyyyyy.', 'uuuuuuuuuuuuuuuu', 'uuuuuuuuuuuuuuuu'], 8, 2],
  book: [['nnnnnnnnnnnnnn', 'nwwwwwnnwwwwwn', 'nwggwwnnwggwwn', 'nwwwwwnnwwwwwn', 'nwgggwnnwggwwn', 'nwwwwwnnwwwwwn', '.nnnnnnnnnnnn.'], 9, 23],
  band: [['rwwwwwwwwr', 'rrrrrrrrrr'], 11, 9],
  dumbbell: [['xx....xx', 'xxggggxx', 'xx....xx'], 0, 0],
  board: [['...gg...', 'nnnggnnn', 'nwwwwwwn', 'nwvwwwwn', 'nwwvwvvn', 'nwwwwwwn', 'nwvvvwwn', 'nnnnnnnn'], 21, 22],
  pen: [['...dd', '..ddd', '.ddd.', 'add..', 'xa...'], 25, 8],
  mug: [['wwwww..', 'wwwwwgg', 'wwwww.g', 'wwwwwgg', '.www...'], 13, 23],
  steam: [['w..', '.w.'], 14, 20], steam2: [['.w.', 'w..'], 14, 20]
};
export const FIXED = { e: '#1d1416', w: '#fbf7ee', m: '#6d2a2a', f: '#f1ece0', F: '#b9b2a2', y: '#f3c433', Y: '#ffe07a', u: '#d59c1c', n: '#8a5a3a', g: '#9aa5a6', r: '#c8452f', v: '#2f8a5a', x: '#2c3336', a: '#e8a13b', d: '#3a6ea8', o: '#191115' };
