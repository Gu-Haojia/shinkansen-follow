// Manual real-page probe: run in Google Maps DevTools after the installed
// userscript panel confirms it is active. Logs a summary after two minutes
// and always clears its own watch. Does not control the Maps blue dot.
void (() => {
  const samples=[], errors=[], started=Date.now();
  const id=navigator.geolocation.watchPosition(
    p=>samples.push({t:Date.now(),lat:p.coords.latitude,lon:p.coords.longitude,accuracy:p.coords.accuracy}),
    e=>errors.push({t:Date.now(),code:e.code,message:e.message}),
    {enableHighAccuracy:true,maximumAge:0,timeout:10000}
  );
  setTimeout(()=>{
    navigator.geolocation.clearWatch(id);
    console.log('[Shinkansen stability]',JSON.stringify({
      elapsedMs:Date.now()-started,count:samples.length,first:samples[0],last:samples.at(-1),
      uniquePositions:new Set(samples.map(p=>p.lat+','+p.lon)).size,
      maxGapMs:Math.max(0,...samples.slice(1).map((p,i)=>p.t-samples[i].t)),errors
    }));
  },120000);
})();
