// Original 84 × 36 side profiles. Integer coordinates keep the chrome, lamps
// and wheel spokes readable at the header's native resolution.
const ink = '#0c1324', rubber = '#202938', chrome = '#bed4eb', white = '#f4fcff';
const gold = '#ffbd31', red = '#ff3855', glass = '#17304b', sky = '#83dcf0';
const path = (fill, d) => `<path fill="${fill}" d="${d}"/>`;
const rect = (fill, x, y, w, h) => `<rect fill="${fill}" x="${x}" y="${y}" width="${w}" height="${h}"/>`;
const disc = (fill, x, y, r) => `<circle fill="${fill}" cx="${x}" cy="${y}" r="${r}"/>`;
const sprite = art => 'data:image/svg+xml,' + encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" width="84" height="36" shape-rendering="crispEdges">${art}</svg>`);

function wheel(x, radius = 6, rim = chrome) {
  const y = 35 - radius, hub = radius > 7 ? 4 : 3;
  return disc(ink,x,y,radius+1) + disc(rubber,x,y,radius) + disc(ink,x,y,radius-1) +
    disc(rim,x,y,hub+1) + disc('#445269',x,y,hub) + rect(rim,x-hub,y-1,hub*2,2) +
    rect(rim,x-1,y-hub,2,hub*2) + rect(ink,x-1,y-1,2,2) + rect(white,x-2,y-hub-1,4,1) +
    (radius > 7 ? rect('#596171',x-3,y-radius,6,1) + rect('#596171',x-radius,y-2,1,4) : '');
}

function wing(height, color) {
  return rect(ink,7,height,3,18-height) + rect(ink,1,height-1,15,4) + rect(color,2,height,13,2);
}

// The roofline and glass are specific to each build. A shared lower sill
// keeps the street cars at the same ride height in a mixed convoy.
function street({paint, roof, windows, trim, glow, rims = [chrome, chrome], spoiler}) {
  const [base, light, shadow] = paint;
  return sprite(
    (glow ? `<g opacity=".45">${rect(glow,8,32,68,2)}${rect(glow,19,34,46,2)}</g>` : '') +
    (spoiler ? wing(spoiler,base) : '') +
    path(ink,`M3 18L8 16${roof}L74 18L80 21L82 26V32H4L2 28Z`) +
    path(base,`M5 19L9 17${roof}L73 19L79 22V30H5Z`) +
    path(glass,windows) +
    path(shadow,'M5 24H79V30H5Z') + path(light,'M5 19H66L77 21H44L38 20H5Z') +
    rect(ink,4,29,76,2) + rect(base,24,28,34,2) + rect(glow || light,25,30,32,1) +
    rect(red,4,20,7,3) + rect('#ffae86',5,20,4,1) + rect(white,73,21,6,2) +
    rect(gold,79,23,2,2) + rect(ink,73,26,7,2) + rect(chrome,2,29,5,2) + trim +
    rect(ink,48,16,5,2) + rect(light,49,16,3,1) + wheel(17,6,rims[0]) + wheel(66,6,rims[1])
  );
}

const racers = [
  ['skyline', 'Nissan Skyline R34', '  =  ______\n _|_/|____\\___\n|_o________o_|', {
    paint:['#1763f2','#7fd6ff','#162ca1'], glow:'#47bfff', spoiler:8,
    roof:'H15L26 8H45L58 16', windows:'M20 16L27 10H33V16ZM35 10H45L54 16H35Z',
    trim:path(chrome,'M8 18H31L46 26L64 21L46 29L24 20H8ZM23 18H41L49 22L43 21Z') +
      path(white,'M24 21L43 27L31 22Z') + rect(ink,56,24,4,2) + rect(sky,36,10,10,1)
  }],
  ['eclipse', 'Mitsubishi Eclipse GSX', ' =   _____\n |__/_____/\\__\n|_o_______o__|', {
    paint:['#83e71c','#e6ff75','#328024'], glow:'#8cff26', spoiler:5,
    roof:'L19 14L31 8H43L59 17', windows:'M20 16L32 10H34V16ZM36 10H43L54 16H36Z',
    trim:path(ink,'M55 17H67L77 20H60ZM21 19L47 22L34 24L56 27H38L27 23L37 22Z') +
      path('#4298f4','M29 20L54 23L44 24L55 26L39 24L46 23Z') + rect(sky,35,10,9,1)
  }],
  ['z350', 'Nissan 350Z', '     ____\n __/_____\\___\n|_o______o__|', {
    paint:['#fc7617','#ffda69','#ad3916'], glow:'#ff912c', rims:['#60677b','#60677b'],
    roof:'L18 13L29 8H42L57 16', windows:'M18 16L31 10H42L53 16H33L28 14Z',
    trim:path('#ffb63b','M17 17H27L38 20H22ZM27 26L57 20L50 24Z') + rect(chrome,32,17,2,5) +
      path(white,'M71 19L79 21V23H77Z') + rect(sky,30,10,12,1) + rect(ink,54,25,3,2)
  }],
  ['rx7', 'Mazda RX-7 FD', ' ==   ____\n  |__/____\\___\n|_o________o_|', {
    paint:['#a346df','#eea9ff','#582890'], glow:'#ff42c6', spoiler:9,
    roof:'L23 15L32 10H44L56 17', windows:'M24 16L33 11H36V16ZM38 11H44L52 16H38Z',
    trim:path('#ff69cf','M11 18L43 21L30 22L53 28L25 23L35 21Z') +
      path(white,'M33 23L49 24L55 26Z') + rect(ink,53,22,3,5) + rect(sky,38,11,7,1) + rect('#d888ff',68,18,6,2)
  }],
  ['wrx', 'Subaru WRX STI', ' =  _______\n |_/__|____\\__\n|_o_______o__|', {
    paint:['#1056ce','#63baff','#123685'], rims:[gold,gold], spoiler:6,
    roof:'H13L23 6H46L57 16', windows:'M17 16L24 8H33V16ZM35 8H45L53 16H35Z',
    trim:path('#ffe643','M26 20H45L36 23H51L31 28L40 24H29L37 22Z') +
      rect(gold,47,20,3,2) + rect(ink,61,14,8,3) + rect('#56a0fb',61,14,7,1) +
      rect(sky,24,8,21,1) + rect(red,23,29,2,4) + rect(red,72,29,2,4)
  }],
  ['evo', 'Mitsubishi Evo VIII', ' ==  ______\n _|_/__|___\\__\n|_o_______o_|', {
    paint:['#ec233f','#ff9478','#a30f34'], rims:[white,white], spoiler:5,
    roof:'H14L21 6H46L58 16', windows:'M17 16L23 8H32V16ZM34 8H45L54 16H34Z',
    trim:path(white,'M25 27L44 19H53L34 27ZM39 26L54 20L45 26Z') + rect(ink,61,16,10,2) +
      rect(ink,33,17,1,12) + rect(ink,2,5,4,8) + rect(sky,35,8,11,1) + rect(ink,75,24,6,5)
  }],
  ['sx240', 'Nissan 240SX', '     _____\n __/___|__\\___\n|_o________o_|', {
    paint:['#0fd6c1','#acfff5','#0e697c'], glow:'#27ffde', rims:['#ff658b',white], spoiler:12,
    roof:'H13L29 9H43L55 16', windows:'M17 16L30 11H34V16ZM36 11H43L52 16H36Z',
    trim:path(ink,'M26 19H57L48 25H26Z') + path('#ff5187','M32 28L40 18H44L37 28ZM43 26L51 18H54L48 26Z') +
      rect(sky,30,11,13,1) + rect(ink,73,16,5,4) + rect(white,76,17,2,2)
  }],
  ['golf', 'VW Golf Mk4', '   ______\n _/[]___\\__\n|_o______o_|', {
    paint:['#a5e632','#eaff83','#538721'], glow:'#11e9c2',
    roof:'L11 6H43L56 16', windows:'M12 16L14 8H26V16ZM29 8H42L52 16H29Z',
    trim:rect(ink,5,4,18,3) + rect('#ceff58',6,4,16,1) + rect(sky,14,8,12,2) + rect(sky,29,8,14,2) +
      rect(ink,5,22,70,2) + rect(red,5,17,5,6) + rect(ink,31,19,4,1) +
      path('#cffc5e','M26 28L35 25H55L49 28Z') + rect(white,73,20,5,3)
  }]
];

function lights(x, y, count) {
  return Array.from({length:count}, (_,i) => {
    const left = x + i*6;
    return rect(ink,left,y,6,6) + rect(gold,left+1,y+1,4,4) + rect('#fff8ac',left+1,y+1,3,2);
  }).join('');
}

// Separate silhouettes for wagons, short wheelbase trucks and pickups.
function offroad(paint, body, windows, accessories, {rear=18, front=65, radius=8, rim=chrome} = {}) {
  const [base, light, shade] = paint;
  return sprite(rect(ink,7,22,70,6) + rect('#566278',25,26,32,1) +
    `<path d="${body}" fill="${base}" stroke="${ink}" stroke-width="2"/>` +
    path(glass,windows) + rect(light,6,16,68,2) + rect(shade,6,21,69,3) +
    rect(red,5,17,4,5) + rect(white,73,17,5,4) + rect(gold,77,20,2,2) +
    rect(chrome,3,23,8,3) + rect(chrome,73,23,8,3) + rect(ink,50,14,5,3) +
    accessories + wheel(rear,radius,rim) + wheel(front,radius,rim));
}

const wagon = 'M5 24V7H47L56 15H74L78 18V24Z';
const panes = 'M8 9H21V15H8ZM23 9H34V15H23ZM36 9H46L52 15H36Z';
const pillars = rect(ink,34,16,1,8) + rect(ink,23,18,4,1) + rect(ink,37,18,4,1);
const rack = rect(ink,8,4,37,3) + rect(chrome,9,4,35,1) + rect(ink,12,2,2,5) + rect(ink,39,2,2,5);
const spare = rect(ink,1,10,6,13) + rect('#4e5969',2,11,2,10);
const pickup = 'M5 24V15H31V6H49L56 14H73L78 17V24Z';
const cab = 'M34 8H39V15H34ZM41 8H48L53 15H41Z';
const bar = path(chrome,'M16 15L26 5H31V15H28V8H27L20 15Z') + rect(ink,6,14,25,2);
const guard = rect(ink,78,15,3,11) + rect(chrome,79,15,1,10) + rect(ink,76,22,7,2);

const winter = [
  ['cruiser','Toyota Land Cruiser 80','  ========\n|[[]|[]|[]\\__\n |_O______O_|',
    offroad(['#cdab75','#ffdfa1','#77553f'],wagon,panes,rack + spare + pillars +
      rect('#ac6537',16,1,17,3) + rect('#e7a968',17,1,14,1) + rect(ink,22,1,2,3) +
      rect(sky,8,9,13,1) + rect(sky,36,9,10,1) + lights(43,2,2) + guard)],
  ['outback','Subaru Outback','   ______\n _/[]|[]|_\\__\n|_o________o|',
    offroad(['#20735c','#6ddda2','#bdaf93'],'M5 24L9 10H45L58 16L75 17L78 19V25H5Z',
      'M9 16L12 12H22V16ZM24 12H34V16H24ZM36 12H45L53 16H36Z',pillars +
      path(ink,'M11 8L15 4H41L49 7V9H11Z') + rect('#7b96ad',15,5,27,1) + rect('#34455d',13,7,32,1) +
      rect(ink,15,8,2,3) + rect(ink,40,8,2,3) + rect('#dbd1b5',24,24,35,3) + rect(gold,74,22,5,3),{radius:6})],
  ['bronco','Ford Bronco','  _______\n[]|[]|[]\\___\n  |O_____O|',
    offroad(['#f77a20','#ffcb6d','#a23921'],'M6 24V6H46L52 14H76V24Z',
      'M9 8H28V15H9ZM31 8H45L49 15H31Z',spare + rect(white,6,5,41,3) + rect(white,6,8,3,8) +
      rect(white,28,8,3,8) + rect(ink,32,18,4,1) + rect(sky,10,8,17,2) + rect(white,27,22,27,2) +
      rect(ink,76,15,3,8) + rect(white,74,16,3,4),{rear:19,front:63,radius:9,rim:white})],
  ['cherokee','Jeep Cherokee XJ','  _oooo___\n|[__|__|__\\__\n |O_______O|',
    offroad(['#94243b','#ff7973','#521934'],wagon,panes,pillars + rack + lights(24,1,4) +
      rect('#dfab74',7,20,66,1) + rect(sky,23,9,11,1) + rect(ink,72,22,11,5) + guard + rect(gold,74,23,3,2),{rim:'#808896'})],
  ['unimog','Mercedes Unimog','       __!__\n|======|[]_|\n|_O_____O__|',
    offroad(['#ff6920','#ffce57','#ac371a'],'M5 24V12H42V5H68L73 14H78V24Z',
      'M45 7H57V15H45ZM59 7H67L70 15H59Z',rect(ink,4,10,37,3) + rect(ink,39,4,3,20) +
      rect(chrome,40,5,1,10) + rect(ink,43,4,26,2) + rect(gold,56,1,5,3) + rect(white,57,1,3,1) +
      rect(sky,45,7,12,2) + rect(ink,45,18,4,2) + rect(ink,74,14,4,4) +
      [9,16,23,30,37].map(x => rect('#b44924',x,13,2,10)).join('') + guard,{radius:10,front:63,rim:'#e88b42'})],
  ['hilux','Arctic Toyota Hilux','     /===\n ___/|[]_\\___\n/(@)____(@)\\',
    offroad(['#e7f5ff',white,'#87accc'],pickup,cab,bar + lights(30,1,3) + guard +
      path('#1f9ce3','M6 17H28L36 20H50L44 22H32L24 19H6Z') + rect(ink,41,16,4,2) +
      rect('#336896',30,7,2,11) + rect(sky,41,8,7,2),{radius:11,front:64,rim:'#76bbdd'})],
  ['snowcat','Alpine Snowcat','    __!__\n __|[]|[]\\__ /\n(ooooooo)==/',sprite(
    path(ink,'M6 24V14H21L25 5H50L59 16H68V25L73 28V31L68 35H10L4 31Z') +
    path('#e52c42','M7 22V15H23L26 7H49L58 17H66V22Z') + path(glass,'M26 16L28 8H38V16ZM40 8H49L55 16H40Z') +
    rect(sky,29,8,9,2) + rect(sky,40,8,9,2) + rect(white,8,18,57,2) + rect(gold,34,2,6,3) +
    rect(white,23,5,29,2) + rect(red,10,12,7,5) + rect(white,12,12,2,5) + rect(white,10,14,6,1) +
    rect(chrome,63,24,17,3) + path('#728eaa','M78 16H83V19H81V31H84V35H74V31H77Z') + rect(white,77,16,6,2) +
    rect('#5e7489',8,25,61,8) + [12,21,30,39,48,57,66].map(x=>disc(rubber,x,29,4)+disc('#eb974d',x,29,2)).join('') +
    Array.from({length:15},(_,i)=>rect(chrome,10+i*4,34,2,1)).join(''))]
];

const sr5 = offroad(['#182033','#61758a','#090f1b'],pickup,cab,
  bar + lights(20,1,4) + guard + rect('#9bb0c2',32,6,17,1) + rect(sky,41,8,7,2) +
  rect(chrome,34,17,4,1) + rect('#d4ad67',8,19,64,1) + rect(chrome,28,25,25,2) +
  rect(ink,30,15,1,9) + rect(gold,75,17,3,4) + rect('#526278',56,14,17,1), {radius:9});

export const collections = [
  ['Underground', racers.map(([id, name, ascii, build]) => [id, name, ascii, street(build)])],
  ['All-weather', winter],
  ['Special edition', [['sr5', '1985 Toyota SR5 · McFly', '    oo___\n __/|[]_\\___\n|_O_______O_|', sr5]]]
];
