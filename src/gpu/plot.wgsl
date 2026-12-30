// Offsets and dimensions are physical pixels. History is a circular array
// of packed colors, so inserting a row never copies the previous rows.
struct Plot {
  width:u32, rows:u32, head:u32, reset:u32,
  floor:f32, chart:f32, water:f32, height:f32, dpr:f32, hold:f32, range:f32
}
@group(0) @binding(0) var<storage,read> p:Plot;
@group(0) @binding(1) var<storage,read> bins:array<f32>;
@group(0) @binding(2) var<storage,read_write> values:array<vec2f>;
@group(0) @binding(3) var<storage,read> ranges:array<vec2u>;
@group(0) @binding(4) var<storage,read_write> lines:array<vec2f>;
@group(0) @binding(5) var<storage,read_write> history:array<u32>;
@group(0) @binding(6) var<storage,read> colors:array<u32>;

@compute @workgroup_size(128)
fn update(@builtin(global_invocation_id) id:vec3u) {
  let k=id.x;
  if(k>=arrayLength(&bins)){return;}
  let b=bins[k];
  let prev=values[k];
  values[k]=select(vec2f(mix(prev.x,b,0.45),max(prev.y,b)),vec2f(b),p.reset==1u);
}

@compute @workgroup_size(128)
fn reduce(@builtin(global_invocation_id) id:vec3u){
  let x=id.x;
  if(x>=p.width){return;}
  var level=-140.0;
  var trace=vec2f(-160.0);
  for(var k=ranges[x].x;k<ranges[x].y;k++){
    level=max(level,bins[k]);
    trace=max(trace,values[k]);
  }
  lines[x]=trace;
  history[p.head*p.width+x]=colors[u32(round(clamp((level-p.floor)/75.,0.,1.)*255.))];
}

// Multiplex spectra already contain time-averaged power. Preserve narrow
// subcarriers by taking the peak of each column without extra smoothing.
@compute @workgroup_size(128)
fn multiplex(@builtin(global_invocation_id) id:vec3u){
  let x=id.x;
  if(x>=p.width){return;}
  var peak=-160.;
  for(var k=ranges[x].x;k<ranges[x].y;k++){
    peak=max(peak,bins[k]);
  }
  lines[x]=vec2f(peak,-160.);
}

@vertex fn vertex(@builtin(vertex_index) i:u32)->@builtin(position) vec4f{
  return vec4f(select(-1.,3.,i==1u),select(-1.,3.,i==2u),0.,1.);
}
fn y(x:u32)->vec2f{
  return saturate((vec2f(p.floor+p.range)-lines[x])/p.range)*p.chart;
}
@fragment fn fragment(@builtin(position) pos:vec4f)->@location(0) vec4f {
  let x=u32(pos.x);
  if(pos.y>=p.water){
    let row=(p.head+u32((pos.y-p.water)*f32(p.rows)/p.height))%p.rows;
    return unpack4x8unorm(history[row*p.width+x]);
  }
  if(pos.y>p.chart){return vec4f(0.);}
  return trace(pos);
}
@fragment fn multiplexFragment(@builtin(position) pos:vec4f)->@location(0) vec4f {
  return trace(pos);
}
fn trace(pos:vec4f)->vec4f {
  let x=u32(pos.x);
  let mid=y(x);
  let a=(mid+y(max(x,1u)-1u))*.5;
  let b=(mid+y(min(x+1u,p.width-1u)))*.5;
  let dist=max(min(mid,min(a,b))-pos.y,pos.y-max(mid,max(a,b)));
  let alpha=saturate(.5+.6*p.dpr-dist);
  let fill=select(0.,mix(.165,.008,pos.y/p.chart),pos.y>=mid.x);
  let hold=alpha.y*p.hold*.44;
  let back=mix(vec4f(.50,.87,.71,1.)*fill,vec4f(.56,.60,.40,1.),hold);
  return mix(back,vec4f(.54,.89,.75,1.),alpha.x);
}
