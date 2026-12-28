import { halfRoad, offset, branches, toolAvailable } from './racing.js';

// Paint the scenery once per circuit. All textures are generated locally.
const palettes = {
  eight: ['#63834a','#9db753','#324d36','#1b4231','#62953e','#464758','#ffc548'],
  tacoma: ['#607b85','#849a97','#405d69','#1b4547','#60a980','#45495a','#ff8950'],
  tunnel: ['#bad6e6','#f3faff','#85a6bf','#26465a','#8ecac7','#45566c','#f9b641'],
  spaghetti: ['#1d2343','#393469','#212345','#132c47','#396183','#2d3251','#e755ba'],
  farms: ['#959c4d','#cbb556','#798741','#314c36','#809b3e','#615346','#ffa525'],
  lake: ['#729b60','#87c087','#417949','#1c564a','#51a66a','#445262','#48dcee'],
  ferry: ['#829786','#c9c8b4','#577767','#264e4b','#62a373','#475362','#f8be4b'],
  locks: ['#73936d','#9fbb85','#537c63','#245052','#84aa65','#505865','#ff6845'],
  narrows: ['#588355','#7da966','#476d49','#1b4c43','#42865d','#383d50','#4aefbf'],
  square: ['#523437','#734949','#412b33','#1d3534','#35614f','#422d36','#ffa052'],
  ridge: ['#ac825a','#b58d51','#69563b','#553237','#d88138','#715646','#e9b349'],
  stevens: ['#b6c6d9','#e2ebff','#718a9f','#253e5c','#87a8c9','#546177','#f65955'],
  crystal: ['#ead2e1','#ffeaec','#a995c5','#52447b','#fff4ed','#69608a','#ffb643'],
  alki: ['#83ab66','#93c379','#54865a','#264f46','#477e53','#485260','#f56b43'],
  valley: ['#699655','#84ad60','#396e48','#1c533e','#4f9154','#37454c','#ff6049'],
  summit: ['#c7ddea','#e4eff5','#a2c4d6','#426577','#effaff','#586f85','#168bd6'],
  forest: ['#326847','#4e8050','#275d3b','#103d35','#379760','#716259','#fcaf35'],
  city: ['#516272','#647989','#364353','#294852','#477168','#303847','#ff8545'],
  neon: ['#242441','#322957','#191c34','#132841','#2f5768','#272642','#ff489e'],
  outage: ['#193239','#244147','#172636','#091b27','#235054','#2c3441','#f0a538']
};
const paints = {
  skyline:'#4985ff',eclipse:'#9eee31',z350:'#ff852a',rx7:'#ca6aff',wrx:'#337bff',evo:'#f33d4c',
  sx240:'#25e7cd',golf:'#b0ef48',cruiser:'#d0aa70',outback:'#43a87d',bronco:'#fc8026',
  cherokee:'#c43755',unimog:'#ff893a',hilux:'#e2f7ff',snowcat:'#f74b45',sr5:'#485367'
};
export const markers = ['#ffdf54','#67f8ff','#ff83c5','#cbf992'];
function box(g,color,x,y,w,h) {
  g.fillStyle=color;
  g.fillRect(Math.round(x),Math.round(y),w,h);
}
function polygon(g,color,points) {
  g.fillStyle=color;
  g.beginPath();
  for(const [x,y] of points) g.lineTo(x,y);
  g.closePath();
  g.fill();
}
function stroke(g,path,color,width,dash=[]) {
  g.strokeStyle=color;
  g.lineWidth=width;
  g.setLineDash(dash);
  g.stroke(path);
  g.setLineDash([]);
}
function pine(g,x,y,size,palette) {
  g.save(); g.translate(x,y); g.scale(size,size);
  box(g,'#1322374a',-7,-3,23,8);
  box(g,'#503d30',-2,-7,4,9);
  for(const dy of [0,-7,-13]) {
    const w=10+dy/3;
    polygon(g,palette[3],[[0,dy-20],[-w,dy-4],[w,dy-4]]);
    polygon(g,palette[4],[[0,dy-20],[-w,dy-6],[0,dy-8]]);
  }
  g.restore();
}
function barn(g,x,y) {
  box(g,'#122d374d',x+7,y+7,50,33);
  box(g,'#f3dcc3',x,y,50,33);
  box(g,'#a52e34',x+2,y+2,46,18);
  box(g,'#f55c42',x+2,y+2,46,9);
  box(g,'#722134',x+2,y+20,46,10);
  box(g,'#fbe1bf',x+16,y+19,18,14);
  box(g,'#432a32',x+18,y+21,14,12);
  for(const dx of [6,39]) box(g,'#f9bf62',x+dx,y+22,5,5);
  box(g,'#968d7d',x+53,y+5,12,24);
  box(g,'#ecdfc1',x+53,y+3,12,7);
}
function block(g,x,y,w,h,night,random) {
  const neon = random()>.5 ? '#fe53ae' : '#55f3ff';
  box(g,'#10182766',x+10,y+11,w,h);
  box(g,night?'#151936':'#2c4154',x,y,w,h);
  for(let i=4;i<w-4;i+=8) for(let j=h-16;j<h;j+=7) {
    box(g,random()>.54 ? '#ffe195' : '#647d96',x+i,y+j,4,4);
  }
  box(g,night?'#60538c':'#b2bdc2',x,y,w,h-19);
  box(g,night?'#413c65':'#8497a4',x+3,y+3,w-6,h-25);
  box(g,night?'#302b50':'#667589',x+8,y+8,14,10);
  box(g,night?neon:'#c4d2dc',x,y,w,3);
  if(night) box(g,neon,x,y,3,h-18);
}

function ferryBoat(g,x,y,angle) {
  // A green-and-white Puget Sound ferry and its wake.
  g.save(); g.translate(x,y); g.rotate(angle);
  for(const side of [-1,1]) {
    polygon(g,'#c8ffff85',[[-21,8*side],[-124,34*side],[-85,14*side]]);
    box(g,'#fff8da',-42,side*12-3,84,6);
    for(let x=-37;x<40;x+=8) box(g,'#284665',x,side*11-2,5,4);
  }
  box(g,'#123956',-54,-9,108,18);
  box(g,'#22875b',-50,-8,100,16);
  box(g,'#fcf3dd',-32,-8,64,16);
  for(const x of [-34,24]) {
    box(g,'#abe3db',x,-9,10,18);
    box(g,'#285771',x+3,-7,4,14);
  }
  box(g,'#2b564e',-7,-6,14,12);
  box(g,'#172738',-4,-4,8,8);
  g.restore();

}

function alkiBeach(g,random) {
  // Alki Avenue curves around the point, with a promenade above the tide line.
  const coast = new Path2D('M165 670 Q46 481 69 329 Q81 193 218 146 L990 -90');
  stroke(g,coast,'#b18554',127);
  stroke(g,coast,'#ffebad',121);
  stroke(g,coast,'#e5b670',114,[3,2]);
  stroke(g,coast,'#f6d692',92);
  const sound = new Path2D(coast);
  sound.lineTo(-20,-30); sound.lineTo(-20,670); sound.closePath();
  g.fillStyle='#277da4'; g.fill(sound);
  g.save();
  g.clip(sound);
  stroke(g,coast,'#3099b0',124);
  stroke(g,coast,'#4fbcbf',76);
  stroke(g,coast,'#87d8c9',31);
  stroke(g,coast,'#def6db',10);
  stroke(g,coast,'#e3fff6',26,[13,21,7,34]);
  for(let i=0;i<1400;i++) {
    box(g,i%6?'#b7fbff48':'#12608a55',random()*680,random()*620,4+Math.floor(random()*16),2);
  }
  g.restore();

  ferryBoat(g,204,66,-.23);

  // Lantern room, red roof and the keeper's cottage at Alki Point.
  g.save(); g.translate(8,0);
  box(g,'#b69565',51,426,54,9);
  box(g,'#fff6d9',47,401,53,27);
  polygon(g,'#b83d34',[[43,406],[53,392],[92,392],[104,406]]);
  for(const x of [52,60,91]) box(g,'#355369',x,411,5,8);
  polygon(g,'#fff9df',[[64,429],[71,364],[85,364],[93,429]]);
  polygon(g,'#bdc9cb',[[80,429],[80,366],[85,366],[93,429]]);
  box(g,'#313d50',65,364,26,5);
  box(g,'#263346',69,350,18,14);
  box(g,'#ffe778',72,353,12,9);
  box(g,'#fffce2',76,354,5,6);
  polygon(g,'#be4036',[[64,351],[78,340],[92,351]]);
  box(g,'#36405a',77,334,2,8);
  for(const y of [378,395,415]) box(g,'#324357',75,y,5,8);

  g.restore();

  // Umbrellas, towels and a pair of sea kayaks.
  for(const [x,y,color] of [[128,246,'#fc684c'],[195,181,'#3490e3'],[302,138,'#eb5063'],[396,108,'#f18831'],[511,76,'#1c9895']]) {
    const edge = [[-5,-11],[5,-11],[11,-5],[11,5],[5,11],[-5,11],[-11,5],[-11,-5]];
    polygon(g,'#ad8459',edge.map(([dx,dy])=>[x+dx+3,y+dy+4]));
    edge.forEach(([dx,dy],i)=>{
      const [nx,ny]=edge[(i+1)%edge.length];
      polygon(g,i%2?color:'#fff9ed',[[x,y],[x+dx,y+dy],[x+nx,y+ny]]);
    });
    box(g,color,x-2,y-2,4,4);
    box(g,color,x+16,y-8,7,16);
  }
  for(const [x,y,color] of [[49,167,'#ffcd3c'],[69,149,'#fa6144']]) {
    polygon(g,color,[[x-5,y-16],[x+5,y-4],[x+6,y+16],[x-4,y+4]]);
    box(g,'#224360',x-2,y-3,5,7);
  }

  // Beach volleyball and low-rise blocks inside the return bends.
  box(g,'#eac68c',282,294,154,97);
  box(g,'#ffe2a3',287,299,144,87);
  g.strokeStyle='#fff9df'; g.lineWidth=3; g.strokeRect(299,309,120,66);
  box(g,'#45536a',357,301,4,83);
  box(g,'#fff9df',359,302,2,82);
  for(const x of [320,334,384,401]) {
    box(g,x<350?'#ff6956':'#1d7eb2',x,311+x%47,8,11);
    box(g,'#ffe6bf',x+1,308+x%47,6,6);
  }
  box(g,'#ffffff',367,325,5,5);
  for(const x of [278,346,414,482,738,803]) block(g,x,419,54,43,false,random);
}

// Water and course landmarks are painted over the terrain but under the road.
function landmarks(g,theme,random,clear) {
  if(theme==='farms') {
    barn(g,312,201); barn(g,597,344);
    for(let x=215;x<735;x+=23) for(let y=275;y<425;y+=21) {
      if(!clear(x,y,12) || (x>575 && y>320)) continue;
      box(g,'#74532c',x,y,15,11);
      box(g,'#fa8931',x,y-3,13,10);
      box(g,'#ffc057',x+2,y-2,4,6);
      box(g,'#365c3c',x+6,y-5,3,4);
    }
  }
  if(theme==='lake'||theme==='ridge') {
    const lake = new Path2D(theme==='lake'
      ? 'M225 256 Q290 180 435 247 T678 218 Q842 192 738 330 T401 421 Q132 432 225 256Z'
      : 'M185 244 Q290 131 470 208 T530 390 Q415 292 295 327 T185 244Z');
    stroke(g,lake,'#e7ce87',16);
    stroke(g,lake,'#58b7bf',10);
    g.fillStyle=theme==='lake'?'#277cb1':'#326f7f'; g.fill(lake);
    for(const [x,y] of theme==='lake'?[[310,300],[484,361],[630,286]]:[[290,250],[422,267]]) {
      polygon(g,'#f8f6ea',[[x-12,y],[x,y-24],[x,y]]);
      polygon(g,'#ff9775',[[x+2,y],[x+2,y-18],[x+12,y]]);
      box(g,'#223849',x-11,y+2,22,4);
    }
  }
  if(['ferry','locks','narrows'].includes(theme)) {
    g.save();
    if(theme==='narrows') { g.translate(480,0); g.rotate(Math.PI/2); g.translate(0,-310); }
    const terminal=theme==='ferry';
    const x=terminal?476:0, y=terminal?0:theme==='locks'?243:208;
    const h=terminal?228:theme==='locks'?110:204;
    box(g,'#e1d6a4',x-8,y-8,1016,h+16);
    box(g,'#28779b',x,y,1000,h);
    for(let i=0;i<300;i++) box(g,'#72cee0',x+random()*(976-x),y+random()*h,4+Math.floor(random()*20),2);
    if(terminal) {
      for (const pos of [623,788]) {
        box(g,'#475363',pos-14,160,28,94);
        box(g,'#fcdb85',pos-3,160,6,94);
        for(const dx of [-32,25]) box(g,'#674e42',pos+dx,108,7,98);
        ferryBoat(g,pos,99,Math.PI/2);
      }
    } else if(theme==='locks') {
      for(const yy of [250,294,343]) box(g,'#b6afa3',239,yy,486,8);
      for(const xx of [247,698]) box(g,'#4d5352',xx,254,13,90);
      ferryBoat(g,432,275,0); ferryBoat(g,607,321,Math.PI);
    } else {
      ferryBoat(g,319,272,.3);
      for(const yy of [192,410]) for(const xx of [62,164,466,567]) {
        box(g,'#244344',xx,yy,15,23); box(g,'#6ad0a9',xx,yy,11,19);
      }
    }
    g.restore();
  }
  if(theme==='square') {
    box(g,'#311d2b',468,272,190,139);
    box(g,'#ffb455',475,279,176,125);
    box(g,'#87354c',480,284,166,115);
    box(g,'#327264',493,302,140,80);
    for(let x=498;x<631;x+=13) box(g,'#bbddcc',x,304,2,76);
    for(const x of [480,633]) for(const y of [286,389]) box(g,'#fff3ad',x,y,12,8);
  }
  if(theme==='stevens'||theme==='crystal') {
    const lift = theme==='stevens'?[[70,563],[573,58]]:[[40,70],[910,560]];
    const [[x,y],[endX,endY]]=lift;
    stroke(g,new Path2D(`M${x} ${y}L${endX} ${endY}`),'#3c4364',3);
    for(let i=0;i<=10;i++) {
      const cx=x+(endX-x)*i/10, cy=y+(endY-y)*i/10;
      box(g,'#233451',cx-2,cy,4,14);
      box(g,theme==='stevens'?'#ce3749':'#fe9526',cx-12,cy+10,24,18);
      box(g,'#353456',cx-10,cy+12,20,7);
      box(g,'#baf0ff',cx-9,cy+13,8,3);
    }
  }
}

export function scenery(track) {
  const canvas=document.createElement('canvas');
  canvas.width=1000; canvas.height=620;
  const g=canvas.getContext('2d');
  const {theme,line}=track;
  const palette=palettes[theme];
  const [ground,light,dark,,,road,curb]=palette;
  const urban=['city','neon','square','tacoma','spaghetti'].includes(theme);
  const valley=theme==='valley';
  let seed=line.length;
  const random=()=> (seed=seed*16807%2147483647)/2147483647;
  box(g,ground,0,0,1000,620);
  if(valley || urban || theme==='farms') {
    for(let x=-60;x<1000;x+=130) for(let y=-60;y<620;y+=98) {
      box(g,random()>.5?dark:light,x,y,126,94);
      if(valley || theme==='farms') for(let j=3;j<92;j+=8) box(g,'#dcf18933',x,y+j,125,4);
    }
  }
  for(let i=0;i<3500;i++) box(g,random()>.5?'#fffbe71a':'#0018341a',random()*1000,random()*620,2+Math.floor(random()*7),3);
  if(valley) {
    const river=new Path2D('M 245 -10 C 300 260 640 285 550 650');
    stroke(g,river,'#468365',101); stroke(g,river,'#e8d592',87);
    stroke(g,river,'#4286a7',77); stroke(g,river,'#50a7be',66); stroke(g,river,'#9de6da',3,[9,28,23,48]);
  }
  // Establish a no-build zone using the same road width as the physics.
  const route=new Path2D();
  line.forEach(p=>route.lineTo(p.x,p.y)); route.closePath();
  g.lineJoin='round';
  const clear=(x,y,r)=>!line.some(p=>(p.x-x)**2+(p.y-y)**2<(r+halfRoad)**2);
  if(urban) {
    for(let y=0;y<620;y+=66) for(let x=0;x<1000;x+=70) {
      if(clear(x+24,y+24,41)) block(g,x,y,45+Math.floor(random()*14),52,['neon','square','spaghetti'].includes(theme),random);
    }
  }
  if(valley) {
    barn(g,245,292); barn(g,666,343); barn(g,30,480);
    for(let i=0;i<18;i++) {
      const x=217+i%6*22,y=348+Math.floor(i/6)*18;
      box(g,'#33583477',x+3,y+4,14,12); box(g,'#325e35',x,y,14,12);
      box(g,'#87b84d',x,y,10,8); box(g,'#e79945',x+6,y+5,3,3);
    }
  }
  if(theme==='alki') alkiBeach(g,random);
  const trees=[];
  const treeCount = urban ? 180 : (valley || theme==='alki' || theme==='farms') ? 480 : 1700;
  for(let i=0;i<treeCount;i++) {
    const x=Math.floor(random()*1000),y=Math.floor(random()*646);
    if(theme==='alki' && (x<235 || y<300-x*.29 || (x<450 && y>290 && y<416) ||
      (y>414 && y<485 && (x<540 || x>735)))) continue;
    if(!clear(x,y,19) || (valley && (Math.abs(x-245-y*.63)<82 || (x>190&&x<370&&y>255&&y<412) || (x>633&&x<760&&y>300&&y<412)))) continue;
    trees.push({x,y,size:.48+random()*.77});
  }
  trees.sort((a,b)=>a.y-b.y).forEach(t=>pine(g,t.x,t.y,t.size,palette));
  landmarks(g,theme,random,clear);
  stroke(g,route,'#0a192e66',110);
  stroke(g,route,'#222b3d',102);
  stroke(g,route,'#fff8dc',98);
  stroke(g,route,curb,98,[13,13]);
  stroke(g,route,'#20263c',89);
  stroke(g,route,road,84);
  stroke(g,route,'#ffffff08',63);
  stroke(g,route,'#fff7ce87',2,[15,17]);
  for(let i=0;i<line.length;i+=2) {
    const p=offset(line[i],(random()-.5)*72);
    box(g,'#0a132322',p.x,p.y,3,2);
  }
  for(let i=22;i<line.length-12;i+=46) {
    const p=line[i];
    g.save(); g.translate(p.x,p.y); g.rotate(p.angle);
    for(const dx of [-5,3]) polygon(g,'#fffce0b0',[[dx-5,-9],[dx,-9],[dx+7,0],[dx,9],[dx-5,9],[dx+2,0]]);
    g.restore();
  }
  if(theme==='outage') for(const b of branches(track)) {
    stroke(g,new Path2D(`M${b.x-15} ${b.y-8}l30 16m-22 -11l3 -10m5 14l-9 5`),'#dfa661',5);
  }
  const start=line[0];
  g.save(); g.translate(start.x,start.y); g.rotate(start.angle);
  for(let i=0;i<14;i++) for(let j=0;j<2;j++) box(g,(i+j)%2?'#fff':'#111827',j*6,i*6-42,6,6);
  for(const y of [-57,48]) box(g,'#ffdb53',-4,y,21,9);
  g.restore();
  if (track.bridges.length) canvas.deck=bridgeLayer(track,palette);
  return canvas;
}

// Repaint only the upper lane over traffic in the underpass.
function bridgeLayer(track,palette) {
  const canvas=document.createElement('canvas');
  canvas.width=1000; canvas.height=620;
  const g=canvas.getContext('2d');
  g.lineJoin='round';
  const {theme,at}=track;
  const rail={eight:'#b27c43',tacoma:'#76bcbe',tunnel:'#dceeff',spaghetti:'#59dbff'}[theme];
  for (const {upper,lower} of track.bridges) {
    if (theme==='tunnel') {
      // Snow-covered portal lintels and amber guide lights on the lower road.
      for (const end of [-1,1]) {
        const p=at(lower+end*13);
        g.save(); g.translate(p.x,p.y); g.rotate(p.angle+(end<0?Math.PI:0));
        box(g,'#0c172bcc',-53,-51,55,102);
        box(g,'#0a192c',-18,-62,21,124);
        box(g,'#879db5',-17,-60,17,120);
        box(g,'#f2fbff',-17,-60,9,120);
        for(const y of [-51,43]) {
          box(g,'#25354c',-5,y-2,14,13);
          box(g,'#ffc337',-3,y,10,9);
        }
        g.restore();
      }
    }
    const span=theme==='tacoma'?24:17;
    const deck=new Path2D();
    for (let i=-span;i<=span;i++) {
      const p=at(upper+i);
      deck.lineTo(p.x,p.y);
    }
    g.save(); g.translate(5,8);
    stroke(g,deck,'#08132688',116);
    g.restore();
    stroke(g,deck,'#141c31',110);
    stroke(g,deck,rail,104);
    stroke(g,deck,'#172537',100,[4,14]);
    stroke(g,deck,'#192335',92);
    stroke(g,deck,palette[6],88);
    stroke(g,deck,palette[5],82);
    if (theme==='eight') stroke(g,deck,'#c8a78044',82,[7,2]);
    stroke(g,deck,'#ffefba',2,[13,10]);
    for(const i of [-span,0,span]) {
      const p=at(upper+i);
      g.save(); g.translate(p.x,p.y); g.rotate(p.angle);
      for(const side of [-1,1]) {
        box(g,'#101828',-5,side*50-6,10,12);
        box(g,'#ffe69e',-3,side*50-4,6,8);
        polygon(g,'#ffffffb0',[[-6,side*19-7],[5,side*19],[-6,side*19+7],[-2,side*19]]);
      }
      g.restore();
    }
  }
  return canvas;
}

function paintCar(g,car,label,cars,covered) {
  const {id,index,x,y,angle}=car;
  const body=paints[id], tag=markers[index];
  const pickup=['sr5','hilux','unimog'].includes(id);
  const truck=pickup || ['cruiser','bronco','cherokee','snowcat','outback'].includes(id);
  const w=truck?12:10;
  g.save(); g.translate(x,y); g.rotate(angle-car.spin);
  box(g,'#0006',-15,3-w,34,2*w);
  for(const dx of [-12,8]) box(g,'#101624',dx,-w-1,7,2*w+2);
  box(g,'#101624',-17,1-w,34,2*w-2);
  box(g,body,-15,2-w,30,2*w-4);
  box(g,'#ffffff99',-14,2-w,28,2);
  box(g,'#0c253e',-10,4-w,18,2*w-8);
  box(g,'#72accc',5,4-w,2,2*w-8);
  box(g,body,pickup?-2:-6,5-w,pickup?5:9,2*w-10);
  if(pickup) box(g,'#151c2a',-14,4-w,10,2*w-8);
  if(id==='sr5'||id==='cherokee') for(let i=-6;i<=6;i+=4) box(g,'#ffcd3c',-2,i,3,3);
  if(!truck) box(g,'#0a1122',-14,-w,3,w*2);
  if(id==='snowcat') box(g,'#b9cbdc',16,-14,4,28);
  for(const side of [-1,1]) {
    box(g,'#ffffcb',13,side*(w-4)-2,3,4);
    box(g,'#ff394c',-16,side*(w-4)-2,3,4);
  }
  box(g,tag,-7,-2,10,4);
  g.restore();
  if (!label) return;
  // Labels remain upright and high-contrast, including on the snow course.
  const occupiedAbove = cars.some(other => other!==car && !other.finish && !covered(other) &&
    Math.abs(other.x-x)<30 && other.y<y && other.y>y-53);
  const top = y<40 || (occupiedAbove && y<580) ? y+27 : y-27;
  box(g,'#101624',x-15,top-10,30,20);
  g.fillStyle=tag; g.textAlign='center'; g.font='bold 16px monospace'; g.fillText(label,x,top+5);
}

// Pixel-art service bay. The selected garage sprite sits on the lift.
export function paintBay(g) {
  box(g,'#17233c',0,0,240,60);
  for(let y=4;y<50;y+=5) box(g,'#314561',0,y,240,4);
  for(const x of [8,98,187]) {
    box(g,'#11203a',x,2,45,6); box(g,'#a6fbf5',x+2,4,41,2);
  }
  for(const x of [13,200]) {
    box(g,'#991f45',x,31,28,20);
    for(let y=32;y<49;y+=5) box(g,'#ff8660',x+3,y,22,2);
    for(let i=0;i<4;i++) {
      box(g,'#aac4dd',x+3+i*6,15,2,12);
      box(g,'#e6f5f9',x+2+i*6,14,4,3);
    }
  }
  box(g,'#101729',0,51,240,9);
  for(const x of [51,176]) {
    box(g,'#f6ad32',x,11,10,41);
    for(let y=13;y<49;y+=8) box(g,'#392636',x,y,10,3);
  }
  box(g,'#a2dae2',60,48,116,3);
  for(const x of [63,165]) {
    box(g,'#182338',x,30,10,9); box(g,'#f5be8c',x+1,32,8,6);
    box(g,'#ff8448',x-1,29,12,4); box(g,'#52aac0',x,39,10,9);
    box(g,'#101729',x+4,44,2,4);
  }
}

function paintTool(g,tool,cars) {
  const remaining=cars.filter(c=>toolAvailable(c,tool));
  if (!remaining.length) return;
  g.save(); g.translate(tool.x,tool.y);
  box(g,'#10192b',-13,-13,26,26);
  g.rotate(Math.PI/4);
  box(g,'#ffda54',-2,-6,4,16);
  box(g,'#ffda54',-6,-9,12,7);
  box(g,'#10192b',-3,-10,6,5);
  box(g,'#fff7c9',-2,-2,1,10);
  g.restore();
  for (const c of remaining) box(g,markers[c.index],tool.x-12+13*c.index,tool.y+10,11,3);
}

export function paint(g,background,race,labels) {
  g.drawImage(background,0,0);
  const {theme}=race.track;
  if(theme==='outage' && race.time%8>4) {
    box(g,'#02072388',0,0,1000,620);
    for(const c of race.cars) {
      g.save(); g.translate(c.x,c.y); g.rotate(c.angle-c.spin);
      polygon(g,'#ffe58e50',[[12,-7],[117,-40],[117,40],[12,7]]); g.restore();
    }
  }
  if (race.tools) for (const tool of race.tools) paintTool(g,tool,race.cars);
  const snow = ['summit','stevens','crystal','tunnel'].includes(theme);
  if(snow||theme==='neon') for(let i=0;i<138;i++) {
    const t=race.time*(snow?50:220);
    box(g,'#ffffff70',(i*193+t*.4)%1000,(i*i*39+t)%620,2,snow?3:9);
  }
  function covered(c) {
    const p=race.track.at(c.progress);
    if (!p.under) return false;
    const center=race.track.at(p.crossing.upper);
    const distance=Math.abs((c.x-center.x)*Math.sin(center.angle)-(c.y-center.y)*Math.cos(center.angle));
    return distance<(theme==='tunnel'?110:78);
  }
  function renderDriver(c) {
    if(c.finish) return;
    if(c.sliding) for(const d of [-8,8]) {
      const p=offset(c,d);
      const trail=new Path2D(); trail.moveTo(p.x,p.y);
      trail.lineTo(p.x-41*Math.cos(c.heading),p.y-41*Math.sin(c.heading));
      stroke(g,trail,'#10132488',3);
    }
    if(c.sparks>0 || c.spin) {
      g.save(); g.translate(c.x,c.y); g.rotate(c.heading);
      const tick=Math.floor(race.time*45);
      for(let i=0;i<8;i++) {
        const x=-10-(tick*3+i*11)%26, y=(i*7+tick)%21-10;
        if(c.spin) box(g,'#e9edf366',x,y,8,7);
        if(c.sparks>0) box(g,i%2?'#ff9426':'#fff7a4',x,y,6,2);
      }
      g.restore();
    }
    paintCar(g,c,covered(c)?null:labels[c.index],race.cars,covered);
  }
  if (!background.deck) return race.cars.forEach(renderDriver);
  const under=c=>race.track.at(c.progress).under;
  for(const c of race.cars) if(under(c)) renderDriver(c);
  g.drawImage(background.deck,0,0);
  for(const c of race.cars) if(!under(c)) renderDriver(c);
  for(const c of race.cars) {
    if (c.finish || !covered(c)) continue;
    g.save(); g.translate(c.x,c.y);
    g.strokeStyle=markers[c.index]; g.lineWidth=2; g.setLineDash([4,3]);
    g.beginPath(); g.arc(0,0,19,0,Math.PI*2); g.stroke();
    box(g,'#101624',-15,21,30,18);
    g.fillStyle=markers[c.index]; g.textAlign='center'; g.font='bold 14px monospace';
    g.fillText(labels[c.index],0,35); g.restore();
  }
}
