import { ELEVATION_DATA } from './elevation-data.js';

// Approximate rail-level height (metres above sea level) at a distance along the trip's
// route, or null where no profile is saved. Waypoints are the stations the route passes.
export function altitudeAt(waypoints, meters) {
  if (!Array.isArray(waypoints) || !Number.isFinite(meters)) return null;
  for (let i=1;i<waypoints.length;i++) {
    const a=waypoints[i-1], b=waypoints[i];
    if (meters>b.meters && i<waypoints.length-1) continue;
    let profile=ELEVATION_DATA.profiles[a.name+'|'+b.name], reversed=false;
    if (!profile) { profile=ELEVATION_DATA.profiles[b.name+'|'+a.name]; reversed=true; }
    if (!profile) return null;
    let f=Math.max(0,Math.min(1,(meters-a.meters)/((b.meters-a.meters)||1)));
    if (reversed) f=1-f;
    const x=f*(profile.length-1), k=Math.min(profile.length-2,Math.floor(x)), t=x-k;
    // Smoothstep between samples so the gradient does not kink at each one.
    return profile[k]+(profile[k+1]-profile[k])*(t*t*(3-2*t));
  }
  return null;
}
