// True-length mixed-radix inverse transforms. The host specializes each
// Stockham pass to a divisor of the receiver's actual samples per period.
@group(0) @binding(0) var<storage,read> spectra:array<vec2f>;
@group(0) @binding(1) var<storage,read> roots:array<vec2f>;
@group(0) @binding(2) var<storage,read_write> temp:array<vec2f>;
@group(0) @binding(3) var<storage,read_write> out:array<vec2f>;
@group(0) @binding(4) var<storage,read> first:u32;
var<workgroup> scratch:array<vec2f,2048>;
fn mul(a:vec2f,b:vec2f)->vec2f{return vec2f(a.x*b.x-a.y*b.y,a.y*b.x+a.x*b.y);}

// Read R samples at stride C, multiply by the matched filter in the
// frequency domain and rotate the input by integer frequency bins.
@compute @workgroup_size(W)
fn rows(@builtin(workgroup_id) wg:vec3u,@builtin(local_invocation_index) id:u32){
 let bin=first+wg.y/D;
 let base=(1u+(bin%SETS)*D+wg.y%D)*N;
 for(var k=id;k<R;k+=W){
   let pos=k*C+wg.x;
   scratch[k]=mul(spectra[pos],spectra[base+(pos+bin/SETS)%N]);
 }
 // ROWS
 for(var k=id;k<R;k+=W){
   temp[wg.y*N+wg.x*R+k]=mul(scratch[REND+k],roots[wg.x*k]);
 }
}

@compute @workgroup_size(W)
fn cols(@builtin(workgroup_id) wg:vec3u,@builtin(local_invocation_index) id:u32){
 for(var k=id;k<C;k+=W){
   scratch[k]=temp[wg.y*N+k*R+wg.x];
 }
 // COLS
 for(var k=id;k<C;k+=W){
   let pos=k*R+wg.x;
   if(pos<KEEP){out[wg.y*KEEP+pos]=scratch[CEND+k];}
 }
}
