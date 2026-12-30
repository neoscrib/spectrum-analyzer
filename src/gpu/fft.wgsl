// Cooley-Tukey decomposition into two local FFTs with one global transpose.
// Each workgroup handles a row or column, each workgroup Y a separate FFT.
override N:u32;
override R:u32;
override C:u32;
override RB:u32;
override CB:u32;
// 0: display dBFS, 1: Find Frequency linear power, 2: METEOR baseband and fourth power,
// 3: consecutive real WFM discriminator windows
override MODE:u32;
@group(0) @binding(0) var<storage,read> iq:array<u32>;
@group(0) @binding(1) var<storage,read> table:array<vec4f>;
@group(0) @binding(2) var<storage,read_write> means:array<vec2f>;
@group(0) @binding(3) var<storage,read_write> stage:array<vec2f>;
@group(0) @binding(4) var<storage,read_write> result:array<f32>;
var<workgroup> s:array<vec2f,256>;
fn mul(a:vec2f,b:vec2f)->vec2f{return vec2f(a.x*b.x-a.y*b.y,a.y*b.x+a.x*b.y);}
fn value(frame:u32,k:u32)->vec2f{
 if(MODE==2u){return bitcast<vec2f>(vec2u(iq[2u*k],iq[2u*k+1u]));}
 let pos=frame*N+k;
 if(MODE==3u){return vec2f(bitcast<f32>(iq[pos]),0.);}
 let p=iq[pos>>1u]>>((pos&1u)*16u);
 return (vec2f(f32(p&255u),f32((p>>8u)&255u))-vec2f(127.5))/select(128.,127.5,MODE==1u);
}
@compute @workgroup_size(128)
fn average(@builtin(workgroup_id) wg:vec3u,@builtin(local_invocation_index) i:u32){
 var sum=vec2f(0.);
 for(var k=i;k<N;k+=128u){sum+=value(wg.y,k);}
 s[i]=sum;
 for(var st=64u;st>0u;st>>=1u){
   workgroupBarrier();
   if(i<st){s[i]+=s[i+st];}
 }
 if(i==0u){means[wg.y]=s[0]/f32(N);}
}
fn fft(i:u32,n:u32) {
 for(var st=1u;st<n;st*=2u){
  let k=i&(st-1u);
  let idx=i*2u-k;
  workgroupBarrier();
  let a=s[idx];let b=mul(table[k*(N/2u/st)].xy,s[idx+st]);
  s[idx]=a+b;s[idx+st]=a-b;
 }
 workgroupBarrier();
}
@compute @workgroup_size(R/2u)
fn rows(@builtin(workgroup_id) wg:vec3u,@builtin(local_invocation_index) i:u32){
 for(var a=i;a<R;a+=R/2u){
  let k=wg.x+C*a;
  var v=value(wg.y,k)-means[wg.y];
  if(MODE==2u && wg.y==1u){v=mul(v,v);v=mul(v,v);}
  s[reverseBits(a)>>(32u-RB)]=v*table[k].z;
 }
 fft(i,R);
 let out=wg.y*N+R*wg.x+i;
 stage[out]=s[i];
 stage[out+R/2u]=s[i+R/2u];
}
@compute @workgroup_size(C/2u)
fn cols(@builtin(workgroup_id) wg:vec3u,@builtin(local_invocation_index) i:u32){
 for(var a=i;a<C;a+=C/2u){
  s[reverseBits(a)>>(32u-CB)]=mul(stage[wg.y*N+R*a+wg.x],table[wg.x*a].xy);
 }
 fft(i,C);
 for(var a=i;a<C;a+=C/2u){
  let z=s[a];
  let k=R*a+wg.x;
  let power=dot(z,z);
  if(MODE>=2u){result[wg.y*N+k]=power;}
  else{
   let scaled=power/(.25*f32(N)*f32(N));
   result[wg.y*N+(k^(N/2u))]=select(scaled,3.01029995664*log2(scaled+1e-12),MODE==0u);
  }
 }
}

// One-sided tone power with symmetric Hann coherent gain (N-1)/2.
// Preserve the CPU's source-time EMA by folding windows in sample order.
override WINDOWS:u32;
override ALPHA:f32;
@group(0) @binding(5) var<storage,read_write> history:array<f32>;
@compute @workgroup_size(128)
fn integrate(@builtin(global_invocation_id) id:vec3u){
 let k=id.x;
 if(k>=arrayLength(&history)){return;}
 let gain=0.5*f32(N-1u);
 let scale=select(4.,1.,k==0u || k==N/2u)/(gain*gain);
 var power=history[k];
 for(var frame=0u;frame<WINDOWS;frame++){
  power+=ALPHA*(result[frame*N+k]*scale-power);
 }
 history[k]=power;
}
