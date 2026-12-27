// Turns the route estimate into what a phone on the train would report. The shape of
// each term comes from a trace recorded on board (Mishima – Shin-Fuji, about 264 km/h):
// fixes sat a few metres to either side of the saved line and slid slowly from one side
// to the other, accuracy stayed between 5 and 8 m with sudden rises that settled over a
// few seconds, and speed between fixes wandered by a couple of km/h.

// Smooth pseudo-random signal in [-1,1]: hashed lattice values, eased between, summed
// over several scales. It never repeats and has no dominant period.
function lattice(n,channel) {
  let h=Math.imul(n^Math.imul(channel+1,0x9E3779B1),0x85EBCA6B);
  h^=h>>>13;h=Math.imul(h,0xC2B2AE35);h^=h>>>16;
  return (h>>>0)/2147483648-1;
}
export function drift(x,channel) {
  let sum=0,weight=0;
  for (let octave=0,amplitude=1;octave<4;octave++,amplitude*=.55) {
    const u=x*2**octave, n=Math.floor(u), t=u-n, ease=t*t*(3-2*t), c=channel*8+octave;
    sum+=amplitude*(lattice(n,c)+(lattice(n+1,c)-lattice(n,c))*ease);weight+=amplitude;
  }
  return sum/weight;
}
export const seedOf=text=>{let h=2166136261;for(const ch of String(text))h=Math.imul(h^ch.charCodeAt(0),16777619);return h>>>0;};

// Satellite-grade accuracy: a slow floor around 5–6 m, plus rises of 1.5–3 m that
// appear at once and decay, as when the sky view changes beside a cutting or a wall.
const EPOCH=12, DECAY=4.5;
export function receiverAccuracy(seconds,channel) {
  let value=4.7+1.3*(.5+.5*drift(seconds/25,channel))+.2*drift(seconds/3,channel+1);
  const epoch=Math.floor(seconds/EPOCH);
  for (let k=epoch-3;k<=epoch;k++) {
    const chance=(lattice(k,channel+2)+1)/2;
    if (chance>.42) continue;
    const start=(k+(lattice(k,channel+3)+1)/2)*EPOCH, age=seconds-start;
    if (age>=0) value+=(1.5+1.7*(lattice(k,channel+4)+1)/2)*Math.exp(-age/DECAY);
  }
  return Math.max(4.2,value);
}

// The span the page is told, in metres. Untouched, the receiver above lives between 5 and 8;
// another range stretches the same behaviour to fit, easing off before either end.
export const DEFAULT_RANGE=[5,8];
export function accuracyRange(range) {
  const [a,b]=Array.isArray(range)?range.map(Number):[];
  if (!(a>0) || !(b>0) || !Number.isFinite(a+b)) return DEFAULT_RANGE;
  const low=Math.min(4999,Math.max(2,Math.min(a,b)));
  return [low,Math.min(5000,Math.max(low+1,a,b))];
}
export function fitAccuracy(metres,range) {
  const [low,high]=accuracyRange(range), t=(metres-DEFAULT_RANGE[0])/(DEFAULT_RANGE[1]-DEFAULT_RANGE[0]);
  const eased=t<.1?.1*Math.exp((t-.1)/.1):t>.8?1-.2*Math.exp((.8-t)/.2):t;
  return low+(high-low)*eased;
}

// mode 'marker' reports receiver-grade accuracy so maps draw a tight marker; 'estimated'
// passes the route estimate's own uncertainty through. The result is a pure function of
// time, place and seed: every page following the same train reads the same fix.
export function observe(value, {mode='marker',range,now=Date.now(),seed=0}={}) {
  const c=value?.coords;
  if (!c || value.error || !Number.isFinite(c.latitude) || !Number.isFinite(c.longitude)) return value;
  const t=now/1000, ch=(seed>>>0)%1000*16, heading=Number.isFinite(c.heading)?c.heading:0, speed=Number.isFinite(c.speed)?c.speed:0;
  const accuracy=mode==='estimated'&&Number.isFinite(c.accuracy)?c.accuracy*(1+.1*drift(t/25,ch+5)):fitAccuracy(receiverAccuracy(t,ch+5),range);
  // Across the track: the saved line is not the rail the train is on, and the gap changes
  // along the route. Along it and on top: receiver noise.
  const along=Number.isFinite(value.meters)?value.meters:0;
  const across=18*drift(along/700,ch)+1.1*drift(t/5,ch+1), ahead=1.2*drift(t/4,ch+2);
  // At a platform reflections off the roof and the train itself pull a still receiver around
  // by several metres; the effect fades as the train gets going.
  const still=1/(1+(speed/4)**2);
  const h=heading*Math.PI/180, east=ahead*Math.sin(h)+across*Math.cos(h)+5*still*drift(t/18,ch+12), north=ahead*Math.cos(h)-across*Math.sin(h)+5*still*drift(t/18,ch+13);
  const coords={...c,
    latitude:c.latitude+north/111320,
    longitude:c.longitude+east/(111320*Math.cos(c.latitude*Math.PI/180)),
    accuracy,
    // Standing still a receiver still reads a few cm/s, and its bearing is loosest when slow.
    speed:speed>1?Math.max(0,speed+.3*drift(t/5,ch+3)):Math.abs(.1*drift(t/5,ch+3))+.01,
    heading:Number.isFinite(c.heading)?((c.heading+(speed>5?1:4)*drift(t/6,ch+4))%360+360)%360:null,
  };
  if (Number.isFinite(c.altitude)) {
    coords.altitude=c.altitude+3*drift(t/20,ch+9);
    coords.altitudeAccuracy=Math.max(2.5,accuracy*(.7+.15*drift(t/30,ch+10)));
  }
  return {...value,coords,timestamp:now};
}
