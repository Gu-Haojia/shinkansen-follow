// Stand-ins that keep the shape of the browser functions they replace: a Proxy of the native
// one has its name, length and lack of a prototype, and Function.prototype.toString answers
// for it with the native source.
const stands=new WeakMap(), patched=new WeakSet();
const WRAPPED=/^(getCurrentPosition|watchPosition|clearWatch|query|toString|toJSON|get (state|coords|timestamp|latitude|longitude|altitude|accuracy|altitudeAccuracy|heading|speed|floorLevel|code|message))$/;

export function standIn(win, native, handler) {
  const proxy=new Proxy(native,{apply:(_native,self,args)=>handler(self,args)});
  stands.set(proxy,native);
  const proto=win.Function?.prototype;
  if (proto && !patched.has(proto)) {
    patched.add(proto);
    const descriptor=Object.getOwnPropertyDescriptor(proto,'toString'), source=descriptor.value;
    Object.defineProperty(proto,'toString',{...descriptor,value:standIn(win,source,(self,args)=>{
      const text=Reflect.apply(source,stands.get(self)||self,args);
      // A stand-in made by another frame's copy of this script is not in the table; engines
      // print such a proxy without its name.
      if (typeof self!=='function' || !/^function (ProxyObject)?\s*\(\)\s*\{\s*\[native code\]\s*\}$/.test(text) || !WRAPPED.test(self.name)) return text;
      return text.includes('\n')?`function ${self.name.replace(/^get /,'')}() {\n    [native code]\n}`:`function ${self.name}() { [native code] }`;
    })});
  }
  return proxy;
}
export function replaceMethod(win, owner, name, handler) {
  const descriptor=Object.getOwnPropertyDescriptor(owner,name), key=descriptor.get?'get':'value', native=descriptor[key];
  const proxy=standIn(win,native,(self,args)=>handler(self,args,native));
  Object.defineProperty(owner,name,{...descriptor,[key]:proxy});
  return proxy;
}

// Builds position and error objects of the page's own classes. Their data lives outside the
// object, as it does natively, so they are read-only and own no properties.
export function nativeObjects(win) {
  const data=new WeakMap(), {GeolocationPosition:P,GeolocationCoordinates:C,GeolocationPositionError:E}=win;
  if (!P || !C || !E) return null;
  const webkit=Function.prototype.toString.call(P).includes('\n');
  const read=(proto,names)=>{for(const name of names)if(Object.getOwnPropertyDescriptor(proto,name)?.get)replaceMethod(win,proto,name,(self,args,native)=>data.has(self)?data.get(self)[name]:Reflect.apply(native,self,args));};
  const COORDS=['latitude','longitude','altitude','accuracy','altitudeAccuracy','heading','speed','floorLevel'].filter(name=>Object.getOwnPropertyDescriptor(C.prototype,name));
  read(P.prototype,['coords','timestamp']);read(C.prototype,COORDS);read(E.prototype,['code','message']);
  const ordered=webkit?COORDS:['accuracy',...COORDS.filter(name=>name!=='accuracy')];
  const plain=coords=>{const out=new win.Object();for(const name of ordered)out[name]=data.get(coords)[name];return out;};
  if (C.prototype.toJSON) replaceMethod(win,C.prototype,'toJSON',(self,args,native)=>data.has(self)?plain(self):Reflect.apply(native,self,args));
  if (P.prototype.toJSON) replaceMethod(win,P.prototype,'toJSON',(self,args,native)=>{
    if (!data.has(self)) return Reflect.apply(native,self,args);
    const {coords,timestamp}=data.get(self),out=new win.Object();
    if (webkit) {out.coords=plain(coords);out.timestamp=timestamp;} else {out.timestamp=timestamp;out.coords=plain(coords);}
    return out;
  });
  const make=(proto,values)=>{const object=Object.create(proto);data.set(object,values);return object;};
  return {
    webkit,
    position:value=>make(P.prototype,{coords:make(C.prototype,Object.fromEntries(COORDS.map(name=>[name,value.coords[name]??null]))),timestamp:value.timestamp}),
    // The engines' own wording; what went wrong is shown on the ticket, not told to the page.
    error:code=>make(E.prototype,{code,message:code===3?'Timeout expired':webkit?'The operation couldn’t be completed. (kCLErrorDomain error 0.)':''}),
  };
}
