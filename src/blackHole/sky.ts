// Procedural sky in asymptotic ray directions. Lensing therefore displaces
// the stars and the galactic band together, including secondary images.
export const sky = `
fn starField(uv:vec2f, scale:f32, threshold:f32, size:f32) -> vec3f {
  let p=uv*vec2f(scale,scale*.5);
  let i=floor(p);
  let chance=hash21(i+vec2f(21.64,33.8));
  if (chance<threshold) { return vec3f(0); }
  let center=.15+.70*vec2f(hash21(i+.13),hash21(i+.71));
  let q=(fract(p)-center)/size;
  let d=dot(q,q);
  let power=pow((chance-threshold)/(1.0-threshold),6.0);
  let profile=exp(-d*2.28)+.046*exp(-d*.085);
  let c=mix(vec3f(.36,.62,1),vec3f(1,.71,.45),hash21(i+.48));
  return c*(.055+1.09*power)*profile;
}

fn galaxy(d:vec3f, b:f32) -> vec3f {
  let coord=vec2f(atan2(d.z,d.x)/(2.0*pi)+.5,asin(clamp(d.y,-1.0,1.0))/pi+.5);
  let fine=starField(coord,1750,.73,.116);
  let near=starField(coord,642,.874,.068);
  let bright=starField(coord,232,.932,.043);
  let plane=vec2f(d.x+.19*d.z,d.y-.38*d.z);
  let mist=fbm2(plane*6.95);
  let dust=fbm2(plane*33.6+mist*3.7);
  let latitude=dot(d,normalize(vec3f(.53,.79,.238)))+(mist-.48)*.33;
  let band=exp(-abs(latitude)*9.1)*pow(.58*dust+.67*mist,3.0);
  let nebula=mix(vec3f(.29,.42,.93),vec3f(.94,.44,.29),smoothstep(.39,.73,mist));
  let haze=vec3f(.00014,.00032,.0011)+nebula*(.0015*mist*mist+.045*band);
  let stars=fine*.64+near*1.15+bright*1.77;
  let stable=smoothstep(.016,.39,abs(b-boundary()));
  return haze+stars*(1.0+band*3.35)*stable;
}
`;
