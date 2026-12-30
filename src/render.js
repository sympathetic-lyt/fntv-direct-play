import { HdrSurface,hdrTransfer } from './hdr.js';

// WebCodecs delivers GPU backed P010 surfaces. For Dolby Vision profile 5 a
// normal YUV to RGB conversion alone would show magenta/green. This preview
// obtains the signal from a GPU texture, applies per-frame RPU polynomials/MMR,
// then renders a bounded SDR approximation. It is not a certified DV output.
const VS = `#version 300 es
out vec2 uv;
void main(){
  vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);
  uv=vec2(p.x,1.-p.y); gl_Position=vec4(2.*p-1.,0.,1.);
}`;
const FS = `#version 300 es
precision highp float;
uniform sampler2D picture;
uniform mat3 nl,ls;
uniform vec3 offset,base,top,pivots[7];
uniform vec4 curve[24],a[72],b[72];
uniform float isFull;
in vec2 uv;
out vec4 outputColor;
float component(vec3 x,int c) {
  int seg=c*8;
  for(int k=0;k<7;k++){ if(x[c]>=pivots[k][c])seg++; }
  vec4 coeff=curve[seg];
  float f=coeff.x;
  if(coeff.w<0.5)f+=x[c]*(coeff.y+coeff.z*x[c]);
  else {
    vec4 q=vec4(x.xy*x.yz,x.x*x.z,x.x*x.y*x.z);
    vec3 v=x;vec4 m=q;
    for(int j=0;j<3;j++){
      if(float(j)>=coeff.w)break;
      f+=dot(a[3*seg+j].xyz,v)+dot(b[3*seg+j],m);
      v*=x;m*=q;
    }
  }
  return clamp(f,0.,1.);
}
vec3 pq(vec3 v){
  vec3 p=pow(clamp(v,0.,1.),vec3(32./2523.));
  return 10000.*pow(max(p-vec3(3424./4096.),0.)/max(vec3(2413./128.)-p*(2392./128.),0.0001),vec3(16384./2610.));
}
vec3 encode(vec3 v){
  v=clamp(v,0.,1.);
  return mix(12.92*v,1.055*pow(v,vec3(1./2.4))-.055,greaterThan(v,vec3(0.0031308)));
}
void main(){
  vec3 rgb=texture(picture,uv).rgb;
  float luma=dot(rgb,vec3(0.2126,0.7152,0.0722));
  vec2 chroma=vec2((rgb.b-luma)/1.8556,(rgb.r-luma)/1.5748);
  vec3 code=mix(vec3((luma*876.+64.)/1023.,(chroma*896.+512.)/1023.),
                vec3(luma,chroma+512./1023.),isFull);
  code=clamp(code,base,top);
  vec3 mapped=vec3(component(code,0),component(code,1),component(code,2));
  vec3 lms=ls*pq(nl*(mapped-offset));
  const mat3 to2020=mat3(3.064397,-0.656131,0.017361,-2.165961,1.785569,-0.047245,0.101557,-0.129440,1.029889);
  const mat3 to709=mat3(1.660491,-.124550,-.018151,-.587641,1.132900,-.100579,-.072850,-.008349,1.118730);
  vec3 col=max(to709*(to2020*lms),vec3(0.));
  float y=max(.0001,dot(col,vec3(.2126,.7152,.0722)));
  float exposure=y/160.;
  float outY=exposure*(1.+exposure/39.)/(1.+exposure);
  col*=min(1.,outY)/y;
  float peak=max(max(col.r,col.g),col.b);
  if(peak>1.)col=mix(vec3(min(outY,1.)),col,max(0.,1.-outY)/max(.00001,peak-outY));
  outputColor=vec4(encode(col),1.);
}`;
function makeProgram(gl){
 const p=gl.createProgram();
 for(const [type,src] of [[gl.VERTEX_SHADER,VS],[gl.FRAGMENT_SHADER,FS]]){
  const s=gl.createShader(type);gl.shaderSource(s,src);gl.compileShader(s);
  if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error('显卡无法初始化本机颜色处理。'+gl.getShaderInfoLog(s).slice(0,100));
  gl.attachShader(p,s);gl.deleteShader(s);
 }
 gl.linkProgram(p);
 if(!gl.getProgramParameter(p,gl.LINK_STATUS))throw Error('显卡无法装载杜比视界颜色处理。');
 gl.useProgram(p);return p;
}
function transpose(out,m){
 for(let i=0;i<9;i++)out[i]=m[(i%3)*3+Math.floor(i/3)];
 return out;
}
class P5Preview{
 constructor(canvas){
   const gl=this.gl=canvas.getContext('webgl2',{alpha:false,antialias:false,depth:false,stencil:false,preserveDrawingBuffer:true});
   if(!gl)throw Error('当前显卡不支持 WebGL 2，无法显示杜比视界 Profile 5 的正确颜色。');
   this.p=makeProgram(gl);
   this.params={lo:new Float32Array(3),hi:new Float32Array(3),cuts:new Float32Array(21),
     curves:new Float32Array(96),left:new Float32Array(288),right:new Float32Array(288),matrix:new Float32Array(9)};
   const loc=this.loc={};
   for(const n of ['nl','ls','offset','base','top','pivots','curve','a','b','isFull']) loc[n]=gl.getUniformLocation(this.p,n);
   this.texture=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,this.texture);
   for(const p of [gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER])gl.texParameteri(gl.TEXTURE_2D,p,gl.LINEAR);
   for(const p of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(gl.TEXTURE_2D,p,gl.CLAMP_TO_EDGE);
   gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL,gl.NONE);
 }
 mapping(dv){
   const gl=this.gl,l=this.loc;
   const {lo,hi,cuts,curves,left,right}=this.params;
   cuts.fill(3);curves.fill(0);left.fill(0);right.fill(0);
   dv.curves.forEach(({pivots,segments},c)=>{
     lo[c]=pivots[0];hi[c]=pivots.at(-1);
     for(let i=1;i<pivots.length-1;i++)cuts[(i-1)*3+c]=pivots[i];
     segments.forEach((s,i)=>{
       const n=c*8+i;
       if(s.polynomial)curves.set(s.polynomial,n*4);
       else{
        curves[4*n]=s.constant;curves[4*n+3]=s.mmr.length;
        s.mmr.forEach((v,k)=>{
          const base=n*12+k*4;
          for(let j=0;j<3;j++)left[base+j]=v[j];
          for(let j=0;j<4;j++)right[base+j]=v[j+3];
        });
       }
     });
   });
   gl.uniform3fv(l.base,lo);gl.uniform3fv(l.top,hi);gl.uniform3fv(l.pivots,cuts);
   gl.uniform4fv(l.curve,curves);gl.uniform4fv(l.a,left);gl.uniform4fv(l.b,right);
 }
 draw(frame,dv){
   const gl=this.gl,l=this.loc;
   if(gl.isContextLost())throw Error('显卡上下文已丢失，请重新开始播放。');
   gl.viewport(0,0,gl.canvas.width,gl.canvas.height);
   gl.uniform1f(l.isFull,frame.colorSpace.fullRange?1:0);
   // RpuReader reuses immutable mappings across frames. Reuse the GPU
   // uniforms as well, while keeping changes to the colour matrix independent.
   if(this.lastCurves!==dv.curves){
     this.mapping(dv);this.lastCurves=dv.curves;
   }
   if(this.lastMatrix!==dv.linear){
     gl.uniformMatrix3fv(l.nl,false,transpose(this.params.matrix,dv.nonlinear));
     gl.uniformMatrix3fv(l.ls,false,transpose(this.params.matrix,dv.linear));
     gl.uniform3fv(l.offset,dv.offset);
     this.lastMatrix=dv.linear;
   }
   gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,frame);
   gl.drawArrays(gl.TRIANGLES,0,3);
   if(!this.validated){
     if(gl.getError()!==gl.NO_ERROR)throw Error('当前浏览器无法在显卡上处理 Profile 5 颜色。');
     this.validated=true;
   }
 }
}
export class CanvasRenderer{
 constructor(main,dolby,video){
  this.main=main;this.dolby=dolby;
  // A desynchronized swap chain can cause an extra GPU compilation stall
  // shortly after moving a running canvas to the HDR video path on Windows.
  this.ctx=main.getContext('2d',{alpha:false});
  this.p5=null;this.mode='';
  this.hdr=new HdrSurface(video,s=>{
    main.hidden=true;dolby.hidden=true;
    // Relinquish the old full-size SDR canvas once a real HDR frame is visible.
    this.size(main,2,2);
    this.setMode(s.label+' → 浏览器 HDR');
  },()=>this.onRestart?.());
 }
 get surface(){return this.hdr.active?this.hdr.video:this.dolby.hidden?this.main:this.dolby}
 setMode(s){if(this.mode!==s){this.mode=s;this.onMode?.(s)}}
 paint(frame,w,h,rotation){
    if(!w||!h)return;
    this.size(this.main,rotation%180?h:w,rotation%180?w:h);
    const c=this.ctx;
    if(rotation){
      c.save();
      try{c.translate(this.main.width/2,this.main.height/2);c.rotate(rotation*Math.PI/180);c.drawImage(frame,-w/2,-h/2,w,h)}
      finally{c.restore()}
    }else c.drawImage(frame,0,0,w,h);
 }
 selectCanvas(label){
   if(this.main.hidden)this.main.hidden=false;
   if(!this.dolby.hidden)this.dolby.hidden=true;
   this.setMode(label);
 }
 draw(frame,meta,vision,rotation){
   if(vision.profile===5||meta?.p5){
    if(!meta?.p5)throw Error('识别到杜比视界 Profile 5，但缺少可用的颜色参数。已停止，防止出现紫绿色偏色。');
    this.hdr.stop();
    this.size(this.dolby,frame.displayWidth,frame.displayHeight);
    this.p5??=new P5Preview(this.dolby);
    this.p5.draw(frame,meta);
    if(this.dolby.hidden)this.dolby.hidden=false;
    if(!this.main.hidden)this.main.hidden=true;
    this.setMode('杜比视界 P5 · 本机 SDR 近似映射');
   } else {
    const color=frame.colorSpace,transfer=color.transfer;
    const hdr=vision.compat===1||vision.profile===7||transfer==='pq'?'HDR10 基础画面':transfer==='hlg'||vision.compat===4?'HLG 基础画面':'SDR';
    const label=(vision.profile?'杜比视界 P'+vision.profile+' · ':'')+hdr;
    if(this.hdr.submit(frame,hdrTransfer(color,vision.profile),label,rotation))return;
    this.paint(frame,frame.displayWidth,frame.displayHeight,rotation);
    this.selectCanvas(label+(hdr==='SDR'?'':' → 浏览器 SDR'));
   }
 }
 size(canvas,w,h){
   if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h}
 }
 clear(){
   this.hdr.reset();
   this.main.width=2;this.main.height=2;this.main.hidden=false;this.dolby.hidden=true;
   this.dolby.width=2;this.dolby.height=2;this.mode='';
 }
}
