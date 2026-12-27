// Frequency-translated symmetric FIR. One workgroup per output sample,
// one row per channel. The phase accumulator wraps at exactly one turn.
override TAPS:u32;
override STEP:u32;
@group(0) @binding(0) var<storage,read> iq:array<u32>;
@group(0) @binding(1) var<storage,read> coeff:array<vec2f>;
@group(0) @binding(2) var<storage,read> params:array<u32>;
@group(0) @binding(3) var<storage,read_write> result:array<vec2f>;
var<workgroup> s:array<vec2f,64>;
fn mul(a:vec2f,b:vec2f)->vec2f{return vec2f(a.x*b.x-a.y*b.y,a.y*b.x+a.x*b.y);}
@compute @workgroup_size(64)
fn main(@builtin(workgroup_id) wg:vec3u,@builtin(local_invocation_index) i:u32) {
 let base=wg.x*STEP+params[0];
 let j=wg.y;
 var acc=vec2f(0.);
 for(var k=i;k<TAPS;k+=64u){
  let pos=base+k;
  let pair=(iq[pos>>1u] >> ((pos&1u)*16u));
  var v=(vec2f(f32(pair&255u),f32((pair>>8u)&255u))-vec2f(127.5))/128.;
  if(pos<params[1]){ v=vec2f(0.); }
  acc+=mul(v,coeff[TAPS*j+k]);
 }
 s[i]=acc;
 for (var step=32u;step>0u;step>>=1u){
  workgroupBarrier();
  if(i<step){s[i]+=s[i+step];}
 }
 if(i==0u){
  let phase=f32(params[3u+2u*j]+params[4u+2u*j]*wg.x)*(6.28318530718/4294967296.);
  result[wg.x+j*params[2]]=mul(s[0],vec2f(cos(phase),sin(phase)));
 }
}
